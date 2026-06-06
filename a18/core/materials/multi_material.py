from typing import Optional, List, Dict, Tuple
import torch
import torch.nn as nn
import torch.nn.functional as F
import numpy as np
from dataclasses import dataclass, field

MAX_MATERIALS = 5


@dataclass
class MaterialIDMap:
    """像素级材质ID映射"""
    material_ids: torch.Tensor
    confidence: torch.Tensor

    def __init__(self, h: int, w: int, num_materials: int = MAX_MATERIALS, device: torch.device = None):
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.material_ids = torch.zeros(h, w, dtype=torch.long, device=self.device)
        self.confidence = torch.ones(h, w, num_materials, device=self.device) / num_materials

    def to(self, device: torch.device):
        self.material_ids = self.material_ids.to(device)
        self.confidence = self.confidence.to(device)
        self.device = device
        return self

    def clone(self):
        new_map = MaterialIDMap(1, 1, device=self.device)
        new_map.material_ids = self.material_ids.clone()
        new_map.confidence = self.confidence.clone()
        return new_map

    def get_one_hot(self) -> torch.Tensor:
        """获取one-hot编码的材质ID图"""
        h, w = self.material_ids.shape
        one_hot = torch.zeros(h, w, MAX_MATERIALS, device=self.device)
        one_hot.scatter_(2, self.material_ids.unsqueeze(-1), 1.0)
        return one_hot

    def update_from_logits(self, logits: torch.Tensor):
        """从网络输出logits更新材质ID"""
        self.confidence = F.softmax(logits, dim=-1)
        self.material_ids = torch.argmax(self.confidence, dim=-1)


class MaterialLibrary:
    """材质库，存储多种材质的参数"""

    def __init__(self, num_materials: int = MAX_MATERIALS, device: torch.device = None):
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.num_materials = num_materials

        self.base_colors = nn.Parameter(torch.ones(num_materials, 3, device=self.device) * 0.5)
        self.roughnesses = nn.Parameter(torch.ones(num_materials, 1, device=self.device) * 0.5)
        self.metallics = nn.Parameter(torch.zeros(num_materials, 1, device=self.device))
        self.normals = nn.Parameter(torch.zeros(num_materials, 3, device=self.device))
        self.speculars = nn.Parameter(torch.ones(num_materials, 1, device=self.device) * 0.5)
        self.specular_tints = nn.Parameter(torch.zeros(num_materials, 1, device=self.device))
        self.anisotropics = nn.Parameter(torch.zeros(num_materials, 1, device=self.device))
        self.sheens = nn.Parameter(torch.zeros(num_materials, 1, device=self.device))
        self.sheen_tints = nn.Parameter(torch.zeros(num_materials, 1, device=self.device))
        self.clearcoats = nn.Parameter(torch.zeros(num_materials, 1, device=self.device))
        self.clearcoat_glosses = nn.Parameter(torch.ones(num_materials, 1, device=self.device))

        self.material_names = [f"Material_{i}" for i in range(num_materials)]
        self.material_masks = [torch.ones(1, 1, device=self.device) for _ in range(num_materials)]

    def parameters(self) -> List[nn.Parameter]:
        return [
            self.base_colors,
            self.roughnesses,
            self.metallics,
            self.normals,
            self.speculars,
            self.specular_tints,
            self.anisotropics,
            self.sheens,
            self.sheen_tints,
            self.clearcoats,
            self.clearcoat_glosses
        ]

    def to(self, device: torch.device):
        for param in self.parameters():
            param.data = param.data.to(device)
        self.device = device
        return self

    def clone(self):
        new_lib = MaterialLibrary(self.num_materials, self.device)
        for i, param in enumerate(self.parameters()):
            list(new_lib.parameters())[i].data = param.data.clone()
        new_lib.material_names = self.material_names.copy()
        return new_lib

    def get_material_params(self, material_id: int):
        """获取指定材质的参数"""
        return {
            'base_color': self.base_colors[material_id],
            'roughness': self.roughnesses[material_id],
            'metallic': self.metallics[material_id],
            'normal': self.normals[material_id],
            'specular': self.speculars[material_id],
            'specular_tint': self.specular_tints[material_id],
            'anisotropic': self.anisotropics[material_id],
            'sheen': self.sheens[material_id],
            'sheen_tint': self.sheen_tints[material_id],
            'clearcoat': self.clearcoats[material_id],
            'clearcoat_gloss': self.clearcoat_glosses[material_id]
        }

    def clamp_params(self):
        """约束参数在有效范围内"""
        with torch.no_grad():
            self.base_colors.clamp_(0.0, 1.0)
            self.roughnesses.clamp_(0.001, 1.0)
            self.metallics.clamp_(0.0, 1.0)
            self.normals.clamp_(-1.0, 1.0)
            self.speculars.clamp_(0.0, 1.0)
            self.specular_tints.clamp_(0.0, 1.0)
            self.anisotropics.clamp_(0.0, 1.0)
            self.sheens.clamp_(0.0, 1.0)
            self.sheen_tints.clamp_(0.0, 1.0)
            self.clearcoats.clamp_(0.0, 1.0)
            self.clearcoat_glosses.clamp_(0.0, 1.0)


