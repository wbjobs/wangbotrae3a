import os
from pathlib import Path
import torch


class Settings:
    BASE_DIR = Path(__file__).resolve().parent.parent

    DATA_DIR = BASE_DIR / "data"
    INPUT_DIR = DATA_DIR / "inputs"
    OUTPUT_DIR = DATA_DIR / "outputs"

    CELERY_BROKER_URL = os.getenv(
        "CELERY_BROKER_URL",
        "redis://localhost:6379/0"
    )
    CELERY_RESULT_BACKEND = os.getenv(
        "CELERY_RESULT_BACKEND",
        "redis://localhost:6379/0"
    )

    MAX_UPLOAD_SIZE = 100 * 1024 * 1024
    MIN_NUM_VIEWS = 8
    MAX_NUM_VIEWS = 100

    DEFAULT_IMAGE_SIZE = (512, 512)
    DEFAULT_TEXTURE_RESOLUTION = (256, 256)

    DEFAULT_ITERATIONS = 500
    DEFAULT_LEARNING_RATE = 0.01
    DEFAULT_BRDF = "ggx"

    DEVICE = os.getenv("DEVICE", "cuda" if torch.cuda.is_available() else "cpu")


settings = Settings()
