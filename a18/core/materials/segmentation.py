from typing import Optional, Tuple
import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision import models
import numpy as np

from ..renderer import safe_normalize
from .multi_material import MAX_MATERIALS, MaterialIDMap


class ResidualBlock(nn.Module):
    def __init__(self, in_channels: int, out_channels: int):
        super().__init__()
        self.conv1 = nn.Conv2d(in_channels, out_channels, 3, padding=1)
        self.bn1 = nn.BatchNorm2d(out_channels)
        self.conv2 = nn.Conv2d(out_channels, out_channels, 3, padding=1)
        self.bn2 = nn.BatchNorm2d(out_channels)

        if in_channels != out_channels:
            self.shortcut = nn.Conv2d(in_channels, out_channels, 1)
        else:
            self.shortcut = nn.Identity()

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        residual = self.shortcut(x)
        x = F.relu(self.bn1(self.conv1(x)))
        x = self.bn2(self.conv2(x))
        return F.relu(x + residual)


class DecoderBlock(nn.Module):
    def __init__(self, in_channels: int, skip_channels: int, out_channels: int):
        super().__init__()
        self.upsample = nn.Upsample(scale_factor=2, mode='bilinear', align_corners=False)
        self.conv1 = nn.Conv2d(in_channels + skip_channels, out_channels, 3, padding=1)
        self.bn1 = nn.BatchNorm2d(out_channels)
        self.conv2 = nn.Conv2d(out_channels, out_channels, 3, padding=1)
        self.bn2 = nn.BatchNorm2d(out_channels)

    def forward(self, x: torch.Tensor, skip: torch.Tensor) -> torch.Tensor:
        x = self.upsample(x)
        x = torch.cat([x, skip], dim=1)
        x = F.relu(self.bn1(self.conv1(x)))
        x = F.relu(self.bn2(self.conv2(x)))
        return x


