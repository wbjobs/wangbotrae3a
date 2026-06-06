import time
import logging
from typing import List, Optional, Dict, Any

from storage.hot_storage import HotStorage
from storage.cold_storage import ColdStorage
from config import HOT_DATA_TTL_DAYS, ARCHIVE_BATCH_SIZE

logger = logging.getLogger(__name__)


class MetricsService:
    def __init__(self, hot_storage: HotStorage, cold_storage: ColdStorage):
        self._hot = hot_storage
        self._cold = cold_storage

    def write(self, metric_name: str, timestamp: int, value: float, tags: Optional[Dict[str, Any]] = None) -> None:
        self._hot.write(metric_name, timestamp, value, tags)
        logger.info("Metric written: %s @ %d = %f", metric_name, timestamp, value)

    def query(
        self,
        metric_name: str,
        start_time: Optional[int] = None,
        end_time: Optional[int] = None,
        tags: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        cutoff_timestamp = int(time.time()) - HOT_DATA_TTL_DAYS * 86400

        hot_query_start = cutoff_timestamp + 1
        if start_time is not None and start_time > cutoff_timestamp:
            hot_query_start = start_time
        hot_query_end = end_time

        cold_query_end = cutoff_timestamp
        if end_time is not None and end_time < cutoff_timestamp:
            cold_query_end = end_time
        cold_query_start = start_time

        hot_results: List[Dict[str, Any]] = []
        if hot_query_end is None or hot_query_end > cutoff_timestamp:
            hot_results = self._hot.query(metric_name, hot_query_start, hot_query_end)

        cold_results: List[Dict[str, Any]] = []
        if cold_query_start is None or cold_query_start <= cutoff_timestamp:
            cold_results = self._cold.query(metric_name, cold_query_start, cold_query_end)

        merged = hot_results + cold_results
        merged.sort(key=lambda x: x["timestamp"])

        if tags:
            merged = [
                p for p in merged
                if isinstance(p.get("tags"), dict) and all(p["tags"].get(k) == v for k, v in tags.items())
            ]

        logger.info(
            "Query '%s' [%s~%s]: hot=%d (range %s~%s), cold=%d (range %s~%s), merged=%d, cutoff=%d",
            metric_name, start_time, end_time,
            len(hot_results), hot_query_start, hot_query_end,
            len(cold_results), cold_query_start, cold_query_end,
            len(merged), cutoff_timestamp,
        )
        return merged

    def archive_cold_data(self) -> Dict[str, int]:
        cutoff_timestamp = int(time.time()) - HOT_DATA_TTL_DAYS * 86400
        logger.info("Starting archive job, cutoff timestamp: %d", cutoff_timestamp)

        metric_names = self._hot.get_all_metric_names()
        report: Dict[str, int] = {}

        for metric_name in metric_names:
            old_points = self._hot.get_points_older_than(metric_name, cutoff_timestamp, ARCHIVE_BATCH_SIZE)
            if not old_points:
                report[metric_name] = 0
                continue

            archived = self._cold.archive(old_points)
            self._hot.remove_points_older_than(metric_name, cutoff_timestamp)
            report[metric_name] = archived
            logger.info("Archived %d points for '%s'", archived, metric_name)

        total = sum(report.values())
        logger.info("Archive job completed: %d points archived across %d metrics", total, len(report))
        return report
