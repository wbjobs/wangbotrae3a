import numpy as np
import pandas as pd
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from config import settings


@dataclass
class AnomalyResult:
    is_anomaly: bool
    observed_value: float
    mean: float
    stddev: float
    sigma_level: float
    window_size: int
    severity: str


class ThreeSigmaDetector:
    def __init__(
        self,
        window_size: int = None,
        sigma_threshold: float = None,
        min_samples: int = None,
    ):
        self.window_size = window_size or settings.anomaly_window_size
        self.sigma_threshold = sigma_threshold or settings.anomaly_sigma_threshold
        self.min_samples = min_samples or settings.anomaly_min_samples
        self._buffers: Dict[str, List[float]] = defaultdict(list)

    def _compute_stats(self, values: List[float]) -> Tuple[float, float]:
        arr = np.array(values[-self.window_size :], dtype=np.float64)
        if len(arr) < self.min_samples:
            return 0.0, 0.0
        mean = float(np.mean(arr))
        stddev = float(np.std(arr, ddof=1))
        return mean, stddev

    def _classify_severity(self, sigma_level: float) -> str:
        abs_sigma = abs(sigma_level)
        if abs_sigma >= 5.0:
            return "critical"
        elif abs_sigma >= 4.0:
            return "high"
        elif abs_sigma >= 3.0:
            return "warning"
        return "info"

    def check(self, key: str, value: float) -> Optional[AnomalyResult]:
        self._buffers[key].append(value)
        if len(self._buffers[key]) > self.window_size * 2:
            self._buffers[key] = self._buffers[key][-self.window_size :]

        if len(self._buffers[key]) < self.min_samples:
            return None

        mean, stddev = self._compute_stats(self._buffers[key])
        if stddev < 1e-12:
            return None

        sigma_level = (value - mean) / stddev
        is_anomaly = abs(sigma_level) > self.sigma_threshold

        return AnomalyResult(
            is_anomaly=is_anomaly,
            observed_value=value,
            mean=mean,
            stddev=stddev,
            sigma_level=sigma_level,
            window_size=min(len(self._buffers[key]), self.window_size),
            severity=self._classify_severity(sigma_level),
        )

    def get_window_summary(self, key: str) -> Optional[Dict]:
        if key not in self._buffers or len(self._buffers[key]) < self.min_samples:
            return None
        arr = np.array(self._buffers[key][-self.window_size :], dtype=np.float64)
        return {
            "key": key,
            "count": len(arr),
            "mean": float(np.mean(arr)),
            "stddev": float(np.std(arr, ddof=1)),
            "min": float(np.min(arr)),
            "max": float(np.max(arr)),
            "last_value": float(arr[-1]),
        }

    def reset(self, key: Optional[str] = None):
        if key:
            self._buffers.pop(key, None)
        else:
            self._buffers.clear()


class BatchWindowDetector:
    def __init__(
        self,
        window_size: int = None,
        sigma_threshold: float = None,
        min_samples: int = None,
    ):
        self.window_size = window_size or settings.anomaly_window_size
        self.sigma_threshold = sigma_threshold or settings.anomaly_sigma_threshold
        self.min_samples = min_samples or settings.anomaly_min_samples
        self._frames: Dict[str, pd.DataFrame] = {}

    def add_values(self, key: str, values: List[float], timestamps: List[int]):
        if not values:
            return

        new_df = pd.DataFrame(
            {"value": values, "timestamp_ns": timestamps}
        )

        if key in self._frames:
            self._frames[key] = pd.concat(
                [self._frames[key], new_df], ignore_index=True
            )
            max_len = self.window_size * 2
            if len(self._frames[key]) > max_len:
                self._frames[key] = self._frames[key].iloc[-self.window_size :]
        else:
            self._frames[key] = new_df

    def detect_batch(self, key: str) -> List[Dict]:
        if key not in self._frames:
            return []
        df = self._frames[key]
        if len(df) < self.min_samples:
            return []

        window = df.tail(self.window_size)
        mean = window["value"].mean()
        stddev = window["value"].std(ddof=1)

        if stddev < 1e-12:
            return []

        window = window.copy()
        window["sigma_level"] = (window["value"] - mean) / stddev
        anomalies = window[window["sigma_level"].abs() > self.sigma_threshold]

        results = []
        for _, row in anomalies.iterrows():
            results.append(
                {
                    "key": key,
                    "observed_value": float(row["value"]),
                    "mean": float(mean),
                    "stddev": float(stddev),
                    "sigma_level": float(row["sigma_level"]),
                    "timestamp_ns": int(row["timestamp_ns"]),
                    "window_size": len(window),
                    "severity": self._classify_severity(row["sigma_level"]),
                }
            )
        return results

    @staticmethod
    def _classify_severity(sigma_level: float) -> str:
        abs_sigma = abs(sigma_level)
        if abs_sigma >= 5.0:
            return "critical"
        elif abs_sigma >= 4.0:
            return "high"
        elif abs_sigma >= 3.0:
            return "warning"
        return "info"
