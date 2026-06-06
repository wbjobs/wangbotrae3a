import logging
import sys

from fastapi import FastAPI
from contextlib import asynccontextmanager

from storage.hot_storage import HotStorage
from storage.cold_storage import ColdStorage
from service.metrics_service import MetricsService
from handler.metrics_handler import router, init_handler
from scheduler.archive_job import ArchiveScheduler

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)

hot_storage = HotStorage()
cold_storage = ColdStorage()
metrics_service = MetricsService(hot_storage, cold_storage)
archive_scheduler = ArchiveScheduler(metrics_service)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting up TSDB cold-hot storage system...")
    if hot_storage.health_check():
        logger.info("Redis connection: OK")
    else:
        logger.warning("Redis connection: FAILED - write operations will error")
    init_handler(metrics_service, cold_storage)
    archive_scheduler.start()
    yield
    archive_scheduler.shutdown()
    logger.info("Shutdown complete")


app = FastAPI(
    title="Distributed TSDB - Cold/Hot Tiered Storage",
    description="High-performance time-series data write & query with automatic hot-to-cold archival",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(router)


@app.get("/health")
async def health():
    redis_ok = hot_storage.health_check()
    return {
        "status": "ok" if redis_ok else "degraded",
        "redis": redis_ok,
    }
