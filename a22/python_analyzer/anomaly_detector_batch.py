import logging
import numpy as np
from typing import List, Dict, Optional, Tuple, Deque
from collections import defaultdict, deque
from dataclasses import dataclass

from config import settings
from anomaly_detector_numba import (
    has_numba,
    _detect_anomalies,
    _detect_anomalies_multiple_keys,
    _classify_severity,
)

logger = logging.getLogger(__name__)

_SEVERITY_NAMES = ["info", "warning", "high", "critical"]


@dataclass
class AnomalyResult:
    is_anomaly: bool
    observed_value: float
    mean: float
    stddev: float
    sigma_level: float
    window_size: int
    severity: str
    key: str
    timestamp_ns: int
    key_id: int = 0


@dataclass
class BatchedData:
    values: np.ndarray
    timestamps: np.ndarray
    keys: List[str]
    key_ids: np.ndarray
    key_offsets: np.ndarray
    plc_ids: List[str]
    tag_names: List[str]


class NumbaThreeSigmaDetector:
    def __init__(
        self,
        window_size: int = None,
        sigma_threshold: float = None,
        min_samples: int = None,
        use_numba: bool = True,
    ):
        self.window_size = window_size or settings.anomaly_window_size
        self.sigma_threshold = sigma_threshold or settings.anomaly_sigma_threshold
        self.min_samples = min_samples or settings.anomaly_min_samples
        self.use_numba = use_numba and has_numba()

        self._buffers: Dict[str, Deque[float]] = defaultdict(
            lambda: deque(maxlen=self.window_size * 2)
        )
        self._timestamps: Dict[str, Deque[int]] = defaultdict(
            lambda: deque(maxlen=self.window_size * 2)
        )
        self._window_stats: Dict[str, Dict] = {}

        if self.use_numba:
            logger.info("Numba ThreeSigmaDetector initialized (JIT accelerated)")
        else:
            logger.warning("Numba not available, using NumPy fallback")

    def add_point(self, key: str, value: float, timestamp_ns: int) -> Optional[AnomalyResult]:
        self._buffers[key].append(value)
        self._timestamps[key].append(timestamp_ns)

        if len(self._buffers[key]) < self.min_samples:
            return None

        values = np.array(self._buffers[key][-self.window_size:], dtype=np.float64)
        timestamps = np.array(self._timestamps[key][-self.window_size:], dtype=np.int64)

        n = len(values)
        result_buf = np.zeros(1, dtype=np.int64)
        val_buf = np.zeros(1, dtype=np.float64)
        mean_buf = np.zeros(1, dtype=np.float64)
        std_buf = np.zeros(1, dtype=np.float64)
        sigma_buf = np.zeros(1, dtype=np.float64)

        if self.use_numba:
            count = _detect_anomalies(
                values, timestamps,
                result_buf, val_buf, mean_buf, std_buf, sigma_buf,
                self.window_size, self.sigma_threshold, self.min_samples
            )
        else:
            count = self._detect_fallback(values, result_buf, val_buf, mean_buf, std_buf, sigma_buf)

        if count > 0:
            severity_code = _classify_severity(sigma_buf[0])
            return AnomalyResult(
                is_anomaly=True,
                observed_value=float(val_buf[0]),
                mean=float(mean_buf[0]),
                stddev=float(std_buf[0]),
                sigma_level=float(sigma_buf[0]),
                window_size=n,
                severity=_SEVERITY_NAMES[int(severity_code)],
                key=key,
                timestamp_ns=int(timestamps[-1]),
            )

        self._update_window_stats(key, values)
        return None

    def _detect_fallback(self, values, result_buf, val_buf, mean_buf, std_buf, sigma_buf) -> int:
        arr = values[-self.window_size:]
        if len(arr) < self.min_samples:
            return 0

        mean = float(np.mean(arr))
        stddev = float(np.std(arr, ddof=1))
        if stddev < 1e-12:
            return 0

        last_val = arr[-1]
        sigma = (last_val - mean) / stddev
        if abs(sigma) > self.sigma_threshold:
            result_buf[0] = len(arr) - 1
            val_buf[0] = last_val
            mean_buf[0] = mean
            std_buf[0] = stddev
            sigma_buf[0] = sigma
            return 1
        return 0

    def _update_window_stats(self, key: str, values: np.ndarray):
        if len(values) < self.min_samples:
            return
        self._window_stats[key] = {
            "count": len(values),
            "mean": float(np.mean(values)),
            "stddev": float(np.std(values, ddof=1)),
            "min": float(np.min(values)),
            "max": float(np.max(values)),
            "last_value": float(values[-1]),
        }

    def detect_batch(self, data: BatchedData) -> List[AnomalyResult]:
        if len(data.values) == 0:
            return []

        max_anomalies = max(1, int(len(data.values) * 0.1))

        idx_buf = np.zeros(max_anomalies, dtype=np.int64)
        keyid_buf = np.zeros(max_anomalies, dtype=np.int64)
        val_buf = np.zeros(max_anomalies, dtype=np.float64)
        mean_buf = np.zeros(max_anomalies, dtype=np.float64)
        std_buf = np.zeros(max_anomalies, dtype=np.float64)
        sigma_buf = np.zeros(max_anomalies, dtype=np.float64)

        if self.use_numba and len(data.key_offsets) > 1:
            count = _detect_anomalies_multiple_keys(
                data.values, data.timestamps,
                data.key_offsets,
                idx_buf, keyid_buf, val_buf, mean_buf, std_buf, sigma_buf,
                self.window_size, self.sigma_threshold, self.min_samples
            )
        elif self.use_numba:
            count = _detect_anomalies(
                data.values, data.timestamps,
                idx_buf, val_buf, mean_buf, std_buf, sigma_buf,
                self.window_size, self.sigma_threshold, self.min_samples
            )
            keyid_buf[:count] = 0
        else:
            count = self._detect_batch_fallback(
                data.values, data.key_offsets,
                idx_buf, keyid_buf, val_buf, mean_buf, std_buf, sigma_buf
            )

        results = []
        for i in range(count):
            global_idx = int(idx_buf[i])
            key_id = int(keyid_buf[i])
            key = data.keys[key_id]

            severity_code = _classify_severity(sigma_buf[i])

            results.append(AnomalyResult(
                is_anomaly=True,
                observed_value=float(val_buf[i]),
                mean=float(mean_buf[i]),
                stddev=float(std_buf[i]),
                sigma_level=float(sigma_buf[i]),
                window_size=min(self.window_size, len(self._buffers.get(key, []))),
                severity=_SEVERITY_NAMES[int(severity_code)],
                key=key,
                timestamp_ns=int(data.timestamps[global_idx]),
                key_id=key_id,
            ))

        return results

    def _detect_batch_fallback(
        self, values, key_offsets,
        idx_buf, keyid_buf, val_buf, mean_buf, std_buf, sigma_buf
    ) -> int:
        count = 0
        max_anomalies = len(idx_buf)
        num_keys = len(key_offsets) - 1

        for k in range(num_keys):
            start = key_offsets[k]
            end = key_offsets[k + 1]
            arr = values[start:end]

            if len(arr) < self.min_samples:
                continue

            for i in range(self.min_samples - 1, len(arr)):
                window_start = max(0, i - self.window_size + 1)
                window = arr[window_start:i + 1]

                mean = float(np.mean(window))
                stddev = float(np.std(window, ddof=1))

                if stddev < 1e-12:
                    continue

                sigma = (arr[i] - mean) / stddev
                if abs(sigma) > self.sigma_threshold:
                    if count >= max_anomalies:
                        return count
                    idx_buf[count] = start + i
                    keyid_buf[count] = k
                    val_buf[count] = arr[i]
                    mean_buf[count] = mean
                    std_buf[count] = stddev
                    sigma_buf[count] = sigma
                    count += 1

        return count

    def update_buffers_from_batch(self, data: BatchedData):
        for i, key in enumerate(data.keys):
            start = data.key_offsets[i]
            end = data.key_offsets[i + 1]
            key_values = data.values[start:end]
            key_timestamps = data.timestamps[start:end]

            buf = self._buffers[key]
            ts_buf = self._timestamps[key]

            buf.extend(key_values.tolist())
            ts_buf.extend(key_timestamps.tolist())

            arr = np.array(buf[-self.window_size:], dtype=np.float64)
            self._update_window_stats(key, arr)

    def get_window_summary(self, key: str) -> Optional[Dict]:
        return self._window_stats.get(key)

    def get_tracked_keys(self) -> List[str]:
        return list(self._buffers.keys())

    def reset(self, key: Optional[str] = None):
        if key:
            self._buffers.pop(key, None)
            self._timestamps.pop(key, None)
            self._window_stats.pop(key, None)
        else:
            self._buffers.clear()
            self._timestamps.clear()
            self._window_stats.clear()


