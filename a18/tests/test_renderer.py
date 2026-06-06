import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import torch
import pytest
import numpy as np

from core.renderer import (
    BRDFType,
    LambertianBRDF,
    GGXBRDF,
    DisneyPrincipledBRDF,
    DifferentiableRenderer,
    MaterialParams
)


class TestBRDF:
    def test_lambertian_brdf(self):
        brdf = LambertianBRDF()
        base_color = torch.tensor([0.8, 0.2, 0.2])
        normal = torch.tensor([0.0, 1.0, 0.0])
        view_dir = torch.tensor([0.0, 0.5, -1.0])
        light_dir = torch.tensor([0.0, 1.0, 1.0])

        view_dir = view_dir / torch.norm(view_dir)
        light_dir = light_dir / torch.norm(light_dir)

        result = brdf.forward(
            base_color=base_color,
            normal=normal,
            view_dir=view_dir,
            light_dir=light_dir
        )

        assert result.shape == base_color.shape
        assert torch.all(result >= 0)
        assert not torch.isnan(result).any()

    def test_ggx_brdf(self):
        brdf = GGXBRDF()
        base_color = torch.tensor([0.8, 0.2, 0.2])
        roughness = torch.tensor([0.5])
        metallic = torch.tensor([0.0])
        normal = torch.tensor([0.0, 1.0, 0.0])
        view_dir = torch.tensor([0.0, 0.5, -1.0])
        light_dir = torch.tensor([0.0, 1.0, 1.0])

        view_dir = view_dir / torch.norm(view_dir)
        light_dir = light_dir / torch.norm(light_dir)

        result = brdf.forward(
            base_color=base_color,
            roughness=roughness,
            metallic=metallic,
            normal=normal,
            view_dir=view_dir,
            light_dir=light_dir
        )

        assert result.shape == base_color.shape
        assert torch.all(result >= 0)
        assert not torch.isnan(result).any()

    def test_ggx_metallic(self):
        brdf = GGXBRDF()
        base_color = torch.tensor([0.9, 0.8, 0.2])
        roughness = torch.tensor([0.1])
        metallic = torch.tensor([1.0])
        normal = torch.tensor([0.0, 1.0, 0.0])
        view_dir = torch.tensor([0.0, 0.5, -1.0])
        light_dir = torch.tensor([0.5, 1.0, 0.5])

        view_dir = view_dir / torch.norm(view_dir)
        light_dir = light_dir / torch.norm(light_dir)

        result = brdf.forward(
            base_color=base_color,
            roughness=roughness,
            metallic=metallic,
            normal=normal,
            view_dir=view_dir,
            light_dir=light_dir
        )

        assert result.shape == base_color.shape
        assert torch.all(result >= 0)

    def test_disney_principled_brdf(self):
        brdf = DisneyPrincipledBRDF()
        batch_size = 10
        base_color = torch.rand(batch_size, 3)
        roughness = torch.rand(batch_size, 1)
        metallic = torch.rand(batch_size, 1)
        specular = torch.rand(batch_size, 1)
        specular_tint = torch.rand(batch_size, 1)
        anisotropic = torch.rand(batch_size, 1)
        sheen = torch.rand(batch_size, 1)
        sheen_tint = torch.rand(batch_size, 1)
        clearcoat = torch.rand(batch_size, 1)
        clearcoat_gloss = torch.rand(batch_size, 1)

        normal = torch.tensor([[0.0, 1.0, 0.0]]).expand(batch_size, -1)
        view_dir = torch.tensor([[0.0, 0.5, -1.0]]).expand(batch_size, -1)
        light_dir = torch.tensor([[0.5, 1.0, 0.5]]).expand(batch_size, -1)

        view_dir = view_dir / torch.norm(view_dir, dim=-1, keepdim=True)
        light_dir = light_dir / torch.norm(light_dir, dim=-1, keepdim=True)

        result = brdf.forward(
            base_color=base_color,
            roughness=roughness,
            metallic=metallic,
            specular=specular,
            specular_tint=specular_tint,
            anisotropic=anisotropic,
            sheen=sheen,
            sheen_tint=sheen_tint,
            clearcoat=clearcoat,
            clearcoat_gloss=clearcoat_gloss,
            normal=normal,
            view_dir=view_dir,
            light_dir=light_dir
        )

        assert result.shape == base_color.shape
        assert torch.all(result >= 0)
        assert not torch.isnan(result).any()

    def test_brdf_gradient_flow(self):
        brdf = GGXBRDF()

        base_color = torch.tensor([0.8, 0.2, 0.2], requires_grad=True)
        roughness = torch.tensor([0.5], requires_grad=True)
        metallic = torch.tensor([0.0], requires_grad=True)
        normal = torch.tensor([0.0, 1.0, 0.0])
        view_dir = torch.tensor([0.0, 0.5, -1.0])
        light_dir = torch.tensor([0.0, 1.0, 1.0])

        view_dir = view_dir / torch.norm(view_dir)
        light_dir = light_dir / torch.norm(light_dir)

        result = brdf.forward(
            base_color=base_color,
            roughness=roughness,
            metallic=metallic,
            normal=normal,
            view_dir=view_dir,
            light_dir=light_dir
        )

        loss = result.sum()
        loss.backward()

        assert base_color.grad is not None
        assert roughness.grad is not None
        assert metallic.grad is not None
        assert not torch.isnan(base_color.grad).any()
        assert not torch.isnan(roughness.grad).any()


