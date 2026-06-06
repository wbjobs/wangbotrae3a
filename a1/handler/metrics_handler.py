import logging
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from models import MetricWriteRequest, MetricQueryRequest, MetricQueryResponse, MetricPoint
from service.metrics_service import MetricsService
from storage.cold_storage import ColdStorage

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/metrics")

_metrics_service: MetricsService = None
_cold_storage: ColdStorage = None


def init_handler(metrics_service: MetricsService, cold_storage: ColdStorage):
    global _metrics_service, _cold_storage
    _metrics_service = metrics_service
    _cold_storage = cold_storage


def _get_service() -> MetricsService:
    if _metrics_service is None:
        raise HTTPException(status_code=500, detail="Service not initialized")
    return _metrics_service


def _get_cold_storage() -> ColdStorage:
    if _cold_storage is None:
        raise HTTPException(status_code=500, detail="ColdStorage not initialized")
    return _cold_storage


@router.post("/write", response_model=dict)
async def write_metric(req: MetricWriteRequest):
    svc = _get_service()
    try:
        svc.write(
            metric_name=req.metric_name,
            timestamp=req.timestamp,
            value=req.value,
            tags=req.tags,
        )
        return {"status": "ok", "message": "Metric written successfully"}
    except Exception as e:
        logger.exception("Failed to write metric")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/query", response_model=MetricQueryResponse)
async def query_metrics(req: MetricQueryRequest):
    svc = _get_service()
    try:
        results = svc.query(
            metric_name=req.metric_name,
            start_time=req.start_time,
            end_time=req.end_time,
            tags=req.tags,
        )
        points = [MetricPoint(**r) for r in results]
        return MetricQueryResponse(
            metric_name=req.metric_name,
            points=points,
            total=len(points),
        )
    except Exception as e:
        logger.exception("Failed to query metrics")
        raise HTTPException(status_code=500, detail=str(e))


class RebuildIndexRequest(BaseModel):
    metric_name: Optional[str] = None


@router.post("/rebuild-index", response_model=dict)
async def rebuild_index(req: RebuildIndexRequest):
    cs = _get_cold_storage()
    try:
        report = cs.rebuild_index(req.metric_name)
        return {"status": "ok", "report": report}
    except Exception as e:
        logger.exception("Failed to rebuild index")
        raise HTTPException(status_code=500, detail=str(e))
