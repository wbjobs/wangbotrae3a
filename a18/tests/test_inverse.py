import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import torch
import pytest
import numpy as np
from pathlib import Path

from core.renderer import (
    BRDFType,
    DifferentiableRenderer,
    MaterialParams
)
from core.optimizer import (
    InverseMaterialOptimizer,
    OptimizationConfig,
    OptimizationResult
)


class TestOptimizationConfig:
    def test_default_config(self):
        config = OptimizationConfig()
        assert config.num_iterations == 500
        assert config.learning_rate == 0.01
        assert config.lambda_l1 == 1.0
        assert config.optimize_lights == True
        assert config.use_multiscale == True
        assert config.use_gradient_clipping == True
        assert config.use_early_stopping == True
        assert config.lr_scheduler_type == "cosine"

    def test_custom_config(self):
        config = OptimizationConfig(
            num_iterations=100,
            learning_rate=0.05,
            lambda_perceptual=0.5,
            use_multiscale=False,
            use_early_stopping=False
        )
        assert config.num_iterations == 100
        assert config.learning_rate == 0.05
        assert config.lambda_perceptual == 0.5
        assert config.use_multiscale == False
        assert config.use_early_stopping == False

    def test_multiscale_config(self):
        config = OptimizationConfig(
            multiscale_levels=[64, 128],
            multiscale_iterations=[30, 70]
        )
        assert config.multiscale_levels == [64, 128]
        assert config.multiscale_iterations == [30, 70]


class TestLosses:
    def test_perceptual_loss(self):
        from core.optimizer import PerceptualLoss

        loss_fn = PerceptualLoss()

        x = torch.rand(1, 3, 64, 64)
        y = torch.rand(1, 3, 64, 64)

        loss = loss_fn(x, y)
        assert loss.item() > 0
        assert not torch.isnan(loss)

        loss_same = loss_fn(x, x)
        assert loss_same.item() < loss.item()

    def test_total_variation_loss(self):
        from core.optimizer import TotalVariationLoss

        loss_fn = TotalVariationLoss()

        smooth = torch.ones(1, 3, 32, 32)
        tv_smooth = loss_fn(smooth)

        noisy = torch.rand(1, 3, 32, 32)
        tv_noisy = loss_fn(noisy)

        assert tv_smooth.item() < tv_noisy.item()
        assert not torch.isnan(tv_smooth)