class TestMaterialParams:
    def test_material_params_creation(self):
        h, w = 256, 256
        params = MaterialParams(
            base_color=torch.ones(h, w, 3),
            roughness=torch.ones(h, w, 1) * 0.5,
            metallic=torch.zeros(h, w, 1)
        )

        assert params.base_color.shape == (h, w, 3)
        assert params.roughness.shape == (h, w, 1)
        assert params.metallic.shape == (h, w, 1)
        assert params.normal is not None

    def test_material_params_clone(self):
        h, w = 64, 64
        params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.5,
            roughness=torch.ones(h, w, 1) * 0.3,
            metallic=torch.ones(h, w, 1) * 0.7
        )

        cloned = params.clone()

        assert cloned.base_color.shape == params.base_color.shape
        assert torch.allclose(cloned.base_color, params.base_color)
        assert cloned.base_color.requires_grad

    def test_material_params_to_dict(self):
        h, w = 32, 32
        params = MaterialParams(
            base_color=torch.ones(h, w, 3),
            roughness=torch.ones(h, w, 1),
            metallic=torch.ones(h, w, 1)
        )

        d = params.to_dict()
        assert 'base_color' in d
        assert 'roughness' in d
        assert 'metallic' in d
        assert 'normal' in d

    def test_material_params_parameters(self):
        h, w = 16, 16
        params = MaterialParams(
            base_color=torch.ones(h, w, 3, requires_grad=True),
            roughness=torch.ones(h, w, 1, requires_grad=True),
            metallic=torch.ones(h, w, 1, requires_grad=True)
        )

        param_list = params.parameters()
        assert len(param_list) == 10