class MultiMaterialParams:
    """多材质参数，包含材质库和像素级材质ID映射"""

    def __init__(
        self,
        h: int,
        w: int,
        num_materials: int = MAX_MATERIALS,
        device: torch.device = None
    ):
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.h = h
        self.w = w
        self.num_materials = min(num_materials, MAX_MATERIALS)

        self.material_library = MaterialLibrary(self.num_materials, self.device)
        self.material_id_map = MaterialIDMap(h, w, self.num_materials, self.device)

        self._user_constraints = torch.zeros(h, w, dtype=torch.bool, device=self.device)
        self._constraint_material_ids = torch.zeros(h, w, dtype=torch.long, device=self.device)

    @property
    def base_color(self) -> torch.Tensor:
        """根据材质ID混合得到像素级base color"""
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.base_colors)

    @property
    def roughness(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.roughnesses)

    @property
    def metallic(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.metallics)

    @property
    def normal(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.normals)

    @property
    def specular(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.speculars)

    @property
    def specular_tint(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.specular_tints)

    @property
    def anisotropic(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.anisotropics)

    @property
    def sheen(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.sheens)

    @property
    def sheen_tint(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.sheen_tints)

    @property
    def clearcoat(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.clearcoats)

    @property
    def clearcoat_gloss(self) -> torch.Tensor:
        one_hot = self.material_id_map.get_one_hot()
        return torch.einsum('hwm,mc->hwc', one_hot[..., :self.num_materials], self.material_library.clearcoat_glosses)

    def parameters(self) -> List[nn.Parameter]:
        return self.material_library.parameters()

    def to(self, device: torch.device):
        self.material_library.to(device)
        self.material_id_map.to(device)
        self._user_constraints = self._user_constraints.to(device)
        self._constraint_material_ids = self._constraint_material_ids.to(device)
        self.device = device
        return self

    def clone(self):
        new_params = MultiMaterialParams(self.h, self.w, self.num_materials, self.device)
        new_params.material_library = self.material_library.clone()
        new_params.material_id_map = self.material_id_map.clone()
        new_params._user_constraints = self._user_constraints.clone()
        new_params._constraint_material_ids = self._constraint_material_ids.clone()
        return new_params

    def add_user_constraint(self, mask: torch.Tensor, material_id: int):
        """添加用户笔刷约束"""
        self._user_constraints = torch.logical_or(self._user_constraints, mask.to(self.device))
        self._constraint_material_ids[mask.to(self.device)] = material_id
        self.material_id_map.material_ids[mask.to(self.device)] = material_id

    def get_user_constraint_loss(self) -> torch.Tensor:
        """计算用户约束损失"""
        if not self._user_constraints.any():
            return torch.tensor(0.0, device=self.device)

        predicted_ids = self.material_id_map.material_ids[self._user_constraints]
        target_ids = self._constraint_material_ids[self._user_constraints]
        return F.cross_entropy(
            self.material_id_map.confidence[self._user_constraints],
            target_ids
        )

    def to_dict(self) -> Dict:
        return {
            'num_materials': self.num_materials,
            'material_ids': self.material_id_map.material_ids.cpu().numpy(),
            'material_confidence': self.material_id_map.confidence.cpu().numpy(),
            'material_library': {
                'base_colors': self.material_library.base_colors.detach().cpu().numpy(),
                'roughnesses': self.material_library.roughnesses.detach().cpu().numpy(),
                'metallics': self.material_library.metallics.detach().cpu().numpy(),
                'normals': self.material_library.normals.detach().cpu().numpy(),
                'speculars': self.material_library.speculars.detach().cpu().numpy(),
                'specular_tints': self.material_library.specular_tints.detach().cpu().numpy(),
                'anisotropics': self.material_library.anisotropics.detach().cpu().numpy(),
                'sheens': self.material_library.sheens.detach().cpu().numpy(),
                'sheen_tints': self.material_library.sheen_tints.detach().cpu().numpy(),
                'clearcoats': self.material_library.clearcoats.detach().cpu().numpy(),
                'clearcoat_glosses': self.material_library.clearcoat_glosses.detach().cpu().numpy(),
                'material_names': self.material_library.material_names
            }
        }
