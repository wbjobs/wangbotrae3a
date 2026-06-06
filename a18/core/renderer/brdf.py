import enum
import torch
import torch.nn as nn
import torch.nn.functional as F


class BRDFType(enum.Enum):
    LAMBERTIAN = "lambertian"
    GGX = "ggx"
    DISNEY_PRINCIPLED = "disney_principled"


def safe_normalize(v: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    norm = torch.norm(v, dim=-1, keepdim=True)
    return v / (norm + eps)


def dot_clamp(a: torch.Tensor, b: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    return torch.clamp((a * b).sum(dim=-1, keepdim=True), eps, 1.0)


class LambertianBRDF(nn.Module):
    def __init__(self):
        super().__init__()

    def forward(
        self,
        base_color: torch.Tensor,
        normal: torch.Tensor,
        view_dir: torch.Tensor,
        light_dir: torch.Tensor,
        **kwargs
    ) -> torch.Tensor:
        n_dot_l = dot_clamp(normal, light_dir)
        return base_color * n_dot_l / torch.pi


class GGXBRDF(nn.Module):
    def __init__(self):
        super().__init__()

    def distribution_ggx(
        self,
        normal: torch.Tensor,
        half_vector: torch.Tensor,
        roughness: torch.Tensor
    ) -> torch.Tensor:
        alpha = roughness ** 2
        alpha_sq = alpha ** 2
        n_dot_h = dot_clamp(normal, half_vector)
        denom = n_dot_h ** 2 * (alpha_sq - 1.0) + 1.0
        return alpha_sq / (torch.pi * denom ** 2 + 1e-6)

    def geometry_schlick_ggx(
        self,
        cos_theta: torch.Tensor,
        roughness: torch.Tensor
    ) -> torch.Tensor:
        r = roughness + 1.0
        k = (r * r) / 8.0
        denom = cos_theta * (1.0 - k) + k
        return cos_theta / (denom + 1e-6)

    def geometry_smith(
        self,
        normal: torch.Tensor,
        view_dir: torch.Tensor,
        light_dir: torch.Tensor,
        roughness: torch.Tensor
    ) -> torch.Tensor:
        n_dot_v = dot_clamp(normal, view_dir)
        n_dot_l = dot_clamp(normal, light_dir)
        ggx1 = self.geometry_schlick_ggx(n_dot_v, roughness)
        ggx2 = self.geometry_schlick_ggx(n_dot_l, roughness)
        return ggx1 * ggx2

    def fresnel_schlick(
        self,
        cos_theta: torch.Tensor,
        f0: torch.Tensor
    ) -> torch.Tensor:
        return f0 + (1.0 - f0) * torch.pow(1.0 - cos_theta, 5.0)

    def forward(
        self,
        base_color: torch.Tensor,
        roughness: torch.Tensor,
        metallic: torch.Tensor,
        normal: torch.Tensor,
        view_dir: torch.Tensor,
        light_dir: torch.Tensor,
        **kwargs
    ) -> torch.Tensor:
        half_vector = safe_normalize(view_dir + light_dir)

        f0 = torch.ones_like(base_color) * 0.04
        f0 = torch.lerp(f0, base_color, metallic)

        specular_dist = self.distribution_ggx(normal, half_vector, roughness)
        geometry = self.geometry_smith(normal, view_dir, light_dir, roughness)
        fresnel = self.fresnel_schlick(dot_clamp(half_vector, view_dir), f0)

        specular_numerator = specular_dist * geometry * fresnel
        n_dot_v = dot_clamp(normal, view_dir)
        n_dot_l = dot_clamp(normal, light_dir)
        specular_denominator = 4.0 * n_dot_v * n_dot_l + 1e-6
        specular = specular_numerator / specular_denominator

        k_s = fresnel
        k_d = (1.0 - k_s) * (1.0 - metallic)
        diffuse = k_d * base_color / torch.pi

        n_dot_l = dot_clamp(normal, light_dir)
        return (diffuse + specular) * n_dot_l


class DisneyPrincipledBRDF(nn.Module):
    def __init__(self):
        super().__init__()

    def schlick_roughness(
        self,
        cos_theta: torch.Tensor,
        roughness: torch.Tensor
    ) -> torch.Tensor:
        return 1.0 / (cos_theta * (1.0 - roughness) + roughness + 1e-6)

    def smith_ggx(
        self,
        n_dot_v: torch.Tensor,
        n_dot_l: torch.Tensor,
        roughness: torch.Tensor
    ) -> torch.Tensor:
        ggx_v = self.schlick_roughness(n_dot_v, roughness)
        ggx_l = self.schlick_roughness(n_dot_l, roughness)
        return ggx_v * ggx_l

    def ggx_distribution(
        self,
        n_dot_h: torch.Tensor,
        roughness: torch.Tensor
    ) -> torch.Tensor:
        alpha = roughness ** 2
        alpha_sq = alpha ** 2
        denom = n_dot_h ** 2 * (alpha_sq - 1.0) + 1.0
        return alpha_sq / (torch.pi * denom ** 2 + 1e-6)

    def fresnel_schlick(
        self,
        cos_theta: torch.Tensor,
        f0: torch.Tensor
    ) -> torch.Tensor:
        return f0 + (1.0 - f0) * torch.pow(torch.clamp(1.0 - cos_theta, 0.0, 1.0), 5.0)

    def forward(
        self,
        base_color: torch.Tensor,
        roughness: torch.Tensor,
        metallic: torch.Tensor,
        specular: torch.Tensor,
        specular_tint: torch.Tensor,
        anisotropic: torch.Tensor,
        sheen: torch.Tensor,
        sheen_tint: torch.Tensor,
        clearcoat: torch.Tensor,
        clearcoat_gloss: torch.Tensor,
        normal: torch.Tensor,
        view_dir: torch.Tensor,
        light_dir: torch.Tensor,
        **kwargs
    ) -> torch.Tensor:
        half_vector = safe_normalize(view_dir + light_dir)

        n_dot_v = dot_clamp(normal, view_dir)
        n_dot_l = dot_clamp(normal, light_dir)
        n_dot_h = dot_clamp(normal, half_vector)
        l_dot_h = dot_clamp(light_dir, half_vector)

        cd_lin = base_color
        c_spec = torch.lerp(
            torch.ones_like(cd_lin) * specular,
            cd_lin,
            specular_tint
        )

        aspect_ratio = torch.sqrt(1.0 - anisotropic * 0.9)
        ax = torch.max(roughness ** 2 / aspect_ratio, torch.tensor(0.001))
        ay = torch.max(roughness ** 2 * aspect_ratio, torch.tensor(0.001))

        alpha_g = (roughness + 1.0) ** 2 / 8.0
        gl = self.smith_ggx(n_dot_l, n_dot_v, alpha_g)

        d = self.ggx_distribution(n_dot_h, roughness)
        fh = self.fresnel_schlick(l_dot_h, c_spec)
        specular = d * fh * gl

        cdiff = cd_lin * (1.0 - metallic)
        fl = self.fresnel_schlick(n_dot_l, torch.tensor(0.04))
        fv = self.fresnel_schlick(n_dot_v, torch.tensor(0.04))

        roughness_inv = 1.0 - roughness
        rr = roughness_inv ** 5
        f90 = 0.5 + 2.0 * l_dot_h ** 2 * roughness
        diffuse_factor = (1.0 + (f90 - 1.0) * fl) * (1.0 + (f90 - 1.0) * fv)
        diffuse = diffuse_factor * cdiff / torch.pi

        h_dot_n = n_dot_h
        h_dot_n_clamped = torch.clamp(h_dot_n, 0.0, 1.0)
        lh = l_dot_h
        fh_sheen = self.fresnel_schlick(lh, torch.tensor(0.0))
        c_sheen = torch.lerp(torch.ones_like(cd_lin), cd_lin, sheen_tint)
        sheen_component = fh_sheen * sheen * c_sheen

        dr = self.ggx_distribution(h_dot_n_clamped, torch.lerp(torch.tensor(0.1), torch.tensor(0.001), clearcoat_gloss))
        fr = self.fresnel_schlick(l_dot_h, torch.tensor(0.04))
        gr = self.smith_ggx(n_dot_l, n_dot_v, torch.tensor(0.25))
        clearcoat_component = 0.25 * clearcoat * dr * fr * gr

        total = (diffuse + sheen_component) * (1.0 - metallic) + specular + clearcoat_component
        return total * n_dot_l
