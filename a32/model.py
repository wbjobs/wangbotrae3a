import torch
import torch.nn as nn
import torch.nn.functional as F
from typing import Optional, Dict
from config import Config


class ResidualDenseBlock(nn.Module):
    def __init__(self, nf: int = 64, gc: int = 32, bias: bool = True):
        super(ResidualDenseBlock, self).__init__()
        self.conv1 = nn.Conv2d(nf, gc, 3, 1, 1, bias=bias)
        self.conv2 = nn.Conv2d(nf + gc, gc, 3, 1, 1, bias=bias)
        self.conv3 = nn.Conv2d(nf + 2 * gc, gc, 3, 1, 1, bias=bias)
        self.conv4 = nn.Conv2d(nf + 3 * gc, gc, 3, 1, 1, bias=bias)
        self.conv5 = nn.Conv2d(nf + 4 * gc, nf, 3, 1, 1, bias=bias)
        self.lrelu = nn.LeakyReLU(negative_slope=0.2, inplace=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat((x, x1), 1)))
        x3 = self.lrelu(self.conv3(torch.cat((x, x1, x2), 1)))
        x4 = self.lrelu(self.conv4(torch.cat((x, x1, x2, x3), 1)))
        x5 = self.conv5(torch.cat((x, x1, x2, x3, x4), 1))
        return x5 * 0.2 + x


class RRDB(nn.Module):
    def __init__(self, nf: int = 64, gc: int = 32):
        super(RRDB, self).__init__()
        self.rdb1 = ResidualDenseBlock(nf, gc)
        self.rdb2 = ResidualDenseBlock(nf, gc)
        self.rdb3 = ResidualDenseBlock(nf, gc)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out = self.rdb1(x)
        out = self.rdb2(out)
        out = self.rdb3(out)
        return out * 0.2 + x


class RRDBNet(nn.Module):
    def __init__(self, in_nc: int = 3, out_nc: int = 3, nf: int = 64, nb: int = 23, gc: int = 32, scale: int = 4):
        super(RRDBNet, self).__init__()
        self.scale = scale

        self.conv_first = nn.Conv2d(in_nc, nf, 3, 1, 1, bias=True)
        self.RRDB_trunk = nn.Sequential(*[RRDB(nf, gc) for _ in range(nb)])
        self.trunk_conv = nn.Conv2d(nf, nf, 3, 1, 1, bias=True)

        self.upconv1 = nn.Conv2d(nf, nf, 3, 1, 1, bias=True)
        if scale == 4:
            self.upconv2 = nn.Conv2d(nf, nf, 3, 1, 1, bias=True)
        self.HRconv = nn.Conv2d(nf, nf, 3, 1, 1, bias=True)
        self.conv_last = nn.Conv2d(nf, out_nc, 3, 1, 1, bias=True)

        self.lrelu = nn.LeakyReLU(negative_slope=0.2, inplace=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        fea = self.conv_first(x)
        trunk = self.trunk_conv(self.RRDB_trunk(fea))
        fea = fea + trunk

        fea = self.lrelu(self.upconv1(F.interpolate(fea, scale_factor=2, mode='nearest')))
        if self.scale == 4:
            fea = self.lrelu(self.upconv2(F.interpolate(fea, scale_factor=2, mode='nearest')))
        out = self.conv_last(self.lrelu(self.HRconv(fea)))

        return out


class ModelLoader:
    _instance: Optional['ModelLoader'] = None
    _models: Dict[int, RRDBNet] = {}
    _device: torch.device = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._device = torch.device(Config.get_device())
        return cls._instance

    @classmethod
    def load_model(cls, scale: int) -> RRDBNet:
        if scale not in cls._models:
            model_path = Config.MODEL_PATH_2X if scale == 2 else Config.MODEL_PATH_4X
            model = RRDBNet(scale=scale, nb=23)

            try:
                state_dict = torch.load(model_path, map_location=cls._device)
                if 'params_ema' in state_dict:
                    state_dict = state_dict['params_ema']
                elif 'params' in state_dict:
                    state_dict = state_dict['params']

                new_state_dict = {}
                for k, v in state_dict.items():
                    if k.startswith('module.'):
                        k = k[7:]
                    new_state_dict[k] = v

                model.load_state_dict(new_state_dict, strict=True)
                print(f"成功加载 {scale}x RRDB 模型: {model_path}")
            except FileNotFoundError:
                print(f"警告: 未找到模型文件 {model_path}，使用初始化权重。请放置预训练模型以获得最佳效果。")
            except Exception as e:
                print(f"加载模型时出错 {e}，使用初始化权重。")

            model = model.to(cls._device)
            model.eval()
            for param in model.parameters():
                param.requires_grad = False

            cls._models[scale] = model

        return cls._models[scale]

    @classmethod
    def get_device(cls) -> torch.device:
        return cls._device

    @classmethod
    def unload_models(cls):
        cls._models.clear()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
