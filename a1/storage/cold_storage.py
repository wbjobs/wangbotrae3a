import json
import os
import logging
from typing import List, Optional, Dict, Any

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from config import COLD_STORAGE_DIR, PARQUET_COMPRESSION

logger = logging.getLogger(__name__)


class ColdStorage:
    INDEX_VERSION = 1
    INDEX_FILENAME = "_index.json"

    def __init__(self):
        self._base_dir = COLD_STORAGE_DIR
        os.makedirs(self._base_dir, exist_ok=True)

    def _metric_dir(self, metric_name: str) -> str:
        return os.path.join(self._base_dir, metric_name)

    def _index_path(self, metric_name: str) -> str:
        return os.path.join(self._metric_dir(metric_name), self.INDEX_FILENAME)

    def _get_parquet_path(self, metric_name: str, date_str: str) -> str:
        metric_dir = self._metric_dir(metric_name)
        os.makedirs(metric_dir, exist_ok=True)
        return os.path.join(metric_dir, f"{date_str}.parquet")

    def _load_index(self, metric_name: str) -> Dict[str, Any]:
        index_path = self._index_path(metric_name)
        if not os.path.exists(index_path):
            return {"version": self.INDEX_VERSION, "files": {}}
        try:
            with open(index_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except (json.JSONDecodeError, OSError):
            logger.warning("Corrupted index for '%s', returning empty", metric_name)
            return {"version": self.INDEX_VERSION, "files": {}}

    def _save_index(self, metric_name: str, index: Dict[str, Any]) -> None:
        index_path = self._index_path(metric_name)
        temp_path = f"{index_path}.tmp"
        try:
            with open(temp_path, "w", encoding="utf-8") as f:
                json.dump(index, f, ensure_ascii=False)
            os.replace(temp_path, index_path)
        except OSError:
            logger.exception("Failed to save index for '%s'", metric_name)
            if os.path.exists(temp_path):
                os.remove(temp_path)

    def _update_file_entry(
        self,
        index: Dict[str, Any],
        filename: str,
        min_ts: int,
        max_ts: int,
        row_count: int,
    ) -> None:
        index["files"][filename] = {
            "min_ts": min_ts,
            "max_ts": max_ts,
            "row_count": row_count,
        }

    def _remove_file_entry(self, index: Dict[str, Any], filename: str) -> None:
        index["files"].pop(filename, None)

    def _get_matching_files(
        self,
        metric_name: str,
        start_time: Optional[int],
        end_time: Optional[int],
    ) -> List[str]:
        index = self._load_index(metric_name)
        matched = []
        for filename, meta in index["files"].items():
            file_min = meta["min_ts"]
            file_max = meta["max_ts"]
            if start_time is not None and file_max < start_time:
                continue
            if end_time is not None and file_min > end_time:
                continue
            matched.append(filename)
        return matched

    def archive(self, points: List[Dict[str, Any]]) -> int:
        if not points:
            return 0

        grouped: Dict[str, List[Dict[str, Any]]] = {}
        for p in points:
            metric_name = p["metric_name"]
            grouped.setdefault(metric_name, []).append(p)

        total_archived = 0
        for metric_name, metric_points in grouped.items():
            index = self._load_index(metric_name)

            df = pd.DataFrame(metric_points)
            df["timestamp"] = df["timestamp"].astype("int64")
            df["value"] = df["value"].astype("float64")
            df["tags"] = df["tags"].apply(lambda t: json.dumps(t) if isinstance(t, dict) else t)

            df["date"] = pd.to_datetime(df["timestamp"], unit="s", utc=True).dt.strftime("%Y-%m-%d")

            for date_str, day_group in df.groupby("date"):
                day_group = day_group.drop(columns=["date"])
                filename = f"{date_str}.parquet"
                parquet_path = self._get_parquet_path(metric_name, date_str)
                temp_path = f"{parquet_path}.tmp"

                if os.path.exists(parquet_path):
                    try:
                        existing_df = pd.read_parquet(parquet_path)
                        day_group = pd.concat([existing_df, day_group], ignore_index=True)
                        day_group = day_group.drop_duplicates(subset=["timestamp"], keep="last")
                    except Exception:
                        logger.exception("Failed to read existing parquet for merge: %s", parquet_path)

                day_group = day_group.sort_values("timestamp").reset_index(drop=True)

                table = pa.Table.from_pandas(day_group)
                pq.write_table(table, temp_path, compression=PARQUET_COMPRESSION)
                os.replace(temp_path, parquet_path)

                self._update_file_entry(
                    index,
                    filename,
                    int(day_group["timestamp"].min()),
                    int(day_group["timestamp"].max()),
                    len(day_group),
                )
                total_archived += len(day_group)

            self._save_index(metric_name, index)

        logger.info("Archived %d points to cold storage", total_archived)
        return total_archived

    def query(
        self,
        metric_name: str,
        start_time: Optional[int] = None,
        end_time: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        metric_dir = self._metric_dir(metric_name)
        if not os.path.isdir(metric_dir):
            return []

        matched_files = self._get_matching_files(metric_name, start_time, end_time)

        if not matched_files and os.path.isdir(metric_dir):
            matched_files = self._fallback_list_files(metric_dir)
            if matched_files:
                logger.info(
                    "Index miss for '%s', falling back to file scan (%d files)",
                    metric_name, len(matched_files),
                )

        all_results: List[Dict[str, Any]] = []
        for filename in matched_files:
            parquet_path = os.path.join(metric_dir, filename)
            if not os.path.exists(parquet_path):
                logger.warning("Indexed file missing on disk: %s", parquet_path)
                continue

            try:
                df = pd.read_parquet(parquet_path)
            except Exception:
                logger.exception("Failed to read parquet file: %s", parquet_path)
                continue

            if start_time is not None:
                df = df[df["timestamp"] >= start_time]
            if end_time is not None:
                df = df[df["timestamp"] <= end_time]

            for _, row in df.iterrows():
                tags = row.get("tags", {})
                if isinstance(tags, str):
                    try:
                        tags = json.loads(tags)
                    except (json.JSONDecodeError, TypeError):
                        tags = {}
                all_results.append({
                    "metric_name": metric_name,
                    "timestamp": int(row["timestamp"]),
                    "value": float(row["value"]),
                    "tags": tags,
                })

        all_results.sort(key=lambda x: x["timestamp"])
        return all_results

    def _fallback_list_files(self, metric_dir: str) -> List[str]:
        results = []
        for filename in os.listdir(metric_dir):
            if not filename.endswith(".parquet"):
                continue
            if filename.endswith(".tmp"):
                continue
            results.append(filename)
        return results

    def rebuild_index(self, metric_name: Optional[str] = None) -> Dict[str, int]:
        metrics = [metric_name] if metric_name else self.list_metrics()
        report: Dict[str, int] = {}

        for name in metrics:
            metric_dir = self._metric_dir(name)
            if not os.path.isdir(metric_dir):
                continue

            index = {"version": self.INDEX_VERSION, "files": {}}
            rebuilt_count = 0

            for filename in os.listdir(metric_dir):
                if not filename.endswith(".parquet"):
                    continue
                if filename.endswith(".tmp"):
                    continue

                parquet_path = os.path.join(metric_dir, filename)
                try:
                    df = pd.read_parquet(parquet_path, columns=["timestamp"])
                    ts_min = int(df["timestamp"].min())
                    ts_max = int(df["timestamp"].max())
                    num_rows = len(df)

                    self._update_file_entry(index, filename, ts_min, ts_max, num_rows)
                    rebuilt_count += 1
                except Exception:
                    logger.exception("Failed to index file %s/%s", name, filename)

            self._save_index(name, index)
            report[name] = rebuilt_count
            logger.info("Rebuilt index for '%s': %d files indexed", name, rebuilt_count)

        return report

    def list_metrics(self) -> List[str]:
        if not os.path.isdir(self._base_dir):
            return []
        return [
            name for name in os.listdir(self._base_dir)
            if os.path.isdir(os.path.join(self._base_dir, name))
        ]
