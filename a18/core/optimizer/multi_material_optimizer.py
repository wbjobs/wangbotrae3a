from typing import Optional, Tuple, Dict, List, Callable
from dataclasses import dataclass, field
import torch
import torch.nn as nn
import torch.nn.functional as F
import numpy as np
from pathlib import Path

from ..renderer import (
    DifferentiableRenderer,
    BRDFType,
    MaterialParams
)
from ..materials import (
    MultiMaterialParams,
    MaterialSegmentationNet,
    MaterialClusterer,
    ClusteringConfig,
    MAX_MATERIALS
)
from .inverse_optimizer import (
    OptimizationConfig,
    OptimizationResult,
    PerceptualLoss,
    TotalVariationLoss
)


@dataclass
class MultiMaterialOptimizationConfig(OptimizationConfig):
    """多材质优化配置"""
    num_materials: int = MAX_MATERIALS
    use_multimaterial: bool = True
    use_segmentation: bool = True
    lambda_segmentation: float = 0.1
    lambda_constraint: float = 1.0
    lambda_material_smoothness: float = 0.05

    use_clustering: bool = True
    clustering_interval: int = 50

    learn_material_ids: bool = True
    material_id_learning_rate: float = 0.001


class MultiMaterialOptimizationResult:
    """多材质优化结果"""

    def __init__(
        self,
        material_params: MultiMaterialParams,
        light_positions: torch.Tensor,
        light_intensities: torch.Tensor,
        loss_history: List[float],
        rendered_images: torch.Tensor,
        iteration: int,
        converged: bool = False
    ):
        self.material_params = material_params
        self.light_positions = light_positions
        self.light_intensities = light_intensities
        self.loss_history = loss_history
        self.rendered_images = rendered_images
        self.iteration = iteration
        self.converged = converged


