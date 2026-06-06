import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import torch
import numpy as np
from pathlib import Path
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


def run_demo():
    print("=" * 60)
    print("Differentiable Rendering Material Estimation Demo")
    print("=" * 60)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"\nUsing device: {device}")

    h, w = 64, 64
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

    config = OptimizationConfig(
        num_iterations=50,
        learning_rate=0.05,
        optimize_lights=False,
        verbose=True
    )

    optimizer = InverseMaterialOptimizer(
        renderer=renderer,
        config=config,
        device=device
    )
    print("\nOptimizer initialized.")

    initial_params = MaterialParams(
        base_color=torch.ones(h, w, 3) * 0.5,
        roughness=torch.ones(h, w, 1) * 0.5,
        metallic=torch.zeros(h, w, 1)
    )

    print("\nStarting optimization...")
    print("-" * 60)

    result = optimizer.optimize(
        target_images=target_images,
        camera_poses=camera_poses,
        initial_material_params=initial_params,
        initial_light_positions=light_pos,
        initial_light_intensities=light_int
    )

    print("-" * 60)
    print("\nOptimization completed!")

    print(f"\nInitial loss: {result.loss_history[0]:.6f}")
    print(f"Final loss: {result.loss_history[-1]:.6f}")
    print(f"Loss reduction: {(1 - result.loss_history[-1] / result.loss_history[0]) * 100:.2f}%")

    output_dir = Path("data/outputs/demo")
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"\nSaving results to {output_dir}...")

    plt.figure(figsize=(10, 5))
    plt.plot(result.loss_history)
    plt.xlabel('Iteration')
    plt.ylabel('Loss')
    plt.title('Optimization Loss Curve')
    plt.grid(True, alpha=0.3)
    plt.savefig(output_dir / 'loss_curve.png', dpi=150, bbox_inches='tight')
    plt.close()

    with torch.no_grad():
        final_rendered = renderer.render(
            material_params=result.material_params,
            camera_poses=camera_poses,
            light_positions=result.light_positions,
            light_intensities=result.light_intensities
        )

    fig, axes = plt.subplots(2, num_views, figsize=(4 * num_views, 8))
    for i in range(num_views):
        axes[0, i].imshow(target_images[i].cpu().numpy())
        axes[0, i].set_title(f'Target View {i+1}')
        axes[0, i].axis('off')

        axes[1, i].imshow(final_rendered[i].cpu().numpy())
        axes[1, i].set_title(f'Estimated View {i+1}')
        axes[1, i].axis('off')
    plt.tight_layout()
    plt.savefig(output_dir / 'comparison.png', dpi=150, bbox_inches='tight')
    plt.close()

    fig, axes = plt.subplots(2, 3, figsize=(12, 8))

    with torch.no_grad():
        axes[0, 0].imshow(true_params.base_color.cpu().numpy())
        axes[0, 0].set_title('True Base Color')
        axes[0, 0].axis('off')

        axes[0, 1].imshow(true_params.roughness.cpu().numpy().squeeze(), cmap='gray', vmin=0, vmax=1)
        axes[0, 1].set_title('True Roughness')
        axes[0, 1].axis('off')

        axes[0, 2].imshow(true_params.metallic.cpu().numpy().squeeze(), cmap='gray', vmin=0, vmax=1)
        axes[0, 2].set_title('True Metallic')
        axes[0, 2].axis('off')

        axes[1, 0].imshow(result.material_params.base_color.cpu().numpy())
        axes[1, 0].set_title('Estimated Base Color')
        axes[1, 0].axis('off')

        axes[1, 1].imshow(result.material_params.roughness.cpu().numpy().squeeze(), cmap='gray', vmin=0, vmax=1)
        axes[1, 1].set_title('Estimated Roughness')
        axes[1, 1].axis('off')

        axes[1, 2].imshow(result.material_params.metallic.cpu().numpy().squeeze(), cmap='gray', vmin=0, vmax=1)
        axes[1, 2].set_title('Estimated Metallic')
        axes[1, 2].axis('off')

    plt.tight_layout()
    plt.savefig(output_dir / 'material_params.png', dpi=150, bbox_inches='tight')
    plt.close()

    print("\n" + "=" * 60)
    print("Demo completed successfully!")
    print("Results saved to data/outputs/demo/")
    print("=" * 60)


if __name__ == '__main__':
    run_demo()
