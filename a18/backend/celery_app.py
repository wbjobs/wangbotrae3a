import os
from pathlib import Path
from celery import Celery
from typing import Dict, Any, Optional, List, Tuple
import torch
import numpy as np
from PIL import Image
import uuid
import io

from .export import MaterialExporter, ExportFormat
from ..core.renderer import (
    DifferentiableRenderer,
    BRDFType,
    MaterialParams
)
from ..core.encoder import MaterialEncoder
from ..core.optimizer import (
    InverseMaterialOptimizer,
    OptimizationConfig,
    MultiMaterialOptimizer,
    MultiMaterialOptimizationConfig
)
from ..core.materials import (
    MultiMaterialParams,
    MAX_MATERIALS
)


celery_app = Celery(
    'material_estimation',
    broker=os.getenv('CELERY_BROKER_URL', 'redis://localhost:6379/0'),
    backend=os.getenv('CELERY_RESULT_BACKEND', 'redis://localhost:6379/0')
)

celery_app.conf.update(
    task_serializer='json',
    accept_content=['json'],
    result_serializer='json',
    timezone='UTC',
    enable_utc=True,
    task_track_started=True,
    task_time_limit=3600,
    worker_prefetch_multiplier=1,
)


class EstimationTaskState:
    _states = {}

    @classmethod
    def update_progress(cls, task_id: str, progress: int, message: str, loss: float = None):
        cls._states[task_id] = {
            'progress': progress,
            'message': message,
            'loss': loss,
            'status': 'processing'
        }

    @classmethod
    def get_progress(cls, task_id: str) -> Dict[str, Any]:
        return cls._states.get(task_id, {'progress': 0, 'message': 'Waiting...', 'status': 'pending'})

    @classmethod
    def set_completed(cls, task_id: str, result: Dict[str, Any]):
        cls._states[task_id] = {
            'progress': 100,
            'message': 'Completed',
            'status': 'completed',
            'result': result
        }

    @classmethod
    def set_failed(cls, task_id: str, error: str):
        cls._states[task_id] = {
            'progress': 0,
            'message': f'Error: {error}',
            'status': 'failed',
            'error': error
        }


def _load_images_from_paths(image_paths: List[str], target_size: tuple = (512, 512)) -> torch.Tensor:
    images = []
    for path in image_paths:
        img = Image.open(path).convert('RGB')
        img = img.resize(target_size, Image.LANCZOS)
        img_array = np.array(img, dtype=np.float32) / 255.0
        images.append(torch.from_numpy(img_array))
    return torch.stack(images, dim=0)


def _generate_camera_poses(num_views: int, radius: float = 3.0) -> torch.Tensor:
    poses = []
    for i in range(num_views):
        angle = 2 * np.pi * i / num_views
        elevation = np.pi / 6
        x = radius * np.cos(elevation) * np.cos(angle)
        y = radius * np.sin(elevation)
        z = radius * np.cos(elevation) * np.sin(angle)

        forward = np.array([-x, -y, -z])
        forward = forward / (np.linalg.norm(forward) + 1e-6)

        right = np.cross(np.array([0, 1, 0]), forward)
        right = right / (np.linalg.norm(right) + 1e-6)

        up = np.cross(forward, right)
        up = up / (np.linalg.norm(up) + 1e-6)

        pose = np.eye(4, dtype=np.float32)
        pose[:3, 0] = right
        pose[:3, 1] = up
        pose[:3, 2] = forward
        pose[:3, 3] = [x, y, z]

        poses.append(torch.from_numpy(pose))

    return torch.stack(poses, dim=0)


def _parse_camera_poses(poses_data: Optional[List[List[float]]], num_views: int) -> torch.Tensor:
    if poses_data is not None and len(poses_data) == num_views:
        poses = []
        for pose_list in poses_data:
            pose = np.array(pose_list, dtype=np.float32).reshape(4, 4)
            poses.append(torch.from_numpy(pose))
        return torch.stack(poses, dim=0)
    else:
        return _generate_camera_poses(num_views)


