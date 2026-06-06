import enum
import os
from typing import Dict, Optional, List, Tuple
from pathlib import Path
import torch
import torch.nn.functional as F
import numpy as np
from PIL import Image
import json

from ..core.renderer import MaterialParams
from ..core.materials import MultiMaterialParams, MAX_MATERIALS


class ExportFormat(enum.Enum):
    MATERIALX = "materialx"
    MDL = "mdl"
    GLTF = "gltf"
    JSON = "json"
    TEXTURES = "textures"
    SUBSTANCE_PAINTER = "substance_painter"
    UNREAL = "unreal"
    UNITY = "unity"


class MaterialExporter:
    def __init__(self, output_dir: Optional[Path] = None):
        self.output_dir = output_dir or Path("data/outputs")
        self.output_dir.mkdir(parents=True, exist_ok=True)

    def _save_texture(self, tensor: torch.Tensor, filepath: Path, normalized: bool = True) -> None:
        if tensor.dim() == 3:
            array = tensor.detach().cpu().numpy()
        else:
            array = tensor.detach().cpu().numpy()

        if array.shape[-1] == 1:
            array = array.repeat(3, axis=-1)

        if normalized:
            array = (np.clip(array, 0.0, 1.0) * 255).astype(np.uint8)
        else:
            array = ((np.clip(array, -1.0, 1.0) + 1.0) / 2.0 * 255).astype(np.uint8)

        Image.fromarray(array).save(filepath)

    def _resize_tensor(self, tensor: torch.Tensor, resolution: Tuple[int, int]) -> torch.Tensor:
        if tensor is None:
            return None
        if tensor.shape[:2] == resolution:
            return tensor
        resized = F.interpolate(
            tensor.permute(2, 0, 1).unsqueeze(0),
            size=resolution,
            mode='bilinear',
            align_corners=False
        ).squeeze(0).permute(1, 2, 0)
        return resized

    def export_textures(
        self,
        material_params,
        job_id: str,
        resolution: Optional[tuple] = None,
        is_multi_material: bool = False
    ) -> Dict[str, str]:
        job_dir = self.output_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        textures = {}

        if is_multi_material and isinstance(material_params, MultiMaterialParams):
            return self._export_multi_material_textures(material_params, job_id, resolution)

        if resolution is not None:
            resize = lambda t: self._resize_tensor(t, resolution)
        else:
            resize = lambda t: t

        for name, tensor in material_params.to_dict().items():
            if tensor is not None:
                filepath = job_dir / f"{name}.png"
                normalized = name != 'normal'
                self._save_texture(resize(tensor), filepath, normalized)
                textures[name] = str(filepath)

        return textures

    def _export_multi_material_textures(
        self,
        material_params: MultiMaterialParams,
        job_id: str,
        resolution: Optional[tuple] = None
    ) -> Dict[str, str]:
        job_dir = self.output_dir / job_id / "textures"
        job_dir.mkdir(parents=True, exist_ok=True)

        textures = {}

        if resolution is not None:
            resize = lambda t: self._resize_tensor(t, resolution)
        else:
            resize = lambda t: t

        id_map_np = material_params.material_id_map.material_ids.cpu().numpy()
        id_img = (id_map_np.astype(np.float32) / (material_params.num_materials - 1) * 255).astype(np.uint8)
        id_img = np.stack([id_img, id_img, id_img], axis=-1)
        id_filepath = job_dir / "material_id.png"
        Image.fromarray(id_img).save(id_filepath)
        textures['material_id'] = str(id_filepath)

        for mat_id in range(material_params.num_materials):
            mat_dir = job_dir / f"material_{mat_id}"
            mat_dir.mkdir(parents=True, exist_ok=True)

            mask = (material_params.material_id_map.material_ids == mat_id).float().unsqueeze(-1)

            mat_params = material_params.material_library.get_material_params(mat_id)

            for name, tensor in mat_params.items():
                if tensor is not None:
                    if tensor.dim() == 1:
                        texture = tensor.view(1, 1, -1).expand(material_params.h, material_params.w, -1)
                    else:
                        texture = tensor
                    filepath = mat_dir / f"{name}.png"
                    normalized = name != 'normal'
                    self._save_texture(resize(texture), filepath, normalized)
                    textures[f"material_{mat_id}_{name}"] = str(filepath)

            mask_filepath = mat_dir / "mask.png"
            mask_gray = (mask.squeeze().cpu().numpy() * 255).astype(np.uint8)
            mask_rgb = np.stack([mask_gray, mask_gray, mask_gray], axis=-1)
            Image.fromarray(mask_rgb).save(mask_filepath)
            textures[f"material_{mat_id}_mask"] = str(mask_filepath)

        return textures

    def _generate_uv_mapping(
        self,
        h: int,
        w: int,
        tileable: bool = True
    ) -> Tuple[np.ndarray, np.ndarray]:
        """生成UV映射"""
        u = np.linspace(0, 1, w)
        v = np.linspace(0, 1, h)
        uv_u, uv_v = np.meshgrid(u, v)
        if not tileable:
            uv_v = uv_v[::-1].copy()
        return uv_u, uv_v

    def export_substance_painter(
        self,
        material_params,
        job_id: str,
        resolution: Optional[Tuple[int, int]] = None,
        is_multi_material: bool = False
    ) -> str:
        """导出为Substance Painter支持的格式"""
        job_dir = self.output_dir / job_id / "substance_painter"
        job_dir.mkdir(parents=True, exist_ok=True)

        if resolution is None:
            resolution = (2048, 2048)

        if is_multi_material and isinstance(material_params, MultiMaterialParams):
            sp_data = {
                "version": "2.0",
                "type": "multi_material_project",
                "num_materials": material_params.num_materials,
                "resolution": resolution,
                "materials": []
            }

            for mat_id in range(material_params.num_materials):
                mat_params = material_params.material_library.get_material_params(mat_id)
                mat_name = material_params.material_library.material_names[mat_id]

                mat_data = {
                    "name": mat_name,
                    "id": mat_id,
                    "parameters": {}
                }

                for name, tensor in mat_params.items():
                    if tensor is not None:
                        mean_val = tensor.mean().item()
                        mat_data["parameters"][name] = {
                            "value": mean_val,
                            "texture": f"textures/material_{mat_id}_{name}.png"
                        }

                sp_data["materials"].append(mat_data)

            sp_data["material_id_map"] = "textures/material_id.png"

        else:
            sp_data = {
                "version": "2.0",
                "type": "single_material_project",
                "resolution": resolution,
                "parameters": {}
            }

            for name, tensor in material_params.to_dict().items():
                if tensor is not None:
                    mean_val = tensor.mean().item()
                    sp_data["parameters"][name] = {
                        "value": mean_val,
                        "texture": f"textures/{name}.png"
                    }

        filepath = job_dir / "material_project.spsm"
        filepath.write_text(json.dumps(sp_data, indent=2))

        textures_dir = job_dir / "textures"
        textures_dir.mkdir(parents=True, exist_ok=True)
        self.export_textures(material_params, job_id, resolution, is_multi_material)

        return str(filepath)

    def export_unreal(
        self,
        material_params,
        job_id: str,
        resolution: Optional[Tuple[int, int]] = None
    ) -> str:
        """导出为Unreal Engine支持的格式"""
        job_dir = self.output_dir / job_id / "unreal"
        job_dir.mkdir(parents=True, exist_ok=True)

        if resolution is None:
            resolution = (2048, 2048)

        textures = self.export_textures(material_params, job_id, resolution)

        ue_material = {
            "version": "5.0",
            "type": "Material",
            "name": "MI_EstimatedMaterial",
            "parent": "/Engine/EngineMaterials/WorldGridMaterial.WorldGridMaterial",
            "properties": {
                "ShadingModel": "MSM_DefaultLit",
                "BlendMode": "BLEND_Opaque",
                "TwoSided": False,
                "UseMaterialAttributes": False
            },
            "texture_parameters": [
                {
                    "name": "BaseColor",
                    "texture": textures.get('base_color', ''),
                    "sampler": {
                        "AddressX": "TA_Wrap",
                        "AddressY": "TA_Wrap",
                        "Filter": "TF_Default"
                    }
                },
                {
                    "name": "Normal",
                    "texture": textures.get('normal', ''),
                    "sampler": {
                        "AddressX": "TA_Wrap",
                        "AddressY": "TA_Wrap",
                        "Filter": "TF_Default"
                    }
                },
                {
                    "name": "Roughness",
                    "texture": textures.get('roughness', ''),
                    "sampler": {
                        "AddressX": "TA_Wrap",
                        "AddressY": "TA_Wrap",
                        "Filter": "TF_Default"
                    }
                },
                {
                    "name": "Metallic",
                    "texture": textures.get('metallic', ''),
                    "sampler": {
                        "AddressX": "TA_Wrap",
                        "AddressY": "TA_Wrap",
                        "Filter": "TF_Default"
                    }
                },
                {
                    "name": "Specular",
                    "texture": textures.get('specular', ''),
                    "sampler": {
                        "AddressX": "TA_Wrap",
                        "AddressY": "TA_Wrap",
                        "Filter": "TF_Default"
                    }
                }
            ]
        }

        filepath = job_dir / "MaterialInstance.uasset.json"
        filepath.write_text(json.dumps(ue_material, indent=2))

        return str(filepath)

    def export_unity(
        self,
        material_params,
        job_id: str,
        resolution: Optional[Tuple[int, int]] = None
    ) -> str:
        """导出为Unity支持的格式"""
        job_dir = self.output_dir / job_id / "unity"
        job_dir.mkdir(parents=True, exist_ok=True)

        if resolution is None:
            resolution = (2048, 2048)

        textures = self.export_textures(material_params, job_id, resolution)

        unity_material = {
            "version": "2022.3.0f1",
            "type": "Material",
            "name": "MAT_EstimatedMaterial",
            "shader": "Shader Graphs/Standard",
            "properties": {
                "_Mode": 0,
                "_SrcBlend": 1,
                "_DstBlend": 0,
                "_ZWrite": 1
            },
            "textures": {
                "_BaseMap": {
                    "path": textures.get('base_color', ''),
                    "scale": {"x": 1, "y": 1},
                    "offset": {"x": 0, "y": 0}
                },
                "_BumpMap": {
                    "path": textures.get('normal', ''),
                    "scale": {"x": 1, "y": 1},
                    "offset": {"x": 0, "y": 0}
                },
                "_MetallicGlossMap": {
                    "path": textures.get('metallic', ''),
                    "scale": {"x": 1, "y": 1},
                    "offset": {"x": 0, "y": 0}
                },
                "_SpecGlossMap": {
                    "path": textures.get('roughness', ''),
                    "scale": {"x": 1, "y": 1},
                    "offset": {"x": 0, "y": 0}
                },
                "_OcclusionMap": {
                    "path": textures.get('specular', ''),
                    "scale": {"x": 1, "y": 1},
                    "offset": {"x": 0, "y": 0}
                }
            },
            "colors": {
                "_BaseColor": {"r": 1, "g": 1, "b": 1, "a": 1}
            },
            "floats": {
                "_Metallic": 0,
                "_Glossiness": 0.5,
                "_BumpScale": 1
            }
        }

        filepath = job_dir / "MAT_EstimatedMaterial.mat.json"
        filepath.write_text(json.dumps(unity_material, indent=2))

        return str(filepath)

    def export_materialx(
        self,
        material_params,
        job_id: str,
        material_name: str = "estimated_material",
        is_multi_material: bool = False
    ) -> str:
        job_dir = self.output_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        textures = self.export_textures(material_params, job_id, is_multi_material=is_multi_material)

        if is_multi_material and isinstance(material_params, MultiMaterialParams):
            materials_content = []

            for mat_id in range(material_params.num_materials):
                mat_name = material_params.material_library.material_names[mat_id]

                mat_content = f'''  <material name="{mat_name}" type="surfaceshader">
    <input name="surfaceshader" nodename="SR_{mat_name}" type="surfaceshader"/>
  </material>

  <standard_surface name="SR_{mat_name}" type="surfaceshader">
    <input name="base_color" type="color3" value="1,1,1">
      <image name="base_color_image" type="color3">
        <input name="file" type="filename" value="textures/material_{mat_id}_base_color.png"/>
      </image>
    </input>
    <input name="specular_roughness" type="float" value="1">
      <image name="roughness_image" type="float">
        <input name="file" type="filename" value="textures/material_{mat_id}_roughness.png"/>
      </image>
    </input>
    <input name="metalness" type="float" value="0">
      <image name="metallic_image" type="float">
        <input name="file" type="filename" value="textures/material_{mat_id}_metallic.png"/>
      </image>
    </input>
  </standard_surface>
'''
                materials_content.append(mat_content)

            mtlx_content = f'''<?xml version="1.0"?>
<materialx version="1.38">
{''.join(materials_content)}
</materialx>
'''
        else:
            mtlx_content = f'''<?xml version="1.0"?>
<materialx version="1.38">
  <material name="{material_name}" type="surfaceshader">
    <input name="surfaceshader" nodename="SR_{material_name}" type="surfaceshader"/>
  </material>

  <standard_surface name="SR_{material_name}" type="surfaceshader">
    <input name="base_color" type="color3" value="1,1,1">
      <image name="base_color_image" type="color3">
        <input name="file" type="filename" value="base_color.png"/>
      </image>
    </input>
    <input name="specular_roughness" type="float" value="1">
      <image name="roughness_image" type="float">
        <input name="file" type="filename" value="roughness.png"/>
      </image>
    </input>
    <input name="metalness" type="float" value="0">
      <image name="metallic_image" type="float">
        <input name="file" type="filename" value="metallic.png"/>
      </image>
    </input>
    <input name="specular" type="float" value="1">
      <image name="specular_image" type="float">
        <input name="file" type="filename" value="specular.png"/>
      </image>
    </input>
    <input name="coat" type="float" value="0">
      <image name="clearcoat_image" type="float">
        <input name="file" type="filename" value="clearcoat.png"/>
      </image>
    </input>
    <input name="normal" type="vector3" value="0,0,1">
      <normalmap name="normal_map" type="vector3">
        <input name="in" type="vector3" value="0,0,1">
          <image name="normal_image" type="vector3">
            <input name="file" type="filename" value="normal.png"/>
          </image>
        </input>
      </normalmap>
    </input>
  </standard_surface>
</materialx>
'''

        filepath = job_dir / f"{material_name}.mtlx"
        filepath.write_text(mtlx_content)
        return str(filepath)

    def export_mdl(
        self,
        material_params,
        job_id: str,
        material_name: str = "estimated_material",
        is_multi_material: bool = False
    ) -> str:
        job_dir = self.output_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        textures = self.export_textures(material_params, job_id, is_multi_material=is_multi_material)

        if is_multi_material and isinstance(material_params, MultiMaterialParams):
            materials_content = []

            for mat_id in range(material_params.num_materials):
                mat_name = material_params.material_library.material_names[mat_id]
                mat_params = material_params.material_library.get_material_params(mat_id)

                base_color = mat_params['base_color'].tolist()
                roughness = mat_params['roughness'].item()
                metallic = mat_params['metallic'].item()

                mdl_mat = f'''export material {mat_name}(
    uniform color base_color = color({base_color[0]:.3f}, {base_color[1]:.3f}, {base_color[2]:.3f}),
    uniform float roughness = {roughness:.3f},
    uniform float metallic = {metallic:.3f}
) = material(
    surface: material_surface(
        scattering: df::custom_curve_layer(
            material: df::material_bsdf(
                base: df::diffuse_reflection_bsdf(
                    tint: base_color * (1.0 - metallic)
                ),
                specular: df::specular_bsdf(
                    tint: lerp(
                        color(0.04, 0.04, 0.04),
                        base_color,
                        metallic
                    ),
                    roughness: roughness
                )
            )
        )
    )
);
'''
                materials_content.append(mdl_mat)

            mdl_content = f'''mdl 1.6;
import ::df::*;
import ::base::*;
import ::tex::*;
import ::state::*;

{''.join(materials_content)}
'''
        else:
            mdl_content = f'''mdl 1.6;
import ::df::*;
import ::base::*;
import ::tex::*;
import ::state::*;

export material {material_name}(
    uniform color base_color = color(0.5, 0.5, 0.5),
    uniform float roughness = 0.5,
    uniform float metallic = 0.0,
    uniform float specular = 0.5,
    uniform float clearcoat = 0.0,
    uniform float clearcoat_gloss = 0.0,
    uniform float sheen = 0.0
) = material(
    surface: material_surface(
        scattering: df::custom_curve_layer(
            material: df::material_bsdf(
                base: df::diffuse_reflection_bsdf(
                    tint: base_color * (1.0 - metallic)
                ),
                specular: df::specular_bsdf(
                    tint: lerp(
                        color(0.04, 0.04, 0.04),
                        base_color,
                        metallic
                    ),
                    roughness: roughness
                ),
                extras: df::clearcoat_component(
                    strength: clearcoat,
                    roughness: 1.0 - clearcoat_gloss
                )
            )
        )
    ),
    geometry: material_geometry(
        normal: tex::lookup_float3(
            tex::texture_2d("normal.png"),
            state::texture_coordinate(0)
        )
    )
);
'''

        filepath = job_dir / f"{material_name}.mdl"
        filepath.write_text(mdl_content)
        return str(filepath)

    def export_gltf(
        self,
        material_params,
        job_id: str,
        material_name: str = "estimated_material",
        is_multi_material: bool = False
    ) -> str:
        job_dir = self.output_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        textures = self.export_textures(material_params, job_id, is_multi_material=is_multi_material)

        if is_multi_material and isinstance(material_params, MultiMaterialParams):
            gltf_materials = []
            for mat_id in range(material_params.num_materials):
                mat_name = material_params.material_library.material_names[mat_id]
                gltf_materials.append({
                    "name": mat_name,
                    "pbrMetallicRoughness": {
                        "baseColorTexture": {"index": mat_id * 4},
                        "metallicRoughnessTexture": {"index": mat_id * 4 + 1}
                    },
                    "normalTexture": {"index": mat_id * 4 + 2}
                })

            gltf_data = {
                "asset": {"version": "2.0", "generator": "DiffMat-Estimator"},
                "materials": gltf_materials
            }
        else:
            gltf_data = {
                "asset": {
                    "version": "2.0",
                    "generator": "DiffMat-Estimator"
                },
                "images": [
                    {"uri": "base_color.png", "name": "base_color"},
                    {"uri": "normal.png", "name": "normal"},
                    {"uri": "roughness.png", "name": "roughness"},
                    {"uri": "metallic.png", "name": "metallic"}
                ],
                "samplers": [
                    {"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}
                ],
                "textures": [
                    {"source": 0, "sampler": 0, "name": "baseColorTexture"},
                    {"source": 1, "sampler": 0, "name": "normalTexture"},
                    {"source": 2, "sampler": 0, "name": "roughnessTexture"},
                    {"source": 3, "sampler": 0, "name": "metallicTexture"}
                ],
                "materials": [
                    {
                        "name": material_name,
                        "pbrMetallicRoughness": {
                            "baseColorTexture": {"index": 0},
                            "metallicRoughnessTexture": {"index": 2}
                        },
                        "normalTexture": {"index": 1},
                        "extensions": {
                            "KHR_materials_clearcoat": {
                                "clearcoatFactor": 1.0,
                                "clearcoatRoughnessFactor": 0.1
                            },
                            "KHR_materials_sheen": {
                                "sheenColorFactor": [1.0, 1.0, 1.0],
                                "sheenRoughnessFactor": 0.5
                            }
                        }
                    }
                ]
            }

        filepath = job_dir / f"{material_name}.gltf"
        filepath.write_text(json.dumps(gltf_data, indent=2))
        return str(filepath)

    def export_json(
        self,
        material_params,
        job_id: str,
        material_name: str = "estimated_material",
        light_positions: Optional[torch.Tensor] = None,
        light_intensities: Optional[torch.Tensor] = None,
        is_multi_material: bool = False
    ) -> str:
        job_dir = self.output_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        textures = self.export_textures(material_params, job_id, is_multi_material=is_multi_material)

        if is_multi_material and isinstance(material_params, MultiMaterialParams):
            data = material_params.to_dict()
            data.update({
                "material_name": material_name,
                "job_id": job_id,
                "is_multi_material": True,
                "lights": {
                    "positions": light_positions.detach().cpu().numpy().tolist() if light_positions is not None else None,
                    "intensities": light_intensities.detach().cpu().numpy().tolist() if light_intensities is not None else None
                }
            })
        else:
            params_dict = {}
            for name, tensor in material_params.to_dict().items():
                if tensor is not None:
                    mean_val = tensor.mean().item()
                    params_dict[name] = {
                        "mean": mean_val,
                        "min": tensor.min().item(),
                        "max": tensor.max().item(),
                        "texture": f"{name}.png"
                    }

            data = {
                "material_name": material_name,
                "job_id": job_id,
                "is_multi_material": False,
                "parameters": params_dict,
                "lights": {
                    "positions": light_positions.detach().cpu().numpy().tolist() if light_positions is not None else None,
                    "intensities": light_intensities.detach().cpu().numpy().tolist() if light_intensities is not None else None
                }
            }

        filepath = job_dir / f"{material_name}.json"
        filepath.write_text(json.dumps(data, indent=2, default=str))
        return str(filepath)

    def export(
        self,
        material_params,
        job_id: str,
        format: ExportFormat = ExportFormat.MATERIALX,
        material_name: str = "estimated_material",
        light_positions: Optional[torch.Tensor] = None,
        light_intensities: Optional[torch.Tensor] = None,
        resolution: Optional[Tuple[int, int]] = None
    ) -> Dict[str, str]:
        is_multi_material = isinstance(material_params, MultiMaterialParams)

        textures = self.export_textures(material_params, job_id, resolution, is_multi_material)
        result = {"textures": textures}

        if format == ExportFormat.MATERIALX:
            result["materialx"] = self.export_materialx(
                material_params, job_id, material_name, is_multi_material
            )
        elif format == ExportFormat.MDL:
            result["mdl"] = self.export_mdl(
                material_params, job_id, material_name, is_multi_material
            )
        elif format == ExportFormat.GLTF:
            result["gltf"] = self.export_gltf(
                material_params, job_id, material_name, is_multi_material
            )
        elif format == ExportFormat.JSON:
            result["json"] = self.export_json(
                material_params, job_id, material_name,
                light_positions, light_intensities, is_multi_material
            )
        elif format == ExportFormat.SUBSTANCE_PAINTER:
            result["substance_painter"] = self.export_substance_painter(
                material_params, job_id, resolution, is_multi_material
            )
        elif format == ExportFormat.UNREAL:
            result["unreal"] = self.export_unreal(
                material_params, job_id, resolution
            )
        elif format == ExportFormat.UNITY:
            result["unity"] = self.export_unity(
                material_params, job_id, resolution
            )
        elif format == ExportFormat.TEXTURES:
            pass

        return result
