import logging
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI

from api import router
from config import settings
from db import init_db, close_db
from zmq_subscriber_batch import BatchZmqSubscriber as ZmqSubscriber

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stdout,
)

logger = logging.getLogger(__name__)

_subscriber: ZmqSubscriber | None = None


def get_subscriber() -> ZmqSubscriber | None:
    return _subscriber


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _subscriber

    logger.info("Initializing database...")
    await init_db()

    logger.info("Starting Batch ZMQ subscriber...")
    _subscriber = ZmqSubscriber()
    await _subscriber.start()

    yield

    logger.info("Shutting down...")
    if _subscriber:
        await _subscriber.stop()
        _subscriber = None

    await close_db()
    logger.info("Shutdown complete.")


app = FastAPI(
    title="Industrial PLC Analytics Service",
    description="Real-time anomaly detection for PLC data streams using 3-Sigma algorithm",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host=settings.api_host,
        port=settings.api_port,
        log_level="info",
    )