class BatchBuilder:
    def __init__(
        self,
        max_batch_size: int = 10000,
        max_latency_ms: float = 100.0,
    ):
        self.max_batch_size = max_batch_size
        self.max_latency_ms = max_latency_ms
        self._keys: List[str] = []
        self._values: List[float] = []
        self._timestamps: List[int] = []
        self._plc_ids: List[str] = []
        self._tag_names: List[str] = []
        self._key_to_idx: Dict[str, int] = {}
        self._key_offsets: List[int] = [0]
        self._batch_start: Optional[float] = None

    def add(self, key: str, value: float, timestamp_ns: int, plc_id: str, tag_name: str):
        if self._batch_start is None:
            import time
            self._batch_start = time.monotonic() * 1000.0

        if key not in self._key_to_idx:
            self._key_to_idx[key] = len(self._keys)
            self._keys.append(key)
            self._plc_ids.append(plc_id)
            self._tag_names.append(tag_name)
            self._key_offsets.append(len(self._values))

        self._values.append(value)
        self._timestamps.append(timestamp_ns)
        self._key_offsets[-1] = len(self._values)

    def is_ready(self) -> bool:
        if len(self._values) >= self.max_batch_size:
            return True
        if self._batch_start is not None:
            import time
            elapsed = time.monotonic() * 1000.0 - self._batch_start
            if elapsed >= self.max_latency_ms and len(self._values) > 0:
                return True
        return False

    def size(self) -> int:
        return len(self._values)

    def key_count(self) -> int:
        return len(self._keys)

    def build(self) -> BatchedData:
        if len(self._values) == 0:
            return BatchedData(
                values=np.array([], dtype=np.float64),
                timestamps=np.array([], dtype=np.int64),
                keys=[],
                key_ids=np.array([], dtype=np.int64),
                key_offsets=np.array([0], dtype=np.int64),
                plc_ids=[],
                tag_names=[],
            )

        values_arr = np.array(self._values, dtype=np.float64)
        timestamps_arr = np.array(self._timestamps, dtype=np.int64)
        key_offsets_arr = np.array(self._key_offsets, dtype=np.int64)

        key_ids = np.zeros(len(self._values), dtype=np.int64)
        for k in range(len(self._keys)):
            start = self._key_offsets[k]
            end = self._key_offsets[k + 1]
            key_ids[start:end] = k

        return BatchedData(
            values=values_arr,
            timestamps=timestamps_arr,
            keys=list(self._keys),
            key_ids=key_ids,
            key_offsets=key_offsets_arr,
            plc_ids=list(self._plc_ids),
            tag_names=list(self._tag_names),
        )

    def clear(self):
        self._keys.clear()
        self._values.clear()
        self._timestamps.clear()
        self._plc_ids.clear()
        self._tag_names.clear()
        self._key_to_idx.clear()
        self._key_offsets = [0]
        self._batch_start = None
