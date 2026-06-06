import json
import time
import logging
from typing import List, Optional, Dict, Any

import redis

from config import REDIS_HOST, REDIS_PORT, REDIS_DB, REDIS_PASSWORD, HOT_DATA_TTL_DAYS

logger = logging.getLogger(__name__)


class HotStorage:
    def __init__(self):
        self._client = redis.Redis(
            host=REDIS_HOST,
            port=REDIS_PORT,
            db=REDIS_DB,
            password=REDIS_PASSWORD,
            decode_responses=True,
        )
        self._ttl_seconds = HOT_DATA_TTL_DAYS * 86400

    def _metric_key(self, metric_name: str) -> str:
        return f"metrics:{metric_name}"

    def _metric_index_key(self) -> str:
        return "metrics:index"

    def write(self, metric_name: str, timestamp: int, value: float, tags: Optional[Dict[str, Any]] = None) -> None:
        point = {
            "timestamp": timestamp,
            "value": value,
            "tags": tags or {},
        }
        key = self._metric_key(metric_name)
        pipe = self._client.pipeline()
        pipe.zadd(key, {json.dumps(point): timestamp})
        pipe.sadd(self._metric_index_key(), metric_name)
        pipe.execute()
        logger.debug("Written to Redis: %s @ %d", metric_name, timestamp)

    def query(
        self,
        metric_name: str,
        start_time: Optional[int] = None,
        end_time: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        key = self._metric_key(metric_name)
        min_score = f"-inf" if start_time is None else start_time
        max_score = f"+inf" if end_time is None else end_time
        raw_points = self._client.zrangebyscore(key, min_score, max_score)
        results = []
        for raw in raw_points:
            point = json.loads(raw)
            point["metric_name"] = metric_name
            results.append(point)
        return results

    def get_all_metric_names(self) -> List[str]:
        members = self._client.smembers(self._metric_index_key())
        return list(members)

    def get_points_older_than(self, metric_name: str, cutoff_timestamp: int, batch_size: int = 10000) -> List[Dict[str, Any]]:
        key = self._metric_key(metric_name)
        raw_points = self._client.zrangebyscore(key, "-inf", cutoff_timestamp, start=0, num=batch_size)
        results = []
        for raw in raw_points:
            point = json.loads(raw)
            point["metric_name"] = metric_name
            results.append(point)
        return results

    def remove_points_older_than(self, metric_name: str, cutoff_timestamp: int) -> int:
        key = self._metric_key(metric_name)
        removed = self._client.zremrangebyscore(key, "-inf", cutoff_timestamp)
        if removed and self._client.zcard(key) == 0:
            self._client.srem(self._metric_index_key(), metric_name)
        logger.info("Removed %d old points for metric '%s' from Redis", removed, metric_name)
        return removed

    def health_check(self) -> bool:
        try:
            self._client.ping()
            return True
        except redis.ConnectionError:
            return False
