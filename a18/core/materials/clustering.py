from typing import Optional, List, Dict, Tuple
import torch
import torch.nn as nn
import torch.nn.functional as F
import numpy as np
from dataclasses import dataclass

from .multi_material import MultiMaterialParams, MaterialLibrary, MAX_MATERIALS


@dataclass
class ClusteringConfig:
    """材质聚类配置"""
    use_clustering: bool = True
    max_num_materials: int = MAX_MATERIALS
    min_cluster_size: int = 100
    feature_weights: Dict[str, float] = None
    similarity_threshold: float = 0.85
    update_interval: int = 50

    def __post_init__(self):
        if self.feature_weights is None:
            self.feature_weights = {
                'base_color': 2.0,
                'roughness': 1.5,
                'metallic': 2.0,
                'normal': 0.5,
                'specular': 1.0,
                'sheen': 0.5,
                'clearcoat': 0.5
            }


class MaterialClusterer:
    """
    材质聚类器，根据参数相似度自动合并材质
    支持K-means聚类和层次聚类
    """

    def __init__(self, config: Optional[ClusteringConfig] = None):
        self.config = config or ClusteringConfig()

    def _extract_pixel_features(
        self,
        material_params: MultiMaterialParams,
        images: Optional[torch.Tensor] = None
    ) -> torch.Tensor:
        """提取像素级材质特征用于聚类"""
        h, w = material_params.h, material_params.w
        features = []

        def add_feature(tensor, weight):
            if tensor is not None:
                f = tensor.reshape(-1, tensor.shape[-1])
                features.append(f * weight)

        weights = self.config.feature_weights
        add_feature(material_params.base_color, weights.get('base_color', 1.0))
        add_feature(material_params.roughness, weights.get('roughness', 1.0))
        add_feature(material_params.metallic, weights.get('metallic', 1.0))
        add_feature(material_params.normal, weights.get('normal', 1.0))
        add_feature(material_params.specular, weights.get('specular', 1.0))
        add_feature(material_params.sheen, weights.get('sheen', 1.0))
        add_feature(material_params.clearcoat, weights.get('clearcoat', 1.0))

        if images is not None and images.shape[0] > 0:
            avg_image = images.mean(dim=0).reshape(-1, 3)
            features.append(avg_image * 0.3)

        feature_matrix = torch.cat(features, dim=-1)
        return feature_matrix

    def _compute_similarity_matrix(self, features: torch.Tensor) -> torch.Tensor:
        """计算特征之间的余弦相似度矩阵"""
        features_normalized = F.normalize(features, p=2, dim=-1)
        similarity = torch.mm(features_normalized, features_normalized.t())
        return similarity

    def cluster_kmeans(
        self,
        features: torch.Tensor,
        num_clusters: int,
        num_iterations: int = 100
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        """
        K-means聚类
        Returns:
            cluster_ids: 每个像素的聚类ID [N]
            centroids: 聚类中心 [num_clusters, D]
        """
        n = features.shape[0]
        indices = torch.randperm(n)[:num_clusters]
        centroids = features[indices].clone()

        for _ in range(num_iterations):
            dists = torch.cdist(features, centroids)
            cluster_ids = torch.argmin(dists, dim=-1)

            new_centroids = torch.zeros_like(centroids)
            for k in range(num_clusters):
                mask = cluster_ids == k
                if mask.any():
                    new_centroids[k] = features[mask].mean(dim=0)
                else:
                    new_centroids[k] = centroids[k]

            if torch.allclose(centroids, new_centroids, atol=1e-4):
                break
            centroids = new_centroids

        return cluster_ids, centroids

    def merge_similar_materials(
        self,
        material_params: MultiMaterialParams
    ) -> MultiMaterialParams:
        """
        合并参数相似的材质
        """
        h, w = material_params.h, material_params.w
        num_materials = material_params.num_materials

        if num_materials <= 1:
            return material_params

        lib = material_params.material_library
        material_features = []

        for i in range(num_materials):
            params = lib.get_material_params(i)
            feat = []
            for key, weight in self.config.feature_weights.items():
                if key in params and params[key] is not None:
                    p = params[key].flatten()
                    if p.dim() == 0:
                        p = p.unsqueeze(0)
                    feat.append(p * weight)
            material_features.append(torch.cat(feat))

        material_features = torch.stack(material_features)
        features_normalized = F.normalize(material_features, p=2, dim=-1)
        similarity = torch.mm(features_normalized, features_normalized.t())

        merged = torch.zeros(num_materials, dtype=torch.bool)
        merge_map = torch.arange(num_materials)

        for i in range(num_materials):
            if merged[i]:
                continue
            for j in range(i + 1, num_materials):
                if merged[j]:
                    continue
                if similarity[i, j] > self.config.similarity_threshold:
                    merge_map[j] = i
                    merged[j] = True

        if not merged.any():
            return material_params

        unique_materials = torch.unique(merge_map)
        new_num_materials = len(unique_materials)

        if new_num_materials == num_materials:
            return material_params

        old_to_new = {int(old): new for new, old in enumerate(unique_materials)}
        new_merge_map = torch.tensor([old_to_new[int(m)] for m in merge_map])

        new_params = MultiMaterialParams(h, w, new_num_materials, material_params.device)
        new_lib = new_params.material_library

        for new_id, old_id in enumerate(unique_materials):
            old_indices = (merge_map == old_id).nonzero().flatten()
            weights = torch.ones(len(old_indices), device=material_params.device) / len(old_indices)

            for param_name in ['base_colors', 'roughnesses', 'metallics', 'normals',
                               'speculars', 'specular_tints', 'anisotropics',
                               'sheens', 'sheen_tints', 'clearcoats', 'clearcoat_glosses']:
                old_param = getattr(lib, param_name)
                new_param = (weights.view(-1, 1) * old_param[old_indices]).sum(dim=0)
                getattr(new_lib, param_name).data[new_id] = new_param

            new_lib.material_names[new_id] = f"Material_{new_id}"

        old_ids = material_params.material_id_map.material_ids
        new_ids = new_merge_map[old_ids.flatten()].reshape(h, w)
        new_params.material_id_map.material_ids = new_ids

        old_conf = material_params.material_id_map.confidence
        new_conf = torch.zeros(h, w, new_num_materials, device=material_params.device)
        for new_id, old_id in enumerate(unique_materials):
            old_indices = (merge_map == old_id).nonzero().flatten()
            new_conf[..., new_id] = old_conf[..., old_indices].sum(dim=-1)

        new_params.material_id_map.confidence = new_conf
        return new_params

    def update_material_assignment(
        self,
        material_params: MultiMaterialParams,
        images: Optional[torch.Tensor] = None
    ) -> MultiMaterialParams:
        """
        根据当前像素参数重新分配材质ID
        """
        h, w = material_params.h, material_params.w
        features = self._extract_pixel_features(material_params, images)

        num_clusters = min(self.config.max_num_materials, len(torch.unique(
            material_params.material_id_map.material_ids
        )))

        if num_clusters <= 1:
            return material_params

        cluster_ids, _ = self.cluster_kmeans(features, num_clusters)
        cluster_ids = cluster_ids.reshape(h, w)

        new_params = material_params.clone()
        new_params.material_id_map.material_ids = cluster_ids

        one_hot = F.one_hot(cluster_ids, num_classes=num_clusters).float()
        one_hot = one_hot.permute(2, 0, 1).unsqueeze(-1)

        def average_per_cluster(param):
            expanded = param.unsqueeze(0)
            weighted = one_hot * expanded
            sum_weighted = weighted.sum(dim=(1, 2))
            count = one_hot.sum(dim=(1, 2)) + 1e-8
            return sum_weighted / count

        lib = new_params.material_library
        lib.base_colors.data = average_per_cluster(material_params.base_color)
        lib.roughnesses.data = average_per_cluster(material_params.roughness)
        lib.metallics.data = average_per_cluster(material_params.metallic)
        lib.normals.data = F.normalize(average_per_cluster(material_params.normal), dim=-1)
        lib.speculars.data = average_per_cluster(material_params.specular)
        lib.specular_tints.data = average_per_cluster(material_params.specular_tint)
        lib.anisotropics.data = average_per_cluster(material_params.anisotropic)
        lib.sheens.data = average_per_cluster(material_params.sheen)
        lib.sheen_tints.data = average_per_cluster(material_params.sheen_tint)
        lib.clearcoats.data = average_per_cluster(material_params.clearcoat)
        lib.clearcoat_glosses.data = average_per_cluster(material_params.clearcoat_gloss)

        new_params = self.merge_similar_materials(new_params)

        return new_params

    def get_segmentation_loss(
        self,
        material_params: MultiMaterialParams,
        segmentation_logits: Optional[torch.Tensor] = None
    ) -> torch.Tensor:
        """
        计算分割损失，鼓励材质边界平滑
        """
        h, w = material_params.h, material_params.w
        loss = 0.0

        confidence = material_params.material_id_map.confidence
        total_variation = torch.abs(confidence[:, 1:] - confidence[:, :-1]).mean() + \
                          torch.abs(confidence[1:, :] - confidence[:-1, :]).mean()
        loss += 0.1 * total_variation

        if segmentation_logits is not None:
            target_ids = material_params.material_id_map.material_ids
            loss += F.cross_entropy(
                segmentation_logits.permute(1, 2, 0).reshape(-1, segmentation_logits.shape[0]),
                target_ids.flatten()
            )

        material_ids = material_params.material_id_map.material_ids.float()
        grad_x = torch.abs(material_ids[:, 1:] - material_ids[:, :-1])
        grad_y = torch.abs(material_ids[1:, :] - material_ids[:-1, :])

        if hasattr(material_params, 'base_color'):
            color_grad_x = torch.abs(material_params.base_color[:, 1:] - material_params.base_color[:, :-1]).mean(dim=-1)
            color_grad_y = torch.abs(material_params.base_color[1:, :] - material_params.base_color[:-1, :]).mean(dim=-1)

            boundary_weight_x = torch.exp(-color_grad_x * 5.0)
            boundary_weight_y = torch.exp(-color_grad_y * 5.0)

            loss += 0.05 * (grad_x * boundary_weight_x).mean()
            loss += 0.05 * (grad_y * boundary_weight_y).mean()

        return loss
