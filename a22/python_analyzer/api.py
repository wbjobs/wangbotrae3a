from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy import select, func, and_
from sqlalchemy.ext.asyncio import AsyncSession

from db import get_session
from models import AlertEvent as AlertEventModel, PlcDataSnapshot

router = APIRouter(prefix="/api/v1", tags=["analytics"])


@router.get("/alerts")
async def list_alerts(
    plc_id: Optional[str] = None,
    tag_name: Optional[str] = None,
    severity: Optional[str] = None,
    limit: int = Query(default=100, le=1000),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_session),
):
    stmt = select(AlertEventModel).order_by(AlertEventModel.created_at.desc())

    conditions = []
    if plc_id:
        conditions.append(AlertEventModel.plc_id == plc_id)
    if tag_name:
        conditions.append(AlertEventModel.tag_name == tag_name)
    if severity:
        conditions.append(AlertEventModel.severity == severity)

    if conditions:
        stmt = stmt.where(and_(*conditions))

    stmt = stmt.offset(offset).limit(limit)
    result = await session.execute(stmt)
    alerts = result.scalars().all()

    return [
        {
            "alert_id": a.alert_id,
            "plc_id": a.plc_id,
            "tag_name": a.tag_name,
            "data_type": a.data_type,
            "observed_value": a.observed_value,
            "mean": a.mean,
            "stddev": a.stddev,
            "sigma_level": a.sigma_level,
            "window_size": a.window_size,
            "event_timestamp_ns": a.event_timestamp_ns,
            "severity": a.severity,
            "created_at": a.created_at.isoformat() if a.created_at else None,
        }
        for a in alerts
    ]


@router.get("/alerts/stats")
async def alert_stats(
    plc_id: Optional[str] = None,
    session: AsyncSession = Depends(get_session),
):
    stmt = select(
        AlertEventModel.plc_id,
        AlertEventModel.severity,
        func.count(AlertEventModel.alert_id).label("count"),
    ).group_by(AlertEventModel.plc_id, AlertEventModel.severity)

    if plc_id:
        stmt = stmt.where(AlertEventModel.plc_id == plc_id)

    result = await session.execute(stmt)
    rows = result.all()

    stats = {}
    for row in rows:
        if row.plc_id not in stats:
            stats[row.plc_id] = {}
        stats[row.plc_id][row.severity] = row.count

    return stats


@router.get("/health")
async def health_check():
    return {"status": "ok", "timestamp": datetime.utcnow().isoformat()}


@router.get("/detector/status")
async def detector_status():
    from main import get_subscriber

    subscriber = get_subscriber()
    if not subscriber:
        return {"status": "not_initialized"}

    detector = subscriber.get_detector()
    keys = list(detector._buffers.keys())
    summaries = {}
    for key in keys:
        summary = detector.get_window_summary(key)
        if summary:
            summaries[key] = summary

    return {
        "status": "running",
        "tracked_keys": len(keys),
        "keys": keys,
        "window_details": summaries,
        "config": {
            "window_size": detector.window_size,
            "sigma_threshold": detector.sigma_threshold,
            "min_samples": detector.min_samples,
        },
    }


@router.get("/zmq/stats")
async def zmq_stats():
    from main import get_subscriber

    subscriber = get_subscriber()
    if not subscriber:
        return {"status": "not_initialized"}

    stats = subscriber.get_stats()
    return stats


@router.post("/zmq/purge")
async def zmq_purge_backlog(force: bool = True):
    from main import get_subscriber

    subscriber = get_subscriber()
    if not subscriber:
        return {"status": "not_initialized"}

    before = len(subscriber._backlog)
    await subscriber._purge_excess_backlog(force=force)
    after = len(subscriber._backlog)

    return {
        "status": "ok",
        "purged": before - after,
        "backlog_before": before,
        "backlog_after": after,
    }


@router.post("/zmq/reconnect")
async def zmq_reconnect():
    from main import get_subscriber

    subscriber = get_subscriber()
    if not subscriber:
        return {"status": "not_initialized"}

    await subscriber._try_reconnect()
    return {"status": "ok", "message": "Reconnect attempt completed"}


@router.get("/link/health")
async def link_health():
    from main import get_subscriber

    subscriber = get_subscriber()
    if subscriber:
        health = subscriber.get_link_health()
        return {"status": "ok", "link_health": health}

    return {"status": "ok", "link_health": {
        "nodes": {},
        "total_nodes": 0,
        "alive_nodes": 0,
        "dead_nodes": 0,
        "max_age_ms": 5000,
    }}


@router.get("/link/nodes/{node_id}")
async def link_node_health(node_id: str):
    from main import get_subscriber

    subscriber = get_subscriber()
    if not subscriber:
        return {"status": "not_initialized"}

    health = subscriber.get_link_health()
    node = health["nodes"].get(node_id)
    if not node:
        raise HTTPException(status_code=404, detail=f"Node {node_id} not found")

    return {"status": "ok", "node": node}


@router.get("/throughput")
async def throughput_stats():
    from main import get_subscriber

    subscriber = get_subscriber()
    stats = subscriber.get_stats() if subscriber else {}

    result = {
        "throughput_points_per_sec": 0.0,
        "batch_avg_size": stats.get("batch_avg_size", 0),
        "batch_avg_latency_ms": stats.get("batch_avg_latency_ms", 0),
        "points_processed": stats.get("points_processed", 0),
        "messages_received": stats.get("messages_received", 0),
        "batches_processed": stats.get("batches_processed", 0),
        "alerts_generated": stats.get("alerts_generated", 0),
        "numba_enabled": stats.get("numba_enabled", False),
    }

    uptime = stats.get("uptime_seconds", 0)
    if uptime > 0:
        result["throughput_points_per_sec"] = stats.get("points_processed", 0) / uptime
        result["throughput_messages_per_sec"] = stats.get("messages_received", 0) / uptime

    return {"status": "ok", "stats": result}
