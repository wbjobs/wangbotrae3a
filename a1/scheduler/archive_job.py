import logging
from apscheduler.schedulers.asyncio import AsyncIOScheduler

from service.metrics_service import MetricsService
from config import ARCHIVE_INTERVAL_SECONDS

logger = logging.getLogger(__name__)


class ArchiveScheduler:
    def __init__(self, metrics_service: MetricsService):
        self._service = metrics_service
        self._scheduler = AsyncIOScheduler()

    def start(self):
        self._scheduler.add_job(
            self._run_archive,
            "interval",
            seconds=ARCHIVE_INTERVAL_SECONDS,
            id="archive_cold_data",
            replace_existing=True,
        )
        self._scheduler.start()
        logger.info("Archive scheduler started, interval=%ds", ARCHIVE_INTERVAL_SECONDS)

    def shutdown(self):
        self._scheduler.shutdown(wait=False)
        logger.info("Archive scheduler stopped")

    async def _run_archive(self):
        try:
            logger.info("Running scheduled archive job...")
            report = self._service.archive_cold_data()
            total = sum(report.values())
            logger.info("Archive job finished: %d points archived", total)
        except Exception:
            logger.exception("Archive job failed with error")