class MultiMaterialInverseOptimizer:
    """
    多材质逆向优化器
    同时优化材质库参数和像素级材质ID分配
    支持用户笔刷约束和自动材质聚类
    """

    def __init__(
        self,
        renderer: DifferentiableRenderer,
        segmentation_net: Optional[MaterialSegmentationNet] = None,
        clusterer: Optional[MaterialClusterer] = None,
        config: Optional[MultiMaterialOptimizationConfig] = None,
        device: Optional[torch.device] = None
    ):
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.renderer = renderer.to(self.device)
        self.segmentation_net = segmentation_net
        self.clusterer = clusterer or MaterialClusterer()
        self.config = config or MultiMaterialOptimizationConfig(device=self.device)

        self.perceptual_loss = PerceptualLoss().to(self.device)
        self.tv_loss = TotalVariationLoss()

    def _init_multi_material_params(
        self,
        h: int,
        w: int,
        initial_params: Optional[MultiMaterialParams] = None,
        images: Optional[torch.Tensor] = None
    ) -> MultiMaterialParams:
        """初始化多材质参数"""
        if initial_params is not None:
            return initial_params

        params = MultiMaterialParams(
            h=h,
            w=w,
            num_materials=self.config.num_materials,
            device=self.device
        )

        if self.config.use_segmentation and self.segmentation_net is not None and images is not None:
            with torch.no_grad():
                seg_logits, init_mat_params = self.segmentation_net(images.unsqueeze(0))

                id_map = self.segmentation_net.predict_material_id_map(images.unsqueeze(0))
                params.material_id_map = id_map

                for i in range(min(self.config.num_materials, init_mat_params['base_colors'].shape[1])):
                    params.material_library.base_colors.data[i] = init_mat_params['base_colors'][0, i]
                    params.material_library.roughnesses.data[i] = init_mat_params['roughnesses'][0, i]
                    params.material_library.metallics.data[i] = init_mat_params['metallics'][0, i]
                    params.material_library.normals.data[i] = init_mat_params['normals'][0, i]

        return params

    def _compute_multi_material_loss(
        self,
        rendered: torch.Tensor,
        target: torch.Tensor,
        material_params: MultiMaterialParams,
        segmentation_logits: Optional[torch.Tensor] = None
    ) -> Tuple[torch.Tensor, Dict[str, float]]:
        """计算多材质损失"""
        loss_dict = {}

        l1_loss = F.l1_loss(rendered, target)
        loss_dict['l1'] = l1_loss.item()

        total_loss = self.config.lambda_l1 * l1_loss

        if self.config.lambda_perceptual > 0:
            rendered_perm = rendered.permute(0, 3, 1, 2)
            target_perm = target.permute(0, 3, 1, 2)
            perc_loss = self.perceptual_loss(rendered_perm, target_perm)
            loss_dict['perceptual'] = perc_loss.item()
            total_loss += self.config.lambda_perceptual * perc_loss

        if self.config.lambda_tv > 0:
            tv_loss = self.tv_loss(material_params.base_color)
            loss_dict['tv'] = tv_loss.item()
            total_loss += self.config.lambda_tv * tv_loss

        if self.config.lambda_segmentation > 0:
            seg_loss = self.clusterer.get_segmentation_loss(material_params, segmentation_logits)
            loss_dict['segmentation'] = seg_loss.item()
            total_loss += self.config.lambda_segmentation * seg_loss

        if self.config.lambda_constraint > 0:
            constraint_loss = material_params.get_user_constraint_loss()
            loss_dict['constraint'] = constraint_loss.item()
            total_loss += self.config.lambda_constraint * constraint_loss

        if self.config.lambda_material_smoothness > 0:
            ids = material_params.material_id_map.material_ids.float()
            smoothness_loss = torch.abs(ids[:, 1:] - ids[:, :-1]).mean() + \
                             torch.abs(ids[1:, :] - ids[:-1, :]).mean()
            loss_dict['material_smoothness'] = smoothness_loss.item()
            total_loss += self.config.lambda_material_smoothness * smoothness_loss

        loss_dict['total'] = total_loss.item()
        return total_loss, loss_dict

    def _resize_multi_material_params(
        self,
        params: MultiMaterialParams,
        new_size: Tuple[int, int]
    ) -> MultiMaterialParams:
        """调整多材质参数的分辨率"""
        h, w = new_size
        old_h, old_w = params.h, params.w

        new_params = MultiMaterialParams(h, w, params.num_materials, self.device)

        new_params.material_library = params.material_library.clone()

        old_ids = params.material_id_map.material_ids.float()
        old_ids = old_ids.unsqueeze(0).unsqueeze(0)
        new_ids = F.interpolate(old_ids, size=(h, w), mode='nearest')
        new_params.material_id_map.material_ids = new_ids.squeeze().long()

        old_conf = params.material_id_map.confidence.permute(2, 0, 1).unsqueeze(0)
        new_conf = F.interpolate(old_conf, size=(h, w), mode='bilinear', align_corners=False)
        new_params.material_id_map.confidence = new_conf.squeeze().permute(1, 2, 0)

        if params._user_constraints.any():
            old_mask = params._user_constraints.float().unsqueeze(0).unsqueeze(0)
            new_mask = F.interpolate(old_mask, size=(h, w), mode='nearest')
            new_params._user_constraints = new_mask.squeeze().bool()

            old_constraint_ids = params._constraint_material_ids.float().unsqueeze(0).unsqueeze(0)
            new_constraint_ids = F.interpolate(old_constraint_ids, size=(h, w), mode='nearest')
            new_params._constraint_material_ids = new_constraint_ids.squeeze().long()

        return new_params

    def _optimize_single_scale_multi_material(
        self,
        target_images: torch.Tensor,
        camera_poses: torch.Tensor,
        material_params: MultiMaterialParams,
        light_positions: torch.Tensor,
        light_intensities: torch.Tensor,
        scale_size: int,
        num_iterations: int,
        callback: Optional[Callable] = None,
        global_iteration: int = 0
    ) -> Tuple[MultiMaterialParams, torch.Tensor, torch.Tensor, List[float], int, bool]:
        """单尺度多材质优化"""
        h, w = scale_size, scale_size
        num_views = target_images.shape[0]

        target_resized = F.interpolate(
            target_images.permute(0, 3, 1, 2),
            size=(h, w),
            mode='bilinear',
            align_corners=False
        ).permute(0, 2, 3, 1)

        material_params = self._resize_multi_material_params(material_params, (h, w))

        light_positions = light_positions.detach().requires_grad_()
        light_intensities = light_intensities.detach().requires_grad_()

        lib_params = material_params.parameters()
        params_to_optimize = lib_params + [light_positions, light_intensities]

        if self.config.learn_material_ids:
            material_id_logits = torch.zeros(
                h, w, material_params.num_materials,
                device=self.device, requires_grad=True
            )
            params_to_optimize.append(material_id_logits)

        if self.config.optimizer_type.lower() == "adam":
            optimizer = torch.optim.Adam(
                params_to_optimize,
                lr=self.config.learning_rate,
                betas=(self.config.beta1, self.config.beta2)
            )
        else:
            optimizer = torch.optim.SGD(
                params_to_optimize,
                lr=self.config.learning_rate,
                momentum=0.9
            )

        if self.config.lr_scheduler_type.lower() == "cosine":
            scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
                optimizer,
                T_max=num_iterations,
                eta_min=self.config.lr_min
            )
        else:
            scheduler = torch.optim.lr_scheduler.StepLR(
                optimizer,
                step_size=self.config.lr_scheduler_step,
                gamma=self.config.lr_scheduler_gamma
            )

        original_renderer_size = self.renderer.image_size
        self.renderer.image_size = (h, w)

        loss_history = []
        best_loss = float('inf')
        patience_counter = 0
        converged = False

        for iteration in range(num_iterations):
            if self.config.learn_material_ids:
                material_params.material_id_map.update_from_logits(material_id_logits)

            rendered = self.renderer.render(
                material_params=material_params,
                camera_poses=camera_poses,
                light_positions=light_positions,
                light_intensities=light_intensities
            )

            seg_logits = material_id_logits.permute(2, 0, 1) if self.config.learn_material_ids else None
            total_loss, loss_dict = self._compute_multi_material_loss(
                rendered, target_resized, material_params, seg_logits
            )

            optimizer.zero_grad()
            total_loss.backward()

            if self.config.use_gradient_clipping:
                torch.nn.utils.clip_grad_norm_(params_to_optimize, self.config.grad_clip_norm)

            optimizer.step()
            scheduler.step()

            material_params.material_library.clamp_params()
            with torch.no_grad():
                light_intensities.clamp_(0.0)

            if self.config.use_clustering and iteration > 0 and iteration % self.config.clustering_interval == 0:
                material_params = self.clusterer.update_material_assignment(material_params, target_images)

            current_loss = loss_dict['total']
            loss_history.append(current_loss)

            if self.config.use_early_stopping:
                if best_loss - current_loss > self.config.early_stopping_min_delta:
                    best_loss = current_loss
                    patience_counter = 0
                else:
                    patience_counter += 1

                if patience_counter >= self.config.early_stopping_patience:
                    if self.config.verbose:
                        print(f"Early stopping at iteration {iteration}")
                    converged = True
                    break

            if self.config.verbose and iteration % self.config.save_interval == 0:
                loss_str = ", ".join([f"{k}: {v:.6f}" for k, v in loss_dict.items()])
                current_lr = scheduler.get_last_lr()[0]
                num_mats = material_params.num_materials
                print(f"Scale {h}x{w} Iter {iteration}/{num_iterations}, lr: {current_lr:.6f}, mats: {num_mats}, {loss_str}")

            if callback is not None:
                callback(global_iteration + iteration, material_params, loss_dict)

        self.renderer.image_size = original_renderer_size

        return material_params, light_positions.detach(), light_intensities.detach(), loss_history, iteration + 1, converged

    def optimize(
        self,
        target_images: torch.Tensor,
        camera_poses: torch.Tensor,
        initial_material_params: Optional[MultiMaterialParams] = None,
        initial_light_positions: Optional[torch.Tensor] = None,
        initial_light_intensities: Optional[torch.Tensor] = None,
        user_constraints: Optional[List[Tuple[torch.Tensor, int]]] = None,
        callback: Optional[Callable[[int, MultiMaterialParams, Dict[str, float]], None]] = None
    ) -> MultiMaterialOptimizationResult:
        """
        执行多材质逆向优化

        Args:
            target_images: [num_views, H, W, 3] 目标图像
            camera_poses: [num_views, 4, 4] 相机位姿
            initial_material_params: 初始多材质参数
            initial_light_positions: 初始光源位置
            initial_light_intensities: 初始光源强度
            user_constraints: 用户约束列表 [(mask, material_id), ...]
            callback: 迭代回调函数

        Returns:
            优化结果
        """
        target_images = target_images.to(self.device)
        camera_poses = camera_poses.to(self.device)

        target_h, target_w = target_images.shape[1:3]

        material_params = self._init_multi_material_params(
            target_h, target_w,
            initial_material_params,
            target_images
        )

        if user_constraints is not None:
            for mask, mat_id in user_constraints:
                material_params.add_user_constraint(mask, mat_id)

        if initial_light_positions is None or initial_light_intensities is None:
            from ..renderer import safe_normalize
            angles = torch.linspace(0, 2 * np.pi, 3, device=self.device)
            light_positions = torch.stack([
                3.0 * torch.cos(angles),
                torch.ones(3, device=self.device) * 1.5,
                3.0 * torch.sin(angles)
            ], dim=-1).requires_grad_()
            light_intensities = torch.ones(3, 3, device=self.device) * 5.0
        else:
            light_positions = initial_light_positions.to(self.device).detach()
            light_intensities = initial_light_intensities.to(self.device).detach()

        all_loss_history = []
        global_iteration = 0
        final_converged = False

        if self.config.use_multiscale:
            if self.config.verbose:
                print("Starting multi-scale multi-material optimization...")

            for scale_idx, (scale_size, scale_iter) in enumerate(zip(
                self.config.multiscale_levels,
                self.config.multiscale_iterations
            )):
                if self.config.verbose:
                    print(f"\n=== Scale {scale_idx + 1}/{len(self.config.multiscale_levels)}: "
                          f"{scale_size}x{scale_size}, {scale_iter} iterations ===")

                material_params, light_positions, light_intensities, scale_losses, actual_iters, converged = \
                    self._optimize_single_scale_multi_material(
                        target_images=target_images,
                        camera_poses=camera_poses,
                        material_params=material_params,
                        light_positions=light_positions,
                        light_intensities=light_intensities,
                        scale_size=scale_size,
                        num_iterations=scale_iter,
                        callback=callback,
                        global_iteration=global_iteration
                    )

                all_loss_history.extend(scale_losses)
                global_iteration += actual_iters

                if converged and scale_idx == len(self.config.multiscale_levels) - 1:
                    final_converged = True
        else:
            if self.config.verbose:
                print("Starting single-scale multi-material optimization...")

            material_params, light_positions, light_intensities, all_loss_history, actual_iters, final_converged = \
                self._optimize_single_scale_multi_material(
                    target_images=target_images,
                    camera_poses=camera_poses,
                    material_params=material_params,
                    light_positions=light_positions,
                    light_intensities=light_intensities,
                    scale_size=target_h,
                    num_iterations=self.config.num_iterations,
                    callback=callback
                )
            global_iteration = actual_iters

        if self.config.use_clustering:
            if self.config.verbose:
                print("Final clustering pass...")
            material_params = self.clusterer.merge_similar_materials(material_params)

        final_rendered = self.renderer.render(
            material_params=material_params,
            camera_poses=camera_poses,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        return MultiMaterialOptimizationResult(
            material_params=material_params,
            light_positions=light_positions,
            light_intensities=light_intensities,
            loss_history=all_loss_history,
            rendered_images=final_rendered.detach(),
            iteration=global_iteration,
            converged=final_converged
        )
