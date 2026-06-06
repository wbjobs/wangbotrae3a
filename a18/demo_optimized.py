import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import torch
import numpy as np
from pathlib import Path
import time
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

from core.renderer import (
    BRDFType,
    DifferentiableRenderer,
    MaterialParams
)
from core.optimizer import (
    InverseMaterialOptimizer,
    OptimizationConfig
)


def generate_synthetic_target(renderer, h, w, num_views=4):
    """生成合成目标图像用于演示"""
    true_params = MaterialParams(
        base_color=torch.ones(h, w, 3) * torch.tensor([0.8, 0.2, 0.2]),
        roughness=torch.ones(h, w, 1) * 0.3,
        metallic=torch.ones(h, w, 1) * 0.7
    )

    camera_poses = []
    for i in range(num_views):
        angle = 2 * np.pi * i / num_views
        pose = torch.eye(4)
        pose[:3, 3] = torch.tensor([
            3.0 * np.cos(angle),
            0.0,
            3.0 * np.sin(angle)
        ])
        camera_poses.append(pose)
    camera_poses = torch.stack(camera_poses, dim=0)

    light_positions = torch.tensor([[2.0, 2.0, 2.0]])
    light_intensities = torch.tensor([[5.0, 5.0, 5.0]])

    target_images = renderer.render(
        material_params=true_params,
        camera_poses=camera_poses,
        light_positions=light_positions,
        light_intensities=light_intensities
    )

    return target_images, camera_poses, light_positions, light_intensities, true_params