def _brush_constraints_to_masks(
    brush_constraints: Optional[List[Dict[str, Any]]],
    h: int,
    w: int,
    device: torch.device
) -> List[Tuple[torch.Tensor, int]]:
    if not brush_constraints:
        return []

    constraints = []
    for brush_data in brush_constraints:
        material_id = brush_data['material_id']
        coords = brush_data.get('pixel_coordinates', [])
        radius = brush_data.get('brush_radius', 10)

        mask = torch.zeros(h, w, dtype=torch.bool, device=device)

        for (x, y) in coords:
            x_clamped = max(0, min(w - 1, int(x)))
            y_clamped = max(0, min(h - 1, int(y)))

            y_grid, x_grid = torch.meshgrid(
                torch.arange(h, device=device),
                torch.arange(w, device=device),
                indexing='ij'
            )

            dist = torch.sqrt((x_grid - x_clamped) ** 2 + (y_grid - y_clamped) ** 2)
            mask = mask | (dist <= radius)

        if mask.any():
            constraints.append((mask, material_id))

    return constraints


@celery_app.task(bind=True, name='estimate_material')
def estimate_material_task(
    self,
    image_paths: List[str],
    camera_poses: Optional[List[List[float]]] = None,
    brdf_type: str = 'ggx',
    num_iterations: int = 500,
    learning_rate: float = 0.01,
    optimize_lights: bool = True,
    export_formats: List[str] = None,
    initial_params: Optional[Dict[str, List[float]]] = None,
    use_multimaterial: bool = False,
    num_materials: int = 3,
    use_clustering: bool = True,
    use_multiscale: bool = True,
    brush_constraints: Optional[List[Dict[str, Any]]] = None,
    export_resolution: Optional[List[int]] = None
) -> Dict[str, Any]:
    task_id = self.request.id

    try:
        device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        EstimationTaskState.update_progress(task_id, 5, 'Loading input images...')

        target_images = _load_images_from_paths(image_paths).to(device)
        num_views = len(image_paths)

        EstimationTaskState.update_progress(task_id, 10, 'Processing camera parameters...')

        cam_poses = _parse_camera_poses(camera_poses, num_views).to(device)

        EstimationTaskState.update_progress(task_id, 15, 'Initializing renderer and encoder...')

        brdf_enum = BRDFType(brdf_type.lower())
        renderer = DifferentiableRenderer(
            brdf_type=brdf_enum,
            image_size=(512, 512),
            device=device
        )

        encoder = MaterialEncoder(
            num_views=8,
            output_resolution=(256, 256),
            pretrained=False,
            predict_normal=True
        ).to(device)

        user_constraints = None
        if use_multimaterial and brush_constraints:
            h, w = 256, 256
            user_constraints = _brush_constraints_to_masks(brush_constraints, h, w, device)

        if use_multimaterial:
            num_materials = min(max(1, num_materials), MAX_MATERIALS)

            config = MultiMaterialOptimizationConfig(
                num_iterations=num_iterations,
                learning_rate=learning_rate,
                optimize_lights=optimize_lights,
                verbose=True,
                device=device,
                num_materials=num_materials,
                use_multimaterial=True,
                use_segmentation=True,
                use_clustering=use_clustering,
                use_multiscale=use_multiscale,
                clustering_interval=50,
                lambda_constraint=1.0
            )

            optimizer = MultiMaterialOptimizer(
                renderer=renderer,
                encoder=encoder,
                config=config,
                device=device
            )

            initial_material_params = None
            if initial_params is not None:
                h, w = 256, 256
                initial_material_params = MultiMaterialParams(
                    h=h, w=w, num_materials=num_materials, device=device
                )

            EstimationTaskState.update_progress(task_id, 20, f'Starting multi-material optimization ({num_materials} materials)...')

            def progress_callback(iteration: int, params, loss_dict: Dict[str, float]):
                progress = 20 + int(75 * iteration / num_iterations)
                message = f'Iteration {iteration}/{num_iterations}'
                loss = loss_dict.get('total', 0.0)
                EstimationTaskState.update_progress(task_id, progress, message, loss)

            result = optimizer.optimize(
                target_images=target_images,
                camera_poses=cam_poses,
                initial_material_params=initial_material_params,
                user_constraints=user_constraints,
                callback=progress_callback
            )

            is_multi_material = True
            material_params_for_export = result.material_params

        else:
            config = OptimizationConfig(
                num_iterations=num_iterations,
                learning_rate=learning_rate,
                optimize_lights=optimize_lights,
                verbose=True,
                device=device,
                use_multiscale=use_multiscale
            )

            optimizer = InverseMaterialOptimizer(
                renderer=renderer,
                encoder=encoder,
                config=config,
                device=device
            )

            initial_material_params = None
            if initial_params is not None:
                h, w = 256, 256
                initial_material_params = MaterialParams(
                    base_color=torch.tensor(initial_params.get('base_color', [0.5, 0.5, 0.5]),
                                           device=device).view(1, 1, 3).expand(h, w, 3).clone().detach().requires_grad_(),
                    roughness=torch.tensor(initial_params.get('roughness', [0.5]),
                                          device=device).view(1, 1, 1).expand(h, w, 1).clone().detach().requires_grad_(),
                    metallic=torch.tensor(initial_params.get('metallic', [0.0]),
                                         device=device).view(1, 1, 1).expand(h, w, 1).clone().detach().requires_grad_()
                )

            EstimationTaskState.update_progress(task_id, 20, 'Starting single-material optimization...')

            def progress_callback(iteration: int, params: MaterialParams, loss_dict: Dict[str, float]):
                progress = 20 + int(75 * iteration / num_iterations)
                message = f'Iteration {iteration}/{num_iterations}'
                loss = loss_dict.get('total', 0.0)
                EstimationTaskState.update_progress(task_id, progress, message, loss)

            result = optimizer.optimize(
                target_images=target_images,
                camera_poses=cam_poses,
                initial_material_params=initial_material_params,
                callback=progress_callback
            )

            is_multi_material = False
            material_params_for_export = result.material_params

        EstimationTaskState.update_progress(task_id, 95, 'Exporting results...')

        exporter = MaterialExporter()
        export_formats = export_formats or ['materialx', 'json', 'textures']
        export_results = {}

        resolution = None
        if export_resolution is not None and len(export_resolution) == 2:
            resolution = (export_resolution[0], export_resolution[1])

        for fmt in export_formats:
            try:
                export_format = ExportFormat(fmt.lower())
                export_result = exporter.export(
                    material_params=material_params_for_export,
                    job_id=task_id,
                    format=export_format,
                    light_positions=result.light_positions,
                    light_intensities=result.light_intensities,
                    resolution=resolution,
                    is_multi_material=is_multi_material
                )
                export_results[fmt] = export_result
            except Exception as e:
                export_results[fmt] = {'error': str(e)}

        rendered_images = []
        for i, img in enumerate(result.rendered_images):
            img_path = f"data/outputs/{task_id}/rendered_{i}.png"
            os.makedirs(os.path.dirname(img_path), exist_ok=True)
            img_array = (img.detach().cpu().numpy() * 255).astype(np.uint8)
            Image.fromarray(img_array).save(img_path)
            rendered_images.append(img_path)

        EstimationTaskState.set_completed(task_id, {
            'export_results': export_results,
            'rendered_images': rendered_images,
            'loss_history': result.loss_history,
            'final_loss': result.loss_history[-1] if result.loss_history else None,
            'iterations': result.iteration,
            'task_id': task_id
        })

        return {
            'task_id': task_id,
            'status': 'completed',
            'export_results': export_results,
            'rendered_images': rendered_images,
            'loss_history': result.loss_history,
            'final_loss': result.loss_history[-1] if result.loss_history else None,
            'iterations': result.iteration
        }

    except Exception as e:
        import traceback
        error_msg = f"{str(e)}\n{traceback.format_exc()}"
        EstimationTaskState.set_failed(task_id, error_msg)
        self.update_state(state='FAILURE', meta={'error': error_msg})
        raise
