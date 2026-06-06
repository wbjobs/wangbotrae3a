import os
from typing import Literal
from pydantic import BaseModel


def get_device() -> str:
    try:
        import torch
        return os.getenv("DEVICE", "cuda" if torch.cuda.is_available() else "cpu")
    except (ImportError, OSError, Exception):
        return os.getenv("DEVICE", "cpu")


class Config:
    MODEL_PATH_2X = os.getenv("MODEL_PATH_2X", "models/RRDB_2X.pth")
    MODEL_PATH_4X = os.getenv("MODEL_PATH_4X", "models/RRDB_4X.pth")
    DEVICE = None

    @classmethod
    def get_device(cls) -> str:
        if cls.DEVICE is None:
            cls.DEVICE = get_device()
        return cls.DEVICE

    MAX_IMAGE_SIZE = 2048
    PATCH_SIZE = 512
    PATCH_OVERLAP = 32

    MAX_BATCH_SIZE = 10
    MAX_QUEUE_SIZE = 100

    ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "bmp", "tiff"}

    BLUR_DETECTION_THRESHOLD = 100.0
    MOTION_BLUR_THRESHOLD = 0.3


class SuperResolutionRequest(BaseModel):
    scale: Literal[2, 4] = 4


class BatchSuperResolutionRequest(BaseModel):
    scale: Literal[2, 4] = 4
