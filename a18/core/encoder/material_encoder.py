from typing import Optional, Tuple, Dict, List
import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision.models as models

from ..renderer import MaterialParams


class FeatureExtractor(nn.Module):
    def __init__(self, pretrained: bool = True):
        super().__init__()
        resnet = models.resnet50(pretrained=pretrained)
        self.conv1 = resnet.conv1
        self.bn1 = resnet.bn1
        self.relu = resnet.relu
        self.maxpool = resnet.maxpool
        self.layer1 = resnet.layer1
        self.layer2 = resnet.layer2
        self.layer3 = resnet.layer3
        self.layer4 = resnet.layer4

    def forward(self, x: torch.Tensor) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
        x = self.conv1(x)
        x = self.bn1(x)
        x = self.relu(x)
        x = self.maxpool(x)

        feat1 = self.layer1(x)
        feat2 = self.layer2(feat1)
        feat3 = self.layer3(feat2)
        feat4 = self.layer4(feat3)

        return feat1, feat2, feat3, feat4


class DecoderBlock(nn.Module):
    def __init__(self, in_channels: int, skip_channels: int, out_channels: int):
        super().__init__()
        self.conv1 = nn.Conv2d(in_channels + skip_channels, out_channels, kernel_size=3, padding=1)
        self.bn1 = nn.BatchNorm2d(out_channels)
        self.conv2 = nn.Conv2d(out_channels, out_channels, kernel_size=3, padding=1)
        self.bn2 = nn.BatchNorm2d(out_channels)

    def forward(self, x: torch.Tensor, skip: torch.Tensor) -> torch.Tensor:
        x = F.interpolate(x, size=skip.shape[2:], mode='bilinear', align_corners=False)
        x = torch.cat([x, skip], dim=1)
        x = F.relu(self.bn1(self.conv1(x)))
        x = F.relu(self.bn2(self.conv2(x)))
        return x


class AttentionFusion(nn.Module):
    def __init__(self, channels: int, num_views: int):
        super().__init__()
        self.attention = nn.Sequential(
            nn.Conv2d(channels * num_views, channels, kernel_size=3, padding=1),
            nn.BatchNorm2d(channels),
            nn.ReLU(),
            nn.Conv2d(channels, num_views, kernel_size=3, padding=1),
            nn.Softmax(dim=1)
        )

    def forward(self, features: List[torch.Tensor]) -> torch.Tensor:
        stacked = torch.cat(features, dim=1)
        attention_weights = self.attention(stacked)
        fused = sum(w.unsqueeze(1) * f for w, f in zip(
            attention_weights.unbind(dim=1), features
        ))
        return fused


