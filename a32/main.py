import io
import asyncio
from typing import List, Dict, Any, Optional, Literal
from fastapi import FastAPI, File, UploadFile, Form, HTTPException, BackgroundTasks
from fastapi.responses import StreamingResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
import numpy as np

from config import Config
from utils import (
    SuperResolutionPipeline,
    ImageProcessor,
)
from queue_manager import (
    RequestQueueManager,
    JobStatus,
    QueueFullError,
    BatchSizeError,
)
from model import ModelLoader


app = FastAPI(
    title="盲超分辨率模型推理API",
    description="基于RRDB的盲超分辨率模型推理服务，支持2倍/4倍图片超分辨率",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

pipeline: Optional[SuperResolutionPipeline] = None
queue_manager: Optional[RequestQueueManager] = None
_worker_task: Optional[asyncio.Task] = None


@app.on_event("startup")
async def startup_event():
    global pipeline, queue_manager, _worker_task
    pipeline = SuperResolutionPipeline()
    queue_manager = RequestQueueManager()

    print(f"初始化超分辨率管线...")
    device = pipeline.model_loader.get_device()
    print(f"使用设备: {device}")

    try:
        pipeline.model_loader.load_model(2)
        pipeline.model_loader.load_model(4)
    except Exception as e:
        print(f"模型加载完成: {e}")

    _worker_task = asyncio.create_task(worker_loop())
    print("API服务启动完成")


@app.on_event("shutdown")
async def shutdown_event():
    if _worker_task is not None:
        _worker_task.cancel()
        try:
            await _worker_task
        except asyncio.CancelledError:
            pass

    if pipeline is not None:
        pipeline.model_loader.unload_models()

    print("API服务已关闭")


async def worker_loop():
    if queue_manager is None or pipeline is None:
        return

    while True:
        try:
            job = await queue_manager.get_next_job()
            if job is None:
                await asyncio.sleep(0.01)
                continue

            try:
                results = []
                for img_bytes in job.images:
                    try:
                        image, original_size = ImageProcessor.load_image(io.BytesIO(img_bytes))
                        output_image, metrics = pipeline.process(image, job.scale)
                        output_img = Image.fromarray(output_image)
                        output_bytes = ImageProcessor.image_to_bytes(output_img, "PNG")
                        results.append((output_bytes, metrics))
                    except Exception as e:
                        results.append((None, {"error": str(e)}))

                await queue_manager.complete_job(job.job_id, result=results)

            except Exception as e:
                await queue_manager.complete_job(job.job_id, error=str(e))

        except asyncio.CancelledError:
            break
        except Exception as e:
            print(f"Worker 错误: {e}")
            await asyncio.sleep(1)


def _validate_image(file: UploadFile) -> bytes:
    filename = file.filename or ""
    ext = filename.split(".")[-1].lower()
    if ext not in Config.ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的图片格式，支持的格式: {Config.ALLOWED_EXTENSIONS}"
        )

    img_bytes = file.file.read()
    if len(img_bytes) == 0:
        raise HTTPException(status_code=400, detail="上传的文件为空")

    try:
        with Image.open(io.BytesIO(img_bytes)) as img:
            img.verify()
    except Exception:
        raise HTTPException(status_code=400, detail="无效的图片文件")

    return img_bytes


@app.get("/health", tags=["系统"])
async def health_check():
    stats = queue_manager.get_queue_stats() if queue_manager else {}
    return {
        "status": "healthy",
        "device": str(ModelLoader.get_device() if ModelLoader._instance else "not_initialized"),
        "queue_stats": stats,
        "max_image_size": Config.MAX_IMAGE_SIZE,
        "patch_size": Config.PATCH_SIZE,
    }


@app.get("/stats", tags=["系统"])
async def get_stats():
    if queue_manager is None:
        return {"error": "服务未初始化"}
    return queue_manager.get_queue_stats()


@app.post("/super-resolve", tags=["超分辨率"])
async def super_resolve_sync(
    file: UploadFile = File(..., description="输入图片文件"),
    scale: Literal[2, 4] = Form(4, description="放大倍数"),
):
    if pipeline is None:
        raise HTTPException(status_code=503, detail="服务未初始化")

    img_bytes = _validate_image(file)

    image, original_size = ImageProcessor.load_image(io.BytesIO(img_bytes))
    output_image, metrics = pipeline.process(image, scale)

    output_img = Image.fromarray(output_image)
    output_bytes = ImageProcessor.image_to_bytes(output_img, "PNG")

    headers = {
        "X-Processing-Time": str(metrics["processing_time_seconds"]),
        "X-Blur-Type": metrics["blur_type"],
        "X-Scale-Factor": str(metrics["scale_factor"]),
    }

    return StreamingResponse(
        io.BytesIO(output_bytes),
        media_type="image/png",
        headers=headers,
    )