class TestInverseOptimizer:
    def test_initialization(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(64, 64)
        )

        config = OptimizationConfig(
            num_iterations=10,
            learning_rate=0.01,
            verbose=False
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=config
        )

        assert optimizer.renderer is not None
        assert optimizer.config is not None

    def test_init_light_positions(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(64, 64)
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=OptimizationConfig(verbose=False)
        )

        positions, intensities = optimizer._init_light_positions(num_lights=3)

        assert positions.shape == (3, 3)
        assert intensities.shape == (3, 3)
        assert positions.requires_grad
        assert intensities.requires_grad

    def test_resize_material_params(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(64, 64)
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=OptimizationConfig(verbose=False)
        )

        h, w = 32, 32
        params = MaterialParams(
            base_color=torch.ones(h, w, 3),
            roughness=torch.ones(h, w, 1),
            metallic=torch.ones(h, w, 1)
        )

        resized = optimizer._resize_material_params(params, (64, 64))
        assert resized.base_color.shape == (64, 64, 3)
        assert resized.roughness.shape == (64, 64, 1)
        assert resized.metallic.shape == (64, 64, 1)

    def test_clamp_material_params(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=OptimizationConfig(verbose=False)
        )

        h, w = 32, 32
        params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 2.0,
            roughness=torch.ones(h, w, 1) * 2.0,
            metallic=torch.ones(h, w, 1) * -1.0
        )

        optimizer._clamp_material_params(params)

        assert torch.all(params.base_color <= 1.0)
        assert torch.all(params.base_color >= 0.0)
        assert torch.all(params.roughness <= 1.0)
        assert torch.all(params.roughness >= 0.001)
        assert torch.all(params.metallic <= 1.0)
        assert torch.all(params.metallic >= 0.0)

    def test_compute_loss(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=OptimizationConfig(verbose=False)
        )

        h, w = 32, 32
        material_params = MaterialParams(
            base_color=torch.ones(h, w, 3),
            roughness=torch.ones(h, w, 1),
            metallic=torch.ones(h, w, 1)
        )

        rendered = torch.rand(1, 32, 32, 3)
        target = torch.rand(1, 32, 32, 3)

        loss, loss_dict = optimizer._compute_loss(rendered, target, material_params)

        assert 'l1' in loss_dict
        assert 'total' in loss_dict
        assert loss.item() > 0

    def test_optimize_lights(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        config = OptimizationConfig(
            num_light_estimation_iterations=5,
            verbose=False
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=config
        )

        h, w = 32, 32
        material_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.5,
            metallic=torch.zeros(h, w, 1)
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        true_light_pos = torch.tensor([[1.5, 1.5, 1.5]])
        true_light_int = torch.tensor([[5.0, 5.0, 5.0]])

        target_images = renderer.render(
            material_params=material_params,
            camera_poses=camera_pose,
            light_positions=true_light_pos,
            light_intensities=true_light_int
        )

        opt_pos, opt_int = optimizer.optimize_lights(
            material_params=material_params,
            target_images=target_images,
            camera_poses=camera_pose,
            num_lights=1,
            num_iterations=10
        )

        assert opt_pos.shape == true_light_pos.shape
        assert opt_int.shape == true_light_int.shape

    def test_optimize_multiscale(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(64, 64)
        )

        config = OptimizationConfig(
            use_multiscale=True,
            multiscale_levels=[32, 64],
            multiscale_iterations=[5, 5],
            optimize_lights=False,
            verbose=False
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=config
        )

        h, w = 64, 64

        true_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.3,
            metallic=torch.ones(h, w, 1) * 0.7
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 2.0, 2.0]])
        light_intensities = torch.tensor([[5.0, 5.0, 5.0]])

        target_images = renderer.render(
            material_params=true_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        initial_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.5,
            roughness=torch.ones(h, w, 1) * 0.5,
            metallic=torch.zeros(h, w, 1)
        )

        result = optimizer.optimize(
            target_images=target_images,
            camera_poses=camera_pose,
            initial_material_params=initial_params,
            initial_light_positions=light_positions,
            initial_light_intensities=light_intensities
        )

        assert isinstance(result, OptimizationResult)
        assert len(result.loss_history) > 0
        assert result.loss_history[-1] < result.loss_history[0]

    def test_optimize_single_scale(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        config = OptimizationConfig(
            num_iterations=10,
            learning_rate=0.05,
            optimize_lights=False,
            use_multiscale=False,
            verbose=False
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=config
        )

        h, w = 32, 32

        true_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.3,
            metallic=torch.ones(h, w, 1) * 0.7
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 2.0, 2.0]])
        light_intensities = torch.tensor([[5.0, 5.0, 5.0]])

        target_images = renderer.render(
            material_params=true_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        initial_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.5,
            roughness=torch.ones(h, w, 1) * 0.5,
            metallic=torch.zeros(h, w, 1)
        )

        result = optimizer.optimize(
            target_images=target_images,
            camera_poses=camera_pose,
            initial_material_params=initial_params,
            initial_light_positions=light_positions,
            initial_light_intensities=light_intensities
        )

        assert isinstance(result, OptimizationResult)
        assert len(result.loss_history) == 10
        assert result.loss_history[-1] < result.loss_history[0]

    def test_optimization_callback(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        config = OptimizationConfig(
            num_iterations=5,
            verbose=False,
            use_multiscale=False,
            optimize_lights=False
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=config
        )

        h, w = 32, 32

        true_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.3,
            metallic=torch.ones(h, w, 1) * 0.0
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 2.0, 2.0]])
        light_intensities = torch.tensor([[5.0, 5.0, 5.0]])

        target_images = renderer.render(
            material_params=true_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        iterations = []

        def callback(iteration, params, loss_dict):
            iterations.append(iteration)

        result = optimizer.optimize(
            target_images=target_images,
            camera_poses=camera_pose,
            initial_light_positions=light_positions,
            initial_light_intensities=light_intensities,
            callback=callback
        )

        assert len(iterations) == 5

    def test_gradient_clipping(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        config = OptimizationConfig(
            num_iterations=3,
            use_gradient_clipping=True,
            grad_clip_norm=0.1,
            verbose=False,
            use_multiscale=False,
            optimize_lights=False
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=config
        )

        h, w = 32, 32

        true_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.3,
            metallic=torch.ones(h, w, 1) * 0.0
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 2.0, 2.0]])
        light_intensities = torch.tensor([[5.0, 5.0, 5.0]])

        target_images = renderer.render(
            material_params=true_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        result = optimizer.optimize(
            target_images=target_images,
            camera_poses=camera_pose,
            initial_light_positions=light_positions,
            initial_light_intensities=light_intensities
        )

        assert isinstance(result, OptimizationResult)
        assert len(result.loss_history) == 3

    def test_optimization_result_converged_field(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        config = OptimizationConfig(
            num_iterations=5,
            verbose=False,
            use_multiscale=False,
            optimize_lights=False
        )

        optimizer = InverseMaterialOptimizer(
            renderer=renderer,
            config=config
        )

        h, w = 32, 32

        true_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.3,
            metallic=torch.ones(h, w, 1) * 0.0
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 2.0, 2.0]])
        light_intensities = torch.tensor([[5.0, 5.0, 5.0]])

        target_images = renderer.render(
            material_params=true_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        result = optimizer.optimize(
            target_images=target_images,
            camera_poses=camera_pose,
            initial_light_positions=light_positions,
            initial_light_intensities=light_intensities
        )

        assert hasattr(result, 'converged')
        assert isinstance(result.converged, bool)


if __name__ == '__main__':
    pytest.main([__file__, '-v'])