class TestDifferentiableRenderer:
    def test_renderer_initialization(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(128, 128)
        )

        assert renderer.brdf_type == BRDFType.GGX
        assert renderer.image_size == (128, 128)
        assert isinstance(renderer.brdf, GGXBRDF)

    def test_generate_ray_directions(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(64, 64)
        )

        camera_pose = torch.eye(4)
        camera_pose[:3, 3] = torch.tensor([0.0, 0.0, 3.0])

        directions = renderer.generate_ray_directions(camera_pose, fov=60.0)

        assert directions.shape == (64, 64, 3)
        norms = torch.norm(directions, dim=-1)
        assert torch.allclose(norms, torch.ones_like(norms), atol=1e-5)

    def test_intersect_sphere(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        h, w = 32, 32
        ray_origins = torch.tensor([0.0, 0.0, 3.0]).expand(h, w, 3)
        ray_directions = torch.zeros(h, w, 3)
        ray_directions[..., 2] = -1.0

        hit_points, normals = renderer.intersect_sphere(
            ray_origins,
            ray_directions,
            sphere_radius=1.0
        )

        assert hit_points.shape == (h, w, 3)
        assert normals.shape == (h, w, 3)

    def test_render_single_view(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(64, 64)
        )

        h, w = 64, 64
        material_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.5,
            metallic=torch.zeros(h, w, 1)
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 2.0, 2.0]])
        light_intensities = torch.tensor([[5.0, 5.0, 5.0]])

        rendered = renderer.render(
            material_params=material_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        assert rendered.shape == (1, 64, 64, 3)
        assert torch.all(rendered >= 0)
        assert torch.all(rendered <= 1)

    def test_render_multiple_views(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        h, w = 32, 32
        material_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.5,
            roughness=torch.ones(h, w, 1) * 0.3,
            metallic=torch.ones(h, w, 1) * 0.5
        )

        num_views = 4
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

        light_positions = torch.tensor([[2.0, 2.0, 2.0], [-2.0, 1.0, -2.0]])
        light_intensities = torch.tensor([[5.0, 5.0, 5.0], [3.0, 3.0, 3.0]])

        rendered = renderer.render(
            material_params=material_params,
            camera_poses=camera_poses,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        assert rendered.shape == (num_views, 32, 32, 3)

    def test_render_gradient_flow(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.GGX,
            image_size=(32, 32)
        )

        h, w = 32, 32
        material_params = MaterialParams(
            base_color=torch.ones(h, w, 3, requires_grad=True) * 0.8,
            roughness=torch.ones(h, w, 1, requires_grad=True) * 0.5,
            metallic=torch.ones(h, w, 1, requires_grad=True) * 0.0
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 2.0, 2.0]], requires_grad=True)
        light_intensities = torch.tensor([[5.0, 5.0, 5.0]], requires_grad=True)

        rendered = renderer.render(
            material_params=material_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        target = torch.ones_like(rendered) * 0.5
        loss = torch.nn.functional.l1_loss(rendered, target)
        loss.backward()

        assert material_params.base_color.grad is not None
        assert material_params.roughness.grad is not None
        assert material_params.metallic.grad is not None
        assert light_positions.grad is not None
        assert light_intensities.grad is not None

    def test_render_lambertian(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.LAMBERTIAN,
            image_size=(32, 32)
        )

        h, w = 32, 32
        material_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.8,
            roughness=torch.ones(h, w, 1) * 0.5,
            metallic=torch.zeros(h, w, 1)
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[0.0, 2.0, 0.0]])
        light_intensities = torch.tensor([[3.0, 3.0, 3.0]])

        rendered = renderer.render(
            material_params=material_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities
        )

        assert rendered.shape == (1, 32, 32, 3)
        assert torch.all(rendered >= 0)

    def test_render_disney(self):
        renderer = DifferentiableRenderer(
            brdf_type=BRDFType.DISNEY_PRINCIPLED,
            image_size=(16, 16)
        )

        h, w = 16, 16
        material_params = MaterialParams(
            base_color=torch.ones(h, w, 3) * 0.7,
            roughness=torch.ones(h, w, 1) * 0.4,
            metallic=torch.ones(h, w, 1) * 0.2,
            specular=torch.ones(h, w, 1) * 0.5,
            clearcoat=torch.ones(h, w, 1) * 0.3
        )

        camera_pose = torch.eye(4).unsqueeze(0)
        camera_pose[0, :3, 3] = torch.tensor([0.0, 0.0, 3.0])

        light_positions = torch.tensor([[2.0, 1.0, 2.0]])
        light_intensities = torch.tensor([[4.0, 4.0, 4.0]])

        rendered = renderer.render(
            material_params=material_params,
            camera_poses=camera_pose,
            light_positions=light_positions,
            light_intensities=light_intensities,
            use_disney_extra=True
        )

        assert rendered.shape == (1, 16, 16, 3)


if __name__ == '__main__':
    pytest.main([__file__, '-v'])
