from pydantic import BaseModel
from typing import Optional, Dict, Any, List


class MetricWriteRequest(BaseModel):
    metric_name: str
    timestamp: int
    value: float
    tags: Optional[Dict[str, Any]] = None


class MetricQueryRequest(BaseModel):
    metric_name: str
    start_time: Optional[int] = None
    end_time: Optional[int] = None
    tags: Optional[Dict[str, Any]] = None


class MetricPoint(BaseModel):
    metric_name: str
    timestamp: int
    value: float
    tags: Optional[Dict[str, Any]] = None


class MetricQueryResponse(BaseModel):
    metric_name: str
    points: List[MetricPoint]
    total: int
