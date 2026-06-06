from typing import Optional, Tuple, Dict, List, Callable
from dataclasses import dataclass, field
import torch
import torch.nn as nn
import torch.nn.functional as F
import numpy as np
from pathlib import Path

from ..renderer import (
    DifferentiableRenderer,
    MaterialParams,
    BRDFType,
    safe_normalize
)
from ..encoder import MaterialEncoder


@dataclass
class OptimizationConfig:
    num_iterations: int = 500
    learning_rate: float = 0.01
    lr_scheduler_type: str = "cosine"
    lr_min: float = 1e-6
    lr_scheduler_step: int = 100
    lr_scheduler_gamma: float = 0.5
    lambda_l1: float = 1.0
    lambda_perceptual: float = 0.1
    lambda_tv: float = 0.01
    lambda_normal_smooth: float = 0.01
    optimizer_type: str = "adam"
    beta1: float = 0.9
    beta2: float = 0.999
    optimize_lights: bool = True
    num_light_estimation_iterations: int = 50
    verbose: bool = True
    save_interval: int = 50
    device: Optional[torch.device] = None
    output_dir: Optional[Path] = None

    use_multiscale: bool = True
    multiscale_levels: List[int] = field(default_factory=lambda: [128, 256, 512])
    multiscale_iterations: List[int] = field(default_factory=lambda: [50, 100, 350])

    use_gradient_clipping: bool = True
    grad_clip_norm: float = 1.0

    use_early_stopping: bool = True
    early_stopping_patience: int = 50
    early_stopping_min_delta: float = 1e-4


@dataclass
class OptimizationResult:
    material_params: MaterialParams
    light_positions: torch.Tensor
    light_intensities: torch.Tensor
    loss_history: List[float]
    rendered_images: torch.Tensor
    iteration: int
    converged: bool = False