@app.post("/super-resolve/async", tags=["超分辨率"])
async def super_resolve_async(
    file: UploadFile = File(..., description="输入图片文件"),
    scale: Literal[2, 4] = Form(4, description="放大倍数"),
):
    if queue_manager is None:
        raise HTTPException(status_code=503, detail="服务未初始化")

    img_bytes = _validate_image(file)

    try:
        job_id, status = await queue_manager.submit_job([img_bytes], scale)
    except QueueFullError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except BatchSizeError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return {
        "job_id": job_id,
        "status": status.value,
        "message": "任务已提交，请使用 /jobs/{job_id} 查询状态"
    }


@app.post("/super-resolve/batch", tags=["超分辨率"])
async def super_resolve_batch(
    files: List[UploadFile] = File(..., description="输入图片文件列表（最多10张"),
    scale: Literal[2, 4] = Form(4, description="放大倍数"),
):
    if queue_manager is None:
        raise HTTPException(status_code=503, detail="服务未初始化")

    if len(files) > Config.MAX_BATCH_SIZE:
        raise HTTPException(
            status_code=400,
            detail=f"批量请求超出最大限制，最多支持 {Config.MAX_BATCH_SIZE} 张图片"
        )

    img_bytes_list = []
    for file in files:
        img_bytes = _validate_image(file)
        img_bytes_list.append(img_bytes)

    try:
        job_id, status = await queue_manager.submit_job(img_bytes_list, scale)
    except QueueFullError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except BatchSizeError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return {
        "job_id": job_id,
        "status": status.value,
        "num_images": len(files),
        "message": "批量任务已提交，请使用 /jobs/{job_id} 查询状态"
    }


@app.get("/jobs/{job_id}", tags=["任务管理"])
async def get_job_status(job_id: str):
    if queue_manager is None:
        raise HTTPException(status_code=503, detail="服务未初始化")

    status = await queue_manager.get_job_status(job_id)
    if status is None:
        raise HTTPException(status_code=404, detail="任务不存在")

    return status


@app.get("/jobs/{job_id}/result", tags=["任务管理"])
async def get_job_result(job_id: str, index: Optional[int] = None):
    if queue_manager is None:
        raise HTTPException(status_code=503, detail="服务未初始化")

    job = await queue_manager.get_job_result(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="任务不存在或未完成")

    if job.status == JobStatus.FAILED:
        return JSONResponse(
            status_code=500,
            content={"status": "failed", "error": job.error}
        )

    results = job.result or []

    if not results:
        raise HTTPException(status_code=404, detail="无结果数据")

    if len(results) == 1 or (index is None and len(results) > 1):
        index = 0

    if index is not None:
        if index < 0 or index >= len(results):
            raise HTTPException(status_code=400, detail=f"索引超出范围，有效索引: 0-{len(results)-1}")

        img_bytes, metrics = results[index]
        if img_bytes is None:
            return JSONResponse(
                status_code=500,
                content={"status": "failed", "error": metrics.get("error", "处理失败")}
            )

        headers = {
            "X-Processing-Time": str(metrics["processing_time_seconds"]),
            "X-Blur-Type": metrics["blur_type"],
            "X-Scale-Factor": str(metrics["scale_factor"]),
            "X-Image-Index": str(index),
        }

        return StreamingResponse(
            io.BytesIO(img_bytes),
            media_type="image/png",
            headers=headers,
        )

    return {
        "job_id": job_id,
        "status": job.status.value,
        "num_images": len(results),
        "metrics": [item[1] for item in results],
        "message": "请使用 index 参数获取单张图片结果，例如 /jobs/{job_id}/result?index=0"
    }


@app.get("/jobs/{job_id}/metrics", tags=["任务管理"])
async def get_job_metrics(job_id: str):
    if queue_manager is None:
        raise HTTPException(status_code=503, detail="服务未初始化")

    job = await queue_manager.get_job_result(job_id)
    if job is None:
        status = await queue_manager.get_job_status(job_id)
        if status is None:
            raise HTTPException(status_code=404, detail="任务不存在")
        return status

    if job.result is None:
        return {
            "job_id": job_id,
            "status": job.status.value,
            "error": job.error,
        }

    total_time = 0
    if job.started_at and job.completed_at:
        total_time = job.completed_at - job.started_at

    metrics_list = []
    for idx, (_, m) in enumerate(job.result):
        if "error" in m:
            metrics_list.append({"index": idx, "error": m["error"]})
        else:
            metrics_list.append({"index": idx, **m})

    return {
        "job_id": job_id,
        "status": job.status.value,
        "total_processing_time_seconds": round(total_time, 4),
        "num_images": len(job.result),
        "per_image_metrics": metrics_list,
    }


@app.post("/admin/cleanup", tags=["管理"])
async def cleanup_jobs(max_age_hours: float = 1.0):
    if queue_manager is None:
        raise HTTPException(status_code=503, detail="服务未初始化")

    cleaned = await queue_manager.cleanup_old_jobs(max_age=max_age_hours * 3600)
    return {"cleaned_jobs": cleaned}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=False,
    )
