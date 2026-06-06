from typing import Dict, Optional, Tuple, List
import torch
import torch.nn as nn
import torch.nn.functional as F
import numpy as np

from .brdf import (
    BRDFType,
    LambertianBRDF,
    GGXBRDF,
    DisneyPrincipledBRDF,
    safe_normalize,
    dot_clamp
)


class MaterialParams:
    def __init__(
        self,
        base_color: torch.Tensor,
        roughness: torch.Tensor,
        metallic: torch.Tensor,
        normal: Optional[torch.Tensor] = None,
        specular: Optional[torch.Tensor] = None,
        specular_tint: Optional[torch.Tensor] = None,
        anisotropic: Optional[torch.Tensor] = None,
        sheen: Optional[torch.Tensor] = None,
        sheen_tint: Optional[torch.Tensor] = None,
        clearcoat: Optional[torch.Tensor] = None,
        clearcoat_gloss: Optional[torch.Tensor] = None
    ):
        self.base_color = base_color
        self.roughness = roughness
        self.metallic = metallic
        self.normal = normal
        self.specular = specular if specular is not None else torch.ones_like(roughness) * 0.5
        self.specular_tint = specular_tint if specular_tint is not None else torch.zeros_like(roughness)
        self.anisotropic = anisotropic if anisotropic is not None else torch.zeros_like(roughness)
        self.sheen = sheen if sheen is not None else torch.zeros_like(roughness)
        self.sheen_tint = sheen_tint if sheen_tint is not None else torch.zeros_like(roughness)
        self.clearcoat = clearcoat if clearcoat is not None else torch.zeros_like(roughness)
        self.clearcoat_gloss = clearcoat_gloss if clearcoat_gloss is not None else torch.ones_like(roughness)

    def to_dict(self) -> Dict[str, torch.Tensor]:
        return {
            'base_color': self.base_color,
            'roughness': self.roughness,
            'metallic': self.metallic,
            'normal': self.normal,
            'specular': self.specular,
            'specular_tint': self.specular_tint,
            'anisotropic': self.anisotropic,
            'sheen': self.sheen,
            'sheen_tint': self.sheen_tint,
            'clearcoat': self.clearcoat,
            'clearcoat_gloss': self.clearcoat_gloss
        }

    def clone(self) -> 'MaterialParams':
        return MaterialParams(
            base_color=self.base_color.clone().detach().requires_grad_(),
            roughness=self.roughness.clone().detach().requires_grad_(),
            metallic=self.metallic.clone().detach().requires_grad_(),
            normal=self.normal.clone().detach().requires_grad_() if self.normal is not None else None,
            specular=self.specular.clone().detach().requires_grad_(),
            specular_tint=self.specular_tint.clone().detach().requires_grad_(),
            anisotropic=self.anisotropic.clone().detach().requires_grad_(),
            sheen=self.sheen.clone().detach().requires_grad_(),
            sheen_tint=self.sheen_tint.clone().detach().requires_grad_(),
            clearcoat=self.clearcoat.clone().detach().requires_grad_(),
            clearcoat_gloss=self.clearcoat_gloss.clone().detach().requires_grad_()
        )

    def parameters(self) -> List[torch.Tensor]:
        params = [self.base_color, self.roughness, self.metallic]
        if self.normal is not None:
            params.append(self.normal)
        params.extend([
            self.specular, self.specular_tint, self.anisotropic,
            self.sheen, self.sheen_tint, self.clearcoat, self.clearcoat_gloss
        ])
        return params


