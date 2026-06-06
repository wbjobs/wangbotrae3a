import time
import psutil
import numpy as np
import cv2
import torch
import torch.nn.functional as F
from PIL import Image
from typing import Tuple, Dict, Any, Optional, Literal
from config import Config
from model import ModelLoader


BlurType = Literal["gaussian", "motion", "downsampling", "sharp"]


class MemoryMonitor:
    @staticmethod
    def get_memory_usage() -> Dict[str, float]:
        process = psutil.Process()
        mem_info = process.memory_info()

        usage = {
            "rss_mb": mem_info.rss / 1024 / 1024,
            "vms_mb": mem_info.vms / 1024 / 1024,
        }

        if torch.cuda.is_available():
            gpu_mem = torch.cuda.memory_allocated() / 1024 / 1024
            gpu_mem_cached = torch.cuda.memory_reserved() / 1024 / 1024
            usage.update({
                "gpu_allocated_mb": gpu_mem,
                "gpu_cached_mb": gpu_mem_cached,
            })

        return usage

    @staticmethod
    def get_peak_memory() -> Dict[str, float]:
        peak = {}
        if torch.cuda.is_available():
            peak["gpu_peak_allocated_mb"] = torch.cuda.max_memory_allocated() / 1024 / 1024
            peak["gpu_peak_cached_mb"] = torch.cuda.max_memory_reserved() / 1024 / 1024
        return peak


class Timer:
    def __init__(self):
        self.start_time: Optional[float] = None
        self.end_time: Optional[float] = None

    def __enter__(self):
        self.start()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.stop()

    def start(self):
        self.start_time = time.time()
        if torch.cuda.is_available():
            torch.cuda.synchronize()

    def stop(self) -> float:
        if torch.cuda.is_available():
            torch.cuda.synchronize()
        self.end_time = time.time()
        return self.elapsed()

    def elapsed(self) -> float:
        if self.start_time is None:
            return 0.0
        end = self.end_time if self.end_time is not None else time.time()
        return end - self.start_time


class BlurDetector:
    @staticmethod
    def detect_blur_type(image: np.ndarray) -> Tuple[BlurType, Dict[str, float]]:
        if len(image.shape) == 3:
            gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
        else:
            gray = image

        gray = gray.astype(np.float32)

        laplacian = cv2.Laplacian(gray, cv2.CV_64F)
        laplacian_var = np.var(laplacian)

        fft = np.fft.fft2(gray)
        fft_shift = np.fft.fftshift(fft)
        magnitude = np.abs(fft_shift)

        h, w = gray.shape
        cy, cx = h // 2, w // 2
        radius = min(h, w) // 4
        y, x = np.ogrid[:h, :w]
        mask = (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2

        low_freq_energy = np.sum(magnitude[mask])
        total_energy = np.sum(magnitude)
        low_freq_ratio = low_freq_energy / total_energy if total_energy > 0 else 0

        sobel_x = cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3)
        sobel_y = cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=3)

        gx_var = np.var(sobel_x)
        gy_var = np.var(sobel_y)

        if gx_var + gy_var > 0:
            directionality = abs(gx_var - gy_var) / (gx_var + gy_var)
        else:
            directionality = 0

        metrics = {
            "laplacian_variance": laplacian_var,
            "low_frequency_ratio": low_freq_ratio,
            "edge_directionality": directionality,
        }

        if laplacian_var > Config.BLUR_DETECTION_THRESHOLD:
            blur_type: BlurType = "sharp"
        elif directionality > Config.MOTION_BLUR_THRESHOLD:
            blur_type = "motion"
        elif low_freq_ratio > 0.8:
            blur_type = "gaussian"
        else:
            blur_type = "downsampling"

        return blur_type, metrics


class ImageProcessor:
    @staticmethod
    def load_image(image_bytes: bytes) -> Tuple[np.ndarray, Tuple[int, int]]:
        image = Image.open(image_bytes)
        image = image.convert("RGB")
        original_size = (image.width, image.height)

        if max(original_size) > Config.MAX_IMAGE_SIZE:
            ratio = Config.MAX_IMAGE_SIZE / max(original_size)
            new_size = (int(original_size[0] * ratio), int(original_size[1] * ratio))
            image = image.resize(new_size, Image.LANCZOS)
            original_size = new_size

        return np.array(image), original_size

    @staticmethod
    def preprocess(image: np.ndarray, device: torch.device) -> torch.Tensor:
        img = image.astype(np.float32) / 255.0
        img = np.transpose(img, (2, 0, 1))
        img = torch.from_numpy(img).unsqueeze(0)
        return img.to(device)

    @staticmethod
    def postprocess(tensor: torch.Tensor) -> np.ndarray:
        tensor = tensor.squeeze().clamp(0, 1)
        img = tensor.cpu().numpy()
        img = np.transpose(img, (1, 2, 0))
        img = (img * 255.0).round().astype(np.uint8)
        return img

    @staticmethod
    def tensor_to_image(tensor: torch.Tensor) -> Image.Image:
        img = ImageProcessor.postprocess(tensor)
        return Image.fromarray(img)

    @staticmethod
    def image_to_bytes(image: Image.Image, format: str = "PNG") -> bytes:
        import io
        buffer = io.BytesIO()
        image.save(buffer, format=format)
        return buffer.getvalue()