class MaterialSegmentationNet(nn.Module):
    """
    材质分割网络，输入多视角图像，输出像素级材质ID概率图
    同时输出初始的材质参数估计
    """

    def __init__(
        self,
        num_views: int = 8,
        num_materials: int = MAX_MATERIALS,
        output_resolution: Tuple[int, int] = (256, 256),
        pretrained: bool = True
    ):
        super().__init__()
        self.num_views = num_views
        self.num_materials = min(num_materials, MAX_MATERIALS)
        self.output_resolution = output_resolution

        backbone = models.resnet50(pretrained=pretrained)
        self.layer0 = nn.Sequential(backbone.conv1, backbone.bn1, backbone.relu, backbone.maxpool)
        self.layer1 = backbone.layer1
        self.layer2 = backbone.layer2
        self.layer3 = backbone.layer3
        self.layer4 = backbone.layer4

        num_channels = 3
        self.view_fusion = nn.Conv2d(num_views * 3, num_channels, 1)

        self.bottleneck = ResidualBlock(2048, 1024)

        self.decoder4 = DecoderBlock(1024, 1024, 512)
        self.decoder3 = DecoderBlock(512, 512, 256)
        self.decoder2 = DecoderBlock(256, 256, 128)
        self.decoder1 = DecoderBlock(128, 64, 64)

        self.segmentation_head = nn.Sequential(
            nn.Conv2d(64, 32, 3, padding=1),
            nn.ReLU(inplace=True),
            nn.Conv2d(32, self.num_materials, 1)
        )

        self.material_param_head = nn.Sequential(
            nn.AdaptiveAvgPool2d(1),
            nn.Flatten(),
            nn.Linear(1024, 512),
            nn.ReLU(inplace=True),
            nn.Dropout(0.3),
            nn.Linear(512, 256),
            nn.ReLU(inplace=True),
            nn.Dropout(0.3),
        )

        self.base_color_head = nn.Linear(256, self.num_materials * 3)
        self.roughness_head = nn.Linear(256, self.num_materials * 1)
        self.metallic_head = nn.Linear(256, self.num_materials * 1)
        self.normal_head = nn.Linear(256, self.num_materials * 3)

        self.attention = nn.Sequential(
            nn.Conv2d(2048, 256, 1),
            nn.ReLU(inplace=True),
            nn.Conv2d(256, num_views, 1),
            nn.Softmax(dim=1)
        )

    def _extract_features(self, x: torch.Tensor) -> Tuple[torch.Tensor, ...]:
        x0 = self.layer0(x)
        x1 = self.layer1(x0)
        x2 = self.layer2(x1)
        x3 = self.layer3(x2)
        x4 = self.layer4(x3)
        return x0, x1, x2, x3, x4

    def _attention_fusion(self, features: torch.Tensor) -> torch.Tensor:
        b, v, c, h, w = features.shape
        features_flat = features.reshape(b, v * c, h, w)
        attention = self.attention(features.reshape(b * v, c, h, w))
        attention = attention.reshape(b, v, -1, h, w).mean(dim=2)
        attention = attention.unsqueeze(2)
        fused = (features * attention).sum(dim=1)
        return fused

    def forward(
        self,
        images: torch.Tensor,
        camera_poses: Optional[torch.Tensor] = None
    ) -> Tuple[torch.Tensor, dict]:
        """
        Args:
            images: [batch_size, num_views, H, W, 3] 输入图像
            camera_poses: [batch_size, num_views, 4, 4] 相机位姿

        Returns:
            segmentation_logits: [batch_size, num_materials, H, W] 材质分割logits
            material_params: dict 初始材质参数估计
        """
        b, v, h, w, c = images.shape

        images_flat = images.reshape(b, v * c, h, w)
        images_fused = self.view_fusion(images_flat)

        x0, x1, x2, x3, x4 = self._extract_features(images_fused)

        features_per_view = []
        for i in range(v):
            view_img = images[:, i].permute(0, 3, 1, 2)
            _, _, _, _, f4 = self._extract_features(view_img)
            features_per_view.append(f4)
        features_stacked = torch.stack(features_per_view, dim=1)
        fused_features = self._attention_fusion(features_stacked)

        x = self.bottleneck(fused_features)

        x = self.decoder4(x, x3)
        x = self.decoder3(x, x2)
        x = self.decoder2(x, x1)
        x = self.decoder1(x, x0)

        if x.shape[2:] != self.output_resolution:
            x = F.interpolate(x, size=self.output_resolution, mode='bilinear', align_corners=False)

        segmentation_logits = self.segmentation_head(x)

        features_flat = self.material_param_head(fused_features)

        base_colors = torch.sigmoid(self.base_color_head(features_flat)).reshape(b, self.num_materials, 3)
        roughnesses = torch.sigmoid(self.roughness_head(features_flat)).reshape(b, self.num_materials, 1) * 0.9 + 0.05
        metallics = torch.sigmoid(self.metallic_head(features_flat)).reshape(b, self.num_materials, 1)
        normals = torch.tanh(self.normal_head(features_flat)).reshape(b, self.num_materials, 3)
        normals = safe_normalize(normals, dim=-1)

        material_params = {
            'base_colors': base_colors,
            'roughnesses': roughnesses,
            'metallics': metallics,
            'normals': normals
        }

        return segmentation_logits, material_params

    def predict_material_id_map(
        self,
        images: torch.Tensor,
        camera_poses: Optional[torch.Tensor] = None
    ) -> MaterialIDMap:
        """预测材质ID映射"""
        self.eval()
        with torch.no_grad():
            segmentation_logits, _ = self.forward(images, camera_poses)
            segmentation_logits = segmentation_logits.squeeze(0)

            h, w = segmentation_logits.shape[1:]
            id_map = MaterialIDMap(h, w, self.num_materials, device=images.device)

            logits_permuted = segmentation_logits.permute(1, 2, 0)
            if logits_permuted.shape[-1] < MAX_MATERIALS:
                padding = torch.zeros(h, w, MAX_MATERIALS - logits_permuted.shape[-1],
                                      device=images.device)
                logits_permuted = torch.cat([logits_permuted, padding], dim=-1)

            id_map.update_from_logits(logits_permuted)

        return id_map