def run_comparison_demo():
    print("=" * 70)
    print("Optimized Inverse Material Estimation - Performance Comparison")
    print("=" * 70)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"\nUsing device: {device}")

    h, w = 128, 128
    num_views = 4

    print(f"\nImage size: {h}x{w}")
    print(f"Number of views: {num_views}")

    renderer = DifferentiableRenderer(
        brdf_type=BRDFType.GGX,
        image_size=(h, w),
        device=device
    )
    print("\nRenderer initialized.")

    print("\nGenerating synthetic target images...")
    target_images, camera_poses, light_pos, light_int, true_params = generate_synthetic_target(
        renderer, h, w, num_views
    )
    print(f"Target images shape: {target_images.shape}")

    print("\n" + "=" * 70)
    print("Test 1: Original Method (Single scale, SGD-like)")
    print("=" * 70)

    config_original = OptimizationConfig(
        num_iterations=200,
        learning_rate=0.01,
        optimizer_type="sgd",
        lr_scheduler_type="step",
        optimize_lights=False,
        use_multiscale=False,
        use_gradient_clipping=False,
        use_early_stopping=False,
        verbose=True,
        save_interval=20
    )

    optimizer_original = InverseMaterialOptimizer(
        renderer=renderer,
        config=config_original,
        device=device
    )

    initial_params = MaterialParams(
        base_color=torch.ones(h, w, 3) * 0.5,
        roughness=torch.ones(h, w, 1) * 0.5,
        metallic=torch.zeros(h, w, 1)
    )

    start_time = time.time()
    result_original = optimizer_original.optimize(
        target_images=target_images,
        camera_poses=camera_poses,
        initial_material_params=initial_params,
        initial_light_positions=light_pos,
        initial_light_intensities=light_int
    )
    time_original = time.time() - start_time

    print(f"\nOriginal Method Results:")
    print(f"  Time: {time_original:.2f}s")
    print(f"  Iterations: {result_original.iteration}")
    print(f"  Initial loss: {result_original.loss_history[0]:.6f}")
    print(f"  Final loss: {result_original.loss_history[-1]:.6f}")
    print(f"  Loss reduction: {(1 - result_original.loss_history[-1] / result_original.loss_history[0]) * 100:.2f}%")

    print("\n" + "=" * 70)
    print("Test 2: Optimized Method (Multi-scale + Adam + Cosine + Early Stop)")
    print("=" * 70)

    config_optimized = OptimizationConfig(
        learning_rate=0.01,
        lr_min=1e-6,
        optimizer_type="adam",
        beta1=0.9,
        beta2=0.999,
        lr_scheduler_type="cosine",
        optimize_lights=False,
        use_multiscale=True,
        multiscale_levels=[32, 64, 128],
        multiscale_iterations=[30, 50, 120],
        use_gradient_clipping=True,
        grad_clip_norm=1.0,
        use_early_stopping=True,
        early_stopping_patience=30,
        early_stopping_min_delta=1e-4,
        verbose=True,
        save_interval=10
    )

    optimizer_optimized = InverseMaterialOptimizer(
        renderer=renderer,
        config=config_optimized,
        device=device
    )

    initial_params_opt = MaterialParams(
        base_color=torch.ones(h, w, 3) * 0.5,
        roughness=torch.ones(h, w, 1) * 0.5,
        metallic=torch.zeros(h, w, 1)
    )

    start_time = time.time()
    result_optimized = optimizer_optimized.optimize(
        target_images=target_images,
        camera_poses=camera_poses,
        initial_material_params=initial_params_opt,
        initial_light_positions=light_pos,
        initial_light_intensities=light_int
    )
    time_optimized = time.time() - start_time

    print(f"\nOptimized Method Results:")
    print(f"  Time: {time_optimized:.2f}s")
    print(f"  Iterations: {result_optimized.iteration}")
    print(f"  Converged: {result_optimized.converged}")
    print(f"  Initial loss: {result_optimized.loss_history[0]:.6f}")
    print(f"  Final loss: {result_optimized.loss_history[-1]:.6f}")
    print(f"  Loss reduction: {(1 - result_optimized.loss_history[-1] / result_optimized.loss_history[0]) * 100:.2f}%")

    print("\n" + "=" * 70)
    print("Comparison Summary")
    print("=" * 70)
    print(f"Speedup: {time_original / time_optimized:.2f}x faster")
    print(f"Final loss improvement: {result_original.loss_history[-1] - result_optimized.loss_history[-1]:.6f}")
    print(f"Better final loss: {result_optimized.loss_history[-1] < result_original.loss_history[-1]}")

    output_dir = Path("data/outputs/optimized_demo")
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"\nSaving results to {output_dir}...")

    plt.figure(figsize=(12, 6))
    plt.plot(result_original.loss_history, label='Original (SGD)', alpha=0.7)
    plt.plot(result_optimized.loss_history, label='Optimized (Adam+Multiscale)', alpha=0.7)
    plt.xlabel('Iteration')
    plt.ylabel('Loss')
    plt.title('Loss Curve Comparison')
    plt.legend()
    plt.grid(True, alpha=0.3)
    plt.yscale('log')
    plt.savefig(output_dir / 'loss_comparison.png', dpi=150, bbox_inches='tight')
    plt.close()

    with torch.no_grad():
        final_rendered_original = renderer.render(
            material_params=result_original.material_params,
            camera_poses=camera_poses,
            light_positions=result_original.light_positions,
            light_intensities=result_original.light_intensities
        )
        final_rendered_optimized = renderer.render(
            material_params=result_optimized.material_params,
            camera_poses=camera_poses,
            light_positions=result_optimized.light_positions,
            light_intensities=result_optimized.light_intensities
        )

    view_idx = 0
    fig, axes = plt.subplots(2, 3, figsize=(15, 10))

    axes[0, 0].imshow(target_images[view_idx].cpu().numpy())
    axes[0, 0].set_title('Ground Truth')
    axes[0, 0].axis('off')

    axes[0, 1].imshow(final_rendered_original[view_idx].cpu().numpy())
    axes[0, 1].set_title(f'Original Method\nLoss: {result_original.loss_history[-1]:.4f}')
    axes[0, 1].axis('off')

    axes[0, 2].imshow(final_rendered_optimized[view_idx].cpu().numpy())
    axes[0, 2].set_title(f'Optimized Method\nLoss: {result_optimized.loss_history[-1]:.4f}')
    axes[0, 2].axis('off')

    with torch.no_grad():
        axes[1, 0].imshow(true_params.base_color.cpu().numpy())
        axes[1, 0].set_title('True Base Color')
        axes[1, 0].axis('off')

        axes[1, 1].imshow(result_original.material_params.base_color.cpu().numpy())
        axes[1, 1].set_title('Original Estimated Color')
        axes[1, 1].axis('off')

        axes[1, 2].imshow(result_optimized.material_params.base_color.cpu().numpy())
        axes[1, 2].set_title('Optimized Estimated Color')
        axes[1, 2].axis('off')

    plt.tight_layout()
    plt.savefig(output_dir / 'visual_comparison.png', dpi=150, bbox_inches='tight')
    plt.close()

    print("\n" + "=" * 70)
    print("Demo completed successfully!")
    print("Results saved to data/outputs/optimized_demo/")
    print("=" * 70)


if __name__ == '__main__':
    run_comparison_demo()