class PatchInference:
    def __init__(self, patch_size: int = Config.PATCH_SIZE, overlap: int = Config.PATCH_OVERLAP):
        self.patch_size = patch_size
        self.overlap = overlap
        self.stride = patch_size - overlap

    def _extract_patches(self, img: torch.Tensor) -> Tuple[torch.Tensor, Dict[str, Any]]:
        b, c, h, w = img.shape
        meta = {"height": h, "width": w, "channels": c, "patches": []}

        patches = []
        for i in range(0, h, self.stride):
            for j in range(0, w, self.stride):
                end_i = min(i + self.patch_size, h)
                end_j = min(j + self.patch_size, w)
                start_i = max(0, end_i - self.patch_size)
                start_j = max(0, end_j - self.patch_size)

                patch = img[:, :, start_i:end_i, start_j:end_j]

                if patch.shape[2] < self.patch_size or patch.shape[3] < self.patch_size:
                    pad_h = self.patch_size - patch.shape[2]
                    pad_w = self.patch_size - patch.shape[3]
                    patch = F.pad(patch, (0, pad_w, 0, pad_h), mode='reflect')

                patches.append(patch)
                meta["patches"].append({
                    "start_i": start_i, "start_j": start_j,
                    "end_i": end_i, "end_j": end_j,
                    "pad_h": patch.shape[2] - (end_i - start_i),
                    "pad_w": patch.shape[3] - (end_j - start_j),
                })

        return torch.cat(patches, dim=0), meta

    def _merge_patches(self, patches: torch.Tensor, meta: Dict[str, Any], scale: int) -> torch.Tensor:
        h = meta["height"] * scale
        w = meta["width"] * scale
        c = meta["channels"]
        stride = self.stride * scale
        patch_size = self.patch_size * scale
        overlap = self.overlap * scale

        output = torch.zeros((1, c, h, w), device=patches.device, dtype=patches.dtype)
        weight = torch.zeros((1, 1, h, w), device=patches.device, dtype=patches.dtype)

        weight_mask = self._generate_weight_mask(patch_size, overlap, patches.device)

        for idx, patch_meta in enumerate(meta["patches"]):
            start_i = patch_meta["start_i"] * scale
            start_j = patch_meta["start_j"] * scale
            end_i = patch_meta["end_i"] * scale
            end_j = patch_meta["end_j"] * scale
            pad_h = patch_meta["pad_h"] * scale
            pad_w = patch_meta["pad_w"] * scale

            patch = patches[idx:idx + 1]

            if pad_h > 0 or pad_w > 0:
                patch = patch[:, :, :patch_size - pad_h, :patch_size - pad_w]

            ph, pw = patch.shape[2], patch.shape[3]
            w_mask = weight_mask[:ph, :pw]

            output[:, :, start_i:end_i, start_j:end_j] += patch * w_mask
            weight[:, :, start_i:end_i, start_j:end_j] += w_mask

        weight = torch.clamp(weight, min=1e-6)
        output = output / weight
        return output

    def _generate_weight_mask(self, size: int, overlap: int, device: torch.device) -> torch.Tensor:
        mask = np.ones((size, size), dtype=np.float32)

        fade = np.linspace(0, 1, overlap)
        fade = fade.reshape(-1, 1)

        mask[:overlap, :] *= fade
        mask[-overlap:, :] *= fade[::-1]
        mask[:, :overlap] *= fade.T
        mask[:, -overlap:] *= fade.T[::-1]

        mask = torch.from_numpy(mask).to(device)
        return mask.view(1, 1, size, size)

    def inference(self, model: torch.nn.Module, img: torch.Tensor, scale: int, batch_size: int = 4) -> torch.Tensor:
        patches, meta = self._extract_patches(img)
        num_patches = patches.shape[0]

        processed_patches = []
        with torch.no_grad():
            for i in range(0, num_patches, batch_size):
                batch = patches[i:min(i + batch_size, num_patches)]
                outputs = model(batch)
                processed_patches.append(outputs)

        processed = torch.cat(processed_patches, dim=0)
        output = self._merge_patches(processed, meta, scale)
        return output


class SuperResolutionPipeline:
    def __init__(self):
        self.patch_inference = PatchInference()
        self.model_loader = ModelLoader()

    def process(self, image: np.ndarray, scale: int) -> Tuple[np.ndarray, Dict[str, Any]]:
        timer = Timer()
        memory_before = MemoryMonitor.get_memory_usage()

        device = self.model_loader.get_device()
        model = self.model_loader.load_model(scale)

        blur_type, blur_metrics = BlurDetector.detect_blur_type(image)

        with timer:
            img_tensor = ImageProcessor.preprocess(image, device)
            output_tensor = self.patch_inference.inference(model, img_tensor, scale)
            output_image = ImageProcessor.postprocess(output_tensor)

        memory_after = MemoryMonitor.get_memory_usage()
        peak_memory = MemoryMonitor.get_peak_memory()

        metrics = {
            "processing_time_seconds": round(timer.elapsed(), 4),
            "blur_type": blur_type,
            "blur_metrics": {k: round(float(v), 4) for k, v in blur_metrics.items()},
            "input_size": {"width": image.shape[1], "height": image.shape[0]},
            "output_size": {"width": output_image.shape[1], "height": output_image.shape[0]},
            "scale_factor": scale,
            "memory_usage_mb": {
                "before": {k: round(float(v), 2) for k, v in memory_before.items()},
                "after": {k: round(float(v), 2) for k, v in memory_after.items()},
                "peak": {k: round(float(v), 2) for k, v in peak_memory.items()},
            },
            "device": str(device),
        }

        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()

        return output_image, metrics