class MaterialEncoder(nn.Module):
    def __init__(
        self,
        num_views: int = 8,
        output_resolution: Tuple[int, int] = (256, 256),
        pretrained: bool = True,
        predict_normal: bool = True
    ):
        super().__init__()
        self.num_views = num_views
        self.output_resolution = output_resolution
        self.predict_normal = predict_normal

        self.feature_extractor = FeatureExtractor(pretrained=pretrained)

        self.fusion1 = AttentionFusion(256, num_views)
        self.fusion2 = AttentionFusion(512, num_views)
        self.fusion3 = AttentionFusion(1024, num_views)
        self.fusion4 = AttentionFusion(2048, num_views)

        self.decoder4 = DecoderBlock(2048, 1024, 1024)
        self.decoder3 = DecoderBlock(1024, 512, 512)
        self.decoder2 = DecoderBlock(512, 256, 256)
        self.decoder1 = DecoderBlock(256, 64, 128)

        self.conv_final = nn.Conv2d(128, 64, kernel_size=3, padding=1)
        self.bn_final = nn.BatchNorm2d(64)

        self.base_color_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 3, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.roughness_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.metallic_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        if predict_normal:
            self.normal_head = nn.Sequential(
                nn.Conv2d(64, 32, kernel_size=3, padding=1),
                nn.BatchNorm2d(32),
                nn.ReLU(),
                nn.Conv2d(32, 3, kernel_size=3, padding=1),
                nn.Tanh()
            )

        self.specular_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.specular_tint_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.anisotropic_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.sheen_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.sheen_tint_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.clearcoat_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

        self.clearcoat_gloss_head = nn.Sequential(
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Conv2d(32, 1, kernel_size=3, padding=1),
            nn.Sigmoid()
        )

    def extract_features(self, images: torch.Tensor) -> Tuple[List[torch.Tensor], ...]:
        batch_size, num_views, c, h, w = images.shape

        features1, features2, features3, features4 = [], [], [], []

        for v in range(num_views):
            view_images = images[:, v]
            feat1, feat2, feat3, feat4 = self.feature_extractor(view_images)
            features1.append(feat1)
            features2.append(feat2)
            features3.append(feat3)
            features4.append(feat4)

        return features1, features2, features3, features4

    def forward(self, images: torch.Tensor, camera_poses: Optional[torch.Tensor] = None) -> MaterialParams:
        batch_size, num_views, c, h, w = images.shape

        if num_views < self.num_views:
            padding = torch.zeros(batch_size, self.num_views - num_views, c, h, w, device=images.device)
            images = torch.cat([images, padding], dim=1)
        elif num_views > self.num_views:
            images = images[:, :self.num_views]

        features1, features2, features3, features4 = self.extract_features(images)

        fused1 = self.fusion1(features1)
        fused2 = self.fusion2(features2)
        fused3 = self.fusion3(features3)
        fused4 = self.fusion4(features4)

        x = self.decoder4(fused4, fused3)
        x = self.decoder3(x, fused2)
        x = self.decoder2(x, fused1)

        skip0 = F.interpolate(
            images.reshape(batch_size * self.num_views, c, h, w),
            scale_factor=0.5,
            mode='bilinear',
            align_corners=False
        )
        skip0 = skip0.reshape(batch_size, self.num_views, c, h // 2, w // 2).mean(dim=1)
        skip0 = F.pad(skip0, (0, 0, 0, 0, 0, 64 - c))

        x = self.decoder1(x, skip0)
        x = F.interpolate(x, size=self.output_resolution, mode='bilinear', align_corners=False)
        x = F.relu(self.bn_final(self.conv_final(x)))

        base_color = self.base_color_head(x).permute(0, 2, 3, 1).squeeze(0)
        roughness = self.roughness_head(x).permute(0, 2, 3, 1).squeeze(0)
        metallic = self.metallic_head(x).permute(0, 2, 3, 1).squeeze(0)
        specular = self.specular_head(x).permute(0, 2, 3, 1).squeeze(0)
        specular_tint = self.specular_tint_head(x).permute(0, 2, 3, 1).squeeze(0)
        anisotropic = self.anisotropic_head(x).permute(0, 2, 3, 1).squeeze(0)
        sheen = self.sheen_head(x).permute(0, 2, 3, 1).squeeze(0)
        sheen_tint = self.sheen_tint_head(x).permute(0, 2, 3, 1).squeeze(0)
        clearcoat = self.clearcoat_head(x).permute(0, 2, 3, 1).squeeze(0)
        clearcoat_gloss = self.clearcoat_gloss_head(x).permute(0, 2, 3, 1).squeeze(0)

        normal = None
        if self.predict_normal:
            normal = self.normal_head(x).permute(0, 2, 3, 1).squeeze(0)

        return MaterialParams(
            base_color=base_color,
            roughness=roughness,
            metallic=metallic,
            normal=normal,
            specular=specular,
            specular_tint=specular_tint,
            anisotropic=anisotropic,
            sheen=sheen,
            sheen_tint=sheen_tint,
            clearcoat=clearcoat,
            clearcoat_gloss=clearcoat_gloss
        )

    def encode(
        self,
        images: torch.Tensor,
        camera_poses: Optional[torch.Tensor] = None
    ) -> MaterialParams:
        self.eval()
        with torch.no_grad():
            params = self.forward(images, camera_poses)
        return params