class DifferentiableRenderer(nn.Module):
    def __init__(
        self,
        brdf_type: BRDFType = BRDFType.GGX,
        image_size: Tuple[int, int] = (512, 512),
        device: Optional[torch.device] = None
    ):
        super().__init__()
        self.brdf_type = brdf_type
        self.image_size = image_size
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')

        if brdf_type == BRDFType.LAMBERTIAN:
            self.brdf = LambertianBRDF()
        elif brdf_type == BRDFType.GGX:
            self.brdf = GGXBRDF()
        else:
            self.brdf = DisneyPrincipledBRDF()

        self.to(self.device)

    def generate_ray_directions(
        self,
        camera_pose: torch.Tensor,
        fov: float = 60.0
    ) -> torch.Tensor:
        h, w = self.image_size
        i, j = torch.meshgrid(
            torch.linspace(0, w - 1, w, device=self.device),
            torch.linspace(0, h - 1, h, device=self.device),
            indexing='ij'
        )
        i = (i - w / 2) / (w / 2)
        j = -(j - h / 2) / (h / 2)

        fov_rad = fov * np.pi / 180.0
        focal = 1.0 / torch.tan(torch.tensor(fov_rad / 2.0, device=self.device))

        directions = torch.stack([
            i,
            j,
            -torch.ones_like(i, device=self.device) * focal
        ], dim=-1)

        directions = safe_normalize(directions)

        rotation = camera_pose[:3, :3]
        directions = torch.matmul(directions, rotation.T)

        return directions

    def intersect_sphere(
        self,
        ray_origins: torch.Tensor,
        ray_directions: torch.Tensor,
        sphere_radius: float = 1.0
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        b = 2.0 * (ray_origins * ray_directions).sum(dim=-1)
        c = (ray_origins * ray_origins).sum(dim=-1) - sphere_radius ** 2

        discriminant = b ** 2 - 4.0 * c
        mask = discriminant >= 0

        t = torch.where(
            mask,
            (-b - torch.sqrt(torch.clamp(discriminant, min=0.0))) / 2.0,
            torch.zeros_like(b)
        )

        hit_points = ray_origins + t.unsqueeze(-1) * ray_directions
        normals = safe_normalize(hit_points)

        return hit_points, normals

    def render(
        self,
        material_params: MaterialParams,
        camera_poses: torch.Tensor,
        light_positions: torch.Tensor,
        light_intensities: torch.Tensor,
        fov: float = 60.0,
        use_disney_extra: bool = False
    ) -> torch.Tensor:
        batch_size = camera_poses.shape[0]
        h, w = self.image_size

        rendered_images = []

        for cam_idx in range(batch_size):
            camera_pose = camera_poses[cam_idx]
            ray_directions = self.generate_ray_directions(camera_pose, fov)
            ray_origins = camera_pose[:3, 3].expand(h, w, 3)

            hit_points, hit_normals = self.intersect_sphere(ray_origins, ray_directions)
            mask = (hit_points ** 2).sum(dim=-1) < 2.0

            base_color = F.interpolate(
                material_params.base_color.permute(2, 0, 1).unsqueeze(0),
                size=(h, w),
                mode='bilinear',
                align_corners=False
            ).squeeze(0).permute(1, 2, 0)

            roughness = F.interpolate(
                material_params.roughness.permute(2, 0, 1).unsqueeze(0),
                size=(h, w),
                mode='bilinear',
                align_corners=False
            ).squeeze(0).permute(1, 2, 0)

            metallic = F.interpolate(
                material_params.metallic.permute(2, 0, 1).unsqueeze(0),
                size=(h, w),
                mode='bilinear',
                align_corners=False
            ).squeeze(0).permute(1, 2, 0)

            if material_params.normal is not None:
                normal_map = F.interpolate(
                    material_params.normal.permute(2, 0, 1).unsqueeze(0),
                    size=(h, w),
                    mode='bilinear',
                    align_corners=False
                ).squeeze(0).permute(1, 2, 0)
                hit_normals = safe_normalize(hit_normals + normal_map * 0.1)

            view_dir = safe_normalize(ray_origins - hit_points)

            total_color = torch.zeros(h, w, 3, device=self.device)

            for light_idx in range(light_positions.shape[0]):
                light_pos = light_positions[light_idx]
                light_intensity = light_intensities[light_idx]

                light_dir = safe_normalize(light_pos.unsqueeze(0).unsqueeze(0) - hit_points)
                distance = torch.norm(light_pos.unsqueeze(0).unsqueeze(0) - hit_points, dim=-1, keepdim=True)
                attenuation = 1.0 / (distance ** 2 + 1e-6)

                brdf_params = {
                    'base_color': base_color,
                    'roughness': roughness,
                    'metallic': metallic,
                    'normal': hit_normals,
                    'view_dir': view_dir,
                    'light_dir': light_dir
                }

                if self.brdf_type == BRDFType.DISNEY_PRINCIPLED or use_disney_extra:
                    disney_params = material_params.to_dict()
                    for key in ['specular', 'specular_tint', 'anisotropic',
                                'sheen', 'sheen_tint', 'clearcoat', 'clearcoat_gloss']:
                        param = F.interpolate(
                            disney_params[key].permute(2, 0, 1).unsqueeze(0),
                            size=(h, w),
                            mode='bilinear',
                            align_corners=False
                        ).squeeze(0).permute(1, 2, 0)
                        brdf_params[key] = param

                radiance = self.brdf(**brdf_params) * light_intensity * attenuation
                total_color += radiance

            total_color = torch.where(
                mask.unsqueeze(-1),
                total_color,
                torch.zeros_like(total_color)
            )

            total_color = torch.clamp(total_color, 0.0, 1.0)
            rendered_images.append(total_color)

        return torch.stack(rendered_images, dim=0)

    def forward(
        self,
        material_params: MaterialParams,
        camera_poses: torch.Tensor,
        light_positions: torch.Tensor,
        light_intensities: torch.Tensor,
        **kwargs
    ) -> torch.Tensor:
        return self.render(
            material_params=material_params,
            camera_poses=camera_poses,
            light_positions=light_positions,
            light_intensities=light_intensities,
            **kwargs
        )