class PerceptualLoss(nn.Module):
    def __init__(self, feature_layers: List[int] = None):
        super().__init__()
        import torchvision.models as models
        vgg = models.vgg16(pretrained=True).features
        self.feature_extractor = nn.Sequential()
        feature_layers = feature_layers or [3, 8, 15, 22]

        for i, layer in enumerate(vgg):
            self.feature_extractor.add_module(str(i), layer)
            if i == max(feature_layers):
                break

        self.feature_layers = set(feature_layers)
        for param in self.parameters():
            param.requires_grad = False

    def forward(self, pred: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
        pred_features = []
        target_features = []

        x_pred = pred
        x_target = target

        for i, layer in enumerate(self.feature_extractor):
            x_pred = layer(x_pred)
            x_target = layer(x_target)
            if i in self.feature_layers:
                pred_features.append(x_pred)
                target_features.append(x_target)

        loss = 0.0
        for pf, tf in zip(pred_features, target_features):
            loss += F.l1_loss(pf, tf)

        return loss / len(pred_features)


class TotalVariationLoss(nn.Module):
    def __init__(self):
        super().__init__()

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        if x.dim() == 3:
            x = x.permute(2, 0, 1).unsqueeze(0)
        elif x.dim() == 4:
            x = x.permute(0, 3, 1, 2)

        dh = torch.abs(x[:, :, 1:, :] - x[:, :, :-1, :])
        dw = torch.abs(x[:, :, :, 1:] - x[:, :, :, :-1])

        return dh.mean() + dw.mean()


class InverseMaterialOptimizer:
    def __init__(
        self,
        renderer: DifferentiableRenderer,
        encoder: Optional[MaterialEncoder] = None,
        config: OptimizationConfig = None,
        device: Optional[torch.device] = None
    ):
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.renderer = renderer.to(self.device)
        self.encoder = encoder
        self.config = config or OptimizationConfig(device=self.device)

        self.perceptual_loss = PerceptualLoss().to(self.device)
        self.tv_loss = TotalVariationLoss()

    def _init_light_positions(self, num_lights: int = 3) -> Tuple[torch.Tensor, torch.Tensor]:
        angles = torch.linspace(0, 2 * np.pi, num_lights, device=self.device)
        positions = torch.stack([
            3.0 * torch.cos(angles),
            torch.ones(num_lights, device=self.device) * 1.0,
            3.0 * torch.sin(angles)
        ], dim=-1)

        intensities = torch.ones(num_lights, 3, device=self.device) * 5.0

        return positions.requires_grad_(), intensities.requires_grad_()

    def _resize_material_params(self, params: MaterialParams, new_size: Tuple[int, int]) -> MaterialParams:
        h, w = new_size

        def resize_tensor(tensor):
            if tensor is None:
                return None
            if tensor.shape[:2] == (h, w):
                return tensor
            resized = F.interpolate(
                tensor.permute(2, 0, 1).unsqueeze(0),
                size=(h, w),
                mode='bilinear',
                align_corners=False
            )
            return resized.squeeze(0).permute(1, 2, 0)

        return MaterialParams(
            base_color=resize_tensor(params.base_color),
            roughness=resize_tensor(params.roughness),
            metallic=resize_tensor(params.metallic),
            normal=resize_tensor(params.normal),
            specular=resize_tensor(params.specular),
            specular_tint=resize_tensor(params.specular_tint),
            anisotropic=resize_tensor(params.anisotropic),
            sheen=resize_tensor(params.sheen),
            sheen_tint=resize_tensor(params.sheen_tint),
            clearcoat=resize_tensor(params.clearcoat),
            clearcoat_gloss=resize_tensor(params.clearcoat_gloss)
        )

    def _compute_loss(
        self,
        rendered: torch.Tensor,
        target: torch.Tensor,
        material_params: MaterialParams
    ) -> Tuple[torch.Tensor, Dict[str, float]]:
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

        if self.config.lambda_normal_smooth > 0 and material_params.normal is not None:
            normal_smooth = self.tv_loss(material_params.normal)
            loss_dict['normal_smooth'] = normal_smooth.item()
            total_loss += self.config.lambda_normal_smooth * normal_smooth

        loss_dict['total'] = total_loss.item()

        return total_loss, loss_dict

    def _clamp_material_params(self, material_params: MaterialParams):
        with torch.no_grad():
            material_params.base_color.clamp_(0.0, 1.0)
            material_params.roughness.clamp_(0.001, 1.0)
            material_params.metallic.clamp_(0.0, 1.0)
            if material_params.normal is not None:
                material_params.normal.clamp_(-1.0, 1.0)
            material_params.specular.clamp_(0.0, 1.0)
            material_params.specular_tint.clamp_(0.0, 1.0)
            material_params.anisotropic.clamp_(0.0, 1.0)
            material_params.sheen.clamp_(0.0, 1.0)
            material_params.sheen_tint.clamp_(0.0, 1.0)
            material_params.clearcoat.clamp_(0.0, 1.0)
            material_params.clearcoat_gloss.clamp_(0.0, 1.0)

    def optimize_lights(
        self,
        material_params: MaterialParams,
        target_images: torch.Tensor,
        camera_poses: torch.Tensor,
        num_lights: int = 3,
        num_iterations: int = None
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        num_iterations = num_iterations or self.config.num_light_estimation_iterations

        light_positions, light_intensities = self._init_light_positions(num_lights)

        optimizer = torch.optim.Adam(
            [light_positions, light_intensities],
            lr=self.config.learning_rate
        )

        for iteration in range(num_iterations):
            rendered = self.renderer.render(
                material_params=material_params,
                camera_poses=camera_poses,
                light_positions=light_positions,
                light_intensities=light_intensities
            )

            loss = F.l1_loss(rendered, target_images)

            optimizer.zero_grad()
            loss.backward()
            optimizer.step()

            with torch.no_grad():
                light_intensities.clamp_(0.0)

            if self.config.verbose and iteration % 10 == 0:
                print(f"Light optimization iter {iteration}: Loss = {loss.item():.6f}")

        return light_positions.detach(), light_intensities.detach()

    def _optimize_single_scale(
        self,
        target_images: torch.Tensor,
        camera_poses: torch.Tensor,
        material_params: MaterialParams,
        light_positions: torch.Tensor,
        light_intensities: torch.Tensor,
        scale_size: int,
        num_iterations: int,
        callback: Optional[Callable] = None,
        global_iteration: int = 0
    ) -> Tuple[MaterialParams, torch.Tensor, torch.Tensor, List[float], int, bool]:
        h, w = scale_size, scale_size
        num_views = target_images.shape[0]

        target_resized = F.interpolate(
            target_images.permute(0, 3, 1, 2),
            size=(h, w),
            mode='bilinear',
            align_corners=False
        ).permute(0, 2, 3, 1)

        material_params = self._resize_material_params(material_params, (h, w))
        material_params = material_params.clone()

        light_positions = light_positions.detach().requires_grad_()
        light_intensities = light_intensities.detach().requires_grad_()

        params_to_optimize = material_params.parameters() + [light_positions, light_intensities]

        if self.config.optimizer_type.lower() == "adam":
            optimizer = torch.optim.Adam(
                params_to_optimize,
                lr=self.config.learning_rate,
                betas=(self.config.beta1, self.config.beta2)
            )
        elif self.config.optimizer_type.lower() == "sgd":
            optimizer = torch.optim.SGD(
                params_to_optimize,
                lr=self.config.learning_rate,
                momentum=0.9
            )
        else:
            optimizer = torch.optim.Adam(params_to_optimize, lr=self.config.learning_rate)

        if self.config.lr_scheduler_type.lower() == "cosine":
            scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
                optimizer,
                T_max=num_iterations,
                eta_min=self.config.lr_min
            )
        elif self.config.lr_scheduler_type.lower() == "step":
            scheduler = torch.optim.lr_scheduler.StepLR(
                optimizer,
                step_size=self.config.lr_scheduler_step,
                gamma=self.config.lr_scheduler_gamma
            )
        else:
            scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
                optimizer,
                T_max=num_iterations,
                eta_min=self.config.lr_min
            )

        original_renderer_size = self.renderer.image_size
        self.renderer.image_size = (h, w)

        loss_history = []
        best_loss = float('inf')
        patience_counter = 0
        converged = False

        for iteration in range(num_iterations):
            rendered = self.renderer.render(
                material_params=material_params,
                camera_poses=camera_poses,
                light_positions=light_positions,
                light_intensities=light_intensities
            )

            total_loss, loss_dict = self._compute_loss(rendered, target_resized, material_params)

            optimizer.zero_grad()
            total_loss.backward()

            if self.config.use_gradient_clipping:
                torch.nn.utils.clip_grad_norm_(params_to_optimize, self.config.grad_clip_norm)

            optimizer.step()
            scheduler.step()

            self._clamp_material_params(material_params)
            with torch.no_grad():
                light_intensities.clamp_(0.0)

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
                        print(f"Early stopping at iteration {iteration} (no improvement for {self.config.early_stopping_patience} steps)")
                    converged = True
                    break

            if self.config.verbose and iteration % self.config.save_interval == 0:
                loss_str = ", ".join([f"{k}: {v:.6f}" for k, v in loss_dict.items()])
                current_lr = scheduler.get_last_lr()[0]
                print(f"Scale {h}x{w} Iter {iteration}/{num_iterations}, lr: {current_lr:.6f}, {loss_str}")

            if callback is not None:
                callback(global_iteration + iteration, material_params, loss_dict)

        self.renderer.image_size = original_renderer_size

        return material_params, light_positions.detach(), light_intensities.detach(), loss_history, iteration + 1, converged

    def optimize(
        self,
        target_images: torch.Tensor,
        camera_poses: torch.Tensor,
        initial_material_params: Optional[MaterialParams] = None,
        initial_light_positions: Optional[torch.Tensor] = None,
        initial_light_intensities: Optional[torch.Tensor] = None,
        callback: Optional[Callable[[int, MaterialParams, Dict[str, float]], None]] = None
    ) -> OptimizationResult:
        target_images = target_images.to(self.device)
        camera_poses = camera_poses.to(self.device)

        target_h, target_w = target_images.shape[1:3]

        if initial_material_params is None:
            if self.encoder is not None:
                initial_material_params = self.encoder.encode(
                    target_images.unsqueeze(0),
                    camera_poses
                )
            else:
                initial_material_params = MaterialParams(
                    base_color=torch.ones(target_h, target_w, 3, device=self.device) * 0.5,
                    roughness=torch.ones(target_h, target_w, 1, device=self.device) * 0.5,
                    metallic=torch.zeros(target_h, target_w, 1, device=self.device),
                    normal=torch.zeros(target_h, target_w, 3, device=self.device)
                )

        material_params = initial_material_params

        if initial_light_positions is None or initial_light_intensities is None:
            if self.config.optimize_lights:
                light_positions, light_intensities = self.optimize_lights(
                    material_params,
                    target_images,
                    camera_poses
                )
            else:
                light_positions, light_intensities = self._init_light_positions()
        else:
            light_positions = initial_light_positions.to(self.device).detach()
            light_intensities = initial_light_intensities.to(self.device).detach()

        all_loss_history = []
        global_iteration = 0
        final_converged = False

        if self.config.use_multiscale:
            if self.config.verbose:
                print("Starting multi-scale optimization...")

            for scale_idx, (scale_size, scale_iter) in enumerate(zip(
                self.config.multiscale_levels,
                self.config.multiscale_iterations
            )):
                if self.config.verbose:
                    print(f"\n=== Scale {scale_idx + 1}/{len(self.config.multiscale_levels)}: {scale_size}x{scale_size}, {scale_iter} iterations ===")

                material_params, light_positions, light_intensities, scale_losses, actual_iters, converged = self._optimize_single_scale(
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
                print("Starting single-scale optimization...")

            material_params, light_positions, light_intensities, all_loss_history, actual_iters, final_converged = self._optimize_single_scale(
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

        final_rendered = self.renderer.render(
            material_params=material_params,
            camera_poses=camera_poses,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        return OptimizationResult(
            material_params=material_params,
            light_positions=light_positions,
            light_intensities=light_intensities,
            loss_history=all_loss_history,
            rendered_images=final_rendered.detach(),
            iteration=global_iteration,
            converged=final_converged
        )
