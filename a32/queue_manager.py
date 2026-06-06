import asyncio
import uuid
import time
from typing import Dict, List, Any, Optional, Tuple
from dataclasses import dataclass, field
from enum import Enum
from collections import deque
from config import Config


class JobStatus(str, Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


@dataclass
class Job:
    job_id: str
    images: List[bytes]
    scale: int
    status: JobStatus = JobStatus.PENDING
    result: Optional[List[Tuple[bytes, Dict[str, Any]]]] = None
    error: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    started_at: Optional[float] = None
    completed_at: Optional[float] = None
    priority: int = 0


class RequestQueueManager:
    _instance: Optional['RequestQueueManager'] = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance._initialized = False
        return cls._instance

    def __init__(self):
        if self._initialized:
            return
        self._initialized = True

        self._queue: deque = deque()
        self._jobs: Dict[str, Job] = {}
        self._processing_jobs: Dict[str, Job] = {}
        self._current_batch_size: int = 0

        self._max_batch_size = Config.MAX_BATCH_SIZE
        self._max_queue_size = Config.MAX_QUEUE_SIZE

        self._lock = asyncio.Lock()
        self._condition = asyncio.Condition()

    async def submit_job(self, images: List[bytes], scale: int) -> Tuple[str, JobStatus]:
        async with self._lock:
            if len(self._queue) >= self._max_queue_size:
                raise QueueFullError(f"请求队列已满，最大容量: {self._max_queue_size}")

            if len(images) > self._max_batch_size:
                raise BatchSizeError(f"批量请求超出最大限制，最多支持 {self._max_batch_size} 张图片")

            job_id = str(uuid.uuid4())
            job = Job(
                job_id=job_id,
                images=images,
                scale=scale,
            )

            self._jobs[job_id] = job
            self._queue.append(job_id)

            async with self._condition:
                self._condition.notify_all()

            return job_id, JobStatus.PENDING

    async def get_next_job(self) -> Optional[Job]:
        async with self._condition:
            while not self._queue:
                await self._condition.wait()

            async with self._lock:
                if not self._queue:
                    return None

                total_pending = sum(
                    len(self._jobs[jid].images) for jid in list(self._queue)[:5]
                )
                current_images = sum(
                    len(job.images) for job in self._processing_jobs.values()
                )

                available_slots = self._max_batch_size - current_images

                if available_slots <= 0:
                    await asyncio.sleep(0.1)
                    return None

                selected_job = None
                temp_queue = list(self._queue)

                for idx, job_id in enumerate(temp_queue):
                    job = self._jobs[job_id]
                    if len(job.images) <= available_slots:
                        selected_job = job
                        del self._queue[idx]
                        break

                if selected_job is None and temp_queue:
                    job_id = self._queue.popleft()
                    selected_job = self._jobs[job_id]

                if selected_job is not None:
                    selected_job.status = JobStatus.PROCESSING
                    selected_job.started_at = time.time()
                    self._processing_jobs[selected_job.job_id] = selected_job
                    self._current_batch_size += len(selected_job.images)

                return selected_job

    async def complete_job(
        self,
        job_id: str,
        result: Optional[List[Tuple[bytes, Dict[str, Any]]]] = None,
        error: Optional[str] = None
    ) -> None:
        async with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return

            if error is not None:
                job.status = JobStatus.FAILED
                job.error = error
            else:
                job.status = JobStatus.COMPLETED
                job.result = result

            job.completed_at = time.time()

            if job_id in self._processing_jobs:
                self._current_batch_size -= len(job.images)
                del self._processing_jobs[job_id]

            async with self._condition:
                self._condition.notify_all()

    async def get_job_status(self, job_id: str) -> Optional[Dict[str, Any]]:
        async with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return None

            status = {
                "job_id": job.job_id,
                "status": job.status.value,
                "created_at": job.created_at,
                "started_at": job.started_at,
                "completed_at": job.completed_at,
                "num_images": len(job.images),
                "scale": job.scale,
            }

            if job.error is not None:
                status["error"] = job.error

            if job.result is not None:
                status["metrics"] = [item[1] for item in job.result]

            return status

    async def get_job_result(self, job_id: str) -> Optional[Job]:
        async with self._lock:
            job = self._jobs.get(job_id)
            if job is None or job.status not in [JobStatus.COMPLETED, JobStatus.FAILED]:
                return None
            return job

    async def cleanup_old_jobs(self, max_age: float = 3600) -> int:
        async with self._lock:
            current_time = time.time()
            cleaned = 0

            job_ids = list(self._jobs.keys())
            for job_id in job_ids:
                job = self._jobs[job_id]
                if job.status in [JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.CANCELLED]:
                    if job.completed_at and (current_time - job.completed_at > max_age):
                        del self._jobs[job_id]
                        cleaned += 1

            return cleaned

    def get_queue_stats(self) -> Dict[str, Any]:
        return {
            "pending_jobs": len(self._queue),
            "processing_jobs": len(self._processing_jobs),
            "completed_jobs": len([j for j in self._jobs.values() if j.status == JobStatus.COMPLETED]),
            "failed_jobs": len([j for j in self._jobs.values() if j.status == JobStatus.FAILED]),
            "current_processing_images": self._current_batch_size,
            "max_batch_size": self._max_batch_size,
            "max_queue_size": self._max_queue_size,
        }


class QueueFullError(Exception):
    pass


class BatchSizeError(Exception):
    pass
