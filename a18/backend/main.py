from typing import List, Optional, Dict, Any, Tuple
from pathlib import Path
import os
import uuid
import shutil
from fastapi import FastAPI, File, UploadFile, HTTPException, BackgroundTasks, Form, Query, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from .models import (
    EstimationRequest,
    EstimationResponse,
    TaskStatusResponse,
    BRDFTypeEnum,
    ExportFormatEnum,
    MaterialBrushConstraint
)
from .celery_app import (
    celery_app,
    estimate_material_task,
    EstimationTaskState
)
from .export import MaterialExporter, ExportFormat


app = FastAPI(
    title="可微分渲染材质逆向估计服务",
    description="基于可微分渲染的多视角材质逆向估计API",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


UPLOAD_DIR = Path("data/inputs")
OUTPUT_DIR = Path("data/outputs")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


class SimpleEstimationRequest(BaseModel):
    brdf_type: str = "ggx"
    num_iterations: int = 500
    learning_rate: float = 0.01
    optimize_lights: bool = True
    export_formats: List[str] = ["materialx", "json"]


@app.get("/")
async def root():
    return {
        "service": "可微分渲染材质逆向估计服务",
        "version": "1.0.0",
        "endpoints": {
            "upload": "POST /upload",
            "estimate": "POST /estimate",
            "status": "GET /status/{task_id}",
            "download": "GET /download/{task_id}/{format}",
            "results": "GET /results/{task_id}",
            "compare": "GET /compare/{task_id}",
            "add_constraint": "POST /constraint/{job_id}"
        }
    }


@app.post("/upload", response_model=Dict[str, Any])
async def upload_images(files: List[UploadFile] = File(...)):
    if len(files) < 8:
        raise HTTPException(
            status_code=400,
            detail=f"至少需要8张图片，当前提供了{len(files)}张"
        )

    job_id = str(uuid.uuid4())
    job_dir = UPLOAD_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    image_paths = []
    for i, file in enumerate(files):
        if not file.content_type.startswith("image/"):
            raise HTTPException(
                status_code=400,
                detail=f"文件 {file.filename} 不是图片格式"
            )

        ext = Path(file.filename).suffix or ".png"
        file_path = job_dir / f"view_{i:03d}{ext}"

        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        image_paths.append(str(file_path))

    return {
        "job_id": job_id,
        "num_images": len(image_paths),
        "image_paths": image_paths,
        "message": "图片上传成功"
    }


@app.post("/estimate", response_model=EstimationResponse)
async def start_estimation(
    job_id: str = Form(...),
    brdf_type: BRDFTypeEnum = Form(BRDFTypeEnum.GGX),
    num_iterations: int = Form(500, ge=10, le=5000),
    learning_rate: float = Form(0.01, gt=0, lt=1.0),
    optimize_lights: bool = Form(True),
    export_formats: List[ExportFormatEnum] = Form([ExportFormatEnum.MATERIALX, ExportFormatEnum.JSON]),
    use_multimaterial: bool = Form(False),
    num_materials: int = Form(3, ge=1, le=5),
    use_clustering: bool = Form(True),
    use_multiscale: bool = Form(True)
):
    job_dir = UPLOAD_DIR / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到任务ID: {job_id}")

    image_files = sorted(job_dir.glob("*"))
    if len(image_files) < 8:
        raise HTTPException(
            status_code=400,
            detail=f"至少需要8张图片，当前目录只有{len(image_files)}张"
        )

    image_paths = [str(f) for f in image_files]

    initial_params = None
    camera_poses = None

    brush_constraints = None
    constraint_file = job_dir / "brush_constraints.json"
    if constraint_file.exists():
        import json
        with open(constraint_file, "r") as f:
            brush_constraints = json.load(f)

    task = estimate_material_task.delay(
        image_paths=image_paths,
        camera_poses=camera_poses,
        brdf_type=brdf_type.value,
        num_iterations=num_iterations,
        learning_rate=learning_rate,
        optimize_lights=optimize_lights,
        export_formats=[f.value for f in export_formats],
        initial_params=initial_params,
        use_multimaterial=use_multimaterial,
        num_materials=num_materials,
        use_clustering=use_clustering,
        use_multiscale=use_multiscale,
        brush_constraints=brush_constraints
    )

    return EstimationResponse(
        task_id=task.id,
        status="started",
        message=f"材质估计任务已启动，任务ID: {task.id}"
    )


@app.post("/constraint/{job_id}", response_model=Dict[str, Any])
async def add_brush_constraint(
    job_id: str,
    constraints: List[MaterialBrushConstraint] = Body(..., description="Brush constraints for material assignment")
):
    job_dir = UPLOAD_DIR / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到任务ID: {job_id}")

    constraint_list = []
    for c in constraints:
        constraint_list.append({
            "material_id": c.material_id,
            "pixel_coordinates": [[x, y] for x, y in c.pixel_coordinates],
            "brush_radius": c.brush_radius
        })

    constraint_file = job_dir / "brush_constraints.json"
    import json
    with open(constraint_file, "w") as f:
        json.dump(constraint_list, f)

    return {
        "job_id": job_id,
        "num_constraints": len(constraint_list),
        "message": f"已添加 {len(constraint_list)} 个笔刷约束"
    }


@app.get("/constraint/{job_id}", response_model=Dict[str, Any])
async def get_brush_constraints(job_id: str):
    job_dir = UPLOAD_DIR / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到任务ID: {job_id}")

    constraint_file = job_dir / "brush_constraints.json"
    if not constraint_file.exists():
        return {
            "job_id": job_id,
            "constraints": [],
            "message": "没有找到笔刷约束"
        }

    import json
    with open(constraint_file, "r") as f:
        constraints = json.load(f)

    return {
        "job_id": job_id,
        "constraints": constraints,
        "num_constraints": len(constraints)
    }


@app.get("/status/{task_id}", response_model=TaskStatusResponse)
async def get_task_status(task_id: str):
    task_result = celery_app.AsyncResult(task_id)

    state_info = EstimationTaskState.get_progress(task_id)

    if task_result.state == 'FAILURE':
        return TaskStatusResponse(
            task_id=task_id,
            status="failed",
            progress=0,
            message="任务失败",
            error=str(task_result.info)
        )
    elif task_result.state == 'SUCCESS':
        return TaskStatusResponse(
            task_id=task_id,
            status="completed",
            progress=100,
            message="任务完成",
            result=task_result.result
        )
    elif task_result.state == 'STARTED' or state_info['status'] == 'processing':
        return TaskStatusResponse(
            task_id=task_id,
            status="processing",
            progress=state_info['progress'],
            message=state_info['message'],
            loss=state_info.get('loss')
        )
    elif task_result.state == 'PENDING':
        return TaskStatusResponse(
            task_id=task_id,
            status="pending",
            progress=0,
            message="任务等待中..."
        )
    else:
        return TaskStatusResponse(
            task_id=task_id,
            status=task_result.state.lower(),
            progress=state_info['progress'],
            message=state_info['message']
        )


@app.get("/results/{task_id}")
async def get_results(task_id: str):
    task_result = celery_app.AsyncResult(task_id)

    if not task_result.successful():
        return JSONResponse(
            status_code=400,
            content={"error": "任务尚未完成或已失败"}
        )

    result = task_result.result

    job_dir = OUTPUT_DIR / task_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到结果目录: {task_id}")

    texture_files = {}
    for f in job_dir.glob("*.png"):
        texture_files[f.stem] = f"/download/{task_id}/texture/{f.name}"

    material_files = {}
    for ext in ["mtlx", "mdl", "gltf", "json"]:
        f = next(job_dir.glob(f"*.{ext}"), None)
        if f:
            material_files[ext] = f"/download/{task_id}/file/{f.name}"

    rendered_images = []
    for f in sorted(job_dir.glob("rendered_*.png")):
        rendered_images.append(f"/download/{task_id}/texture/{f.name}")

    return {
        "task_id": task_id,
        "textures": texture_files,
        "materials": material_files,
        "rendered_images": rendered_images,
        "export_results": result.get('export_results', {}),
        "loss_history": result.get('loss_history', []),
        "final_loss": result.get('final_loss'),
        "iterations": result.get('iterations')
    }


@app.get("/compare/{task_id}")
async def get_comparison_data(task_id: str):
    task_result = celery_app.AsyncResult(task_id)

    if not task_result.successful():
        return JSONResponse(
            status_code=400,
            content={"error": "任务尚未完成或已失败"}
        )

    result = task_result.result

    job_dir = OUTPUT_DIR / task_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到结果目录: {task_id}")

    rendered_images = []
    for f in sorted(job_dir.glob("rendered_*.png")):
        rendered_images.append(f"/download/{task_id}/texture/{f.name}")

    original_images = []
    for i in range(len(rendered_images)):
        original_images.append(f"/original/{task_id}/{i}")

    pairs = []
    for i, (orig, rend) in enumerate(zip(original_images, rendered_images)):
        pairs.append({
            "view": i,
            "original": orig,
            "rendered": rend
        })

    texture_files = {}
    for f in job_dir.glob("*.png"):
        if "rendered" not in f.stem:
            texture_files[f.stem] = f"/download/{task_id}/texture/{f.name}"

    return {
        "task_id": task_id,
        "comparison_pairs": pairs,
        "textures": texture_files
    }


@app.get("/original/{task_id}/{view_index}")
async def get_original_image(task_id: str, view_index: int):
    job_dir = UPLOAD_DIR / task_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到上传目录: {task_id}")

    image_files = sorted(job_dir.glob("*"))
    if view_index >= len(image_files):
        raise HTTPException(status_code=404, detail=f"找不到视角 {view_index}")

    return FileResponse(str(image_files[view_index]))


@app.get("/download/{task_id}/{file_type}/{filename}")
async def download_file(task_id: str, file_type: str, filename: str):
    if file_type not in ["texture", "file"]:
        raise HTTPException(status_code=400, detail=f"无效的文件类型: {file_type}")

    job_dir = OUTPUT_DIR / task_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到结果目录: {task_id}")

    file_path = job_dir / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"找不到文件: {filename}")

    return FileResponse(
        str(file_path),
        media_type="application/octet-stream",
        filename=filename
    )


@app.get("/download/{task_id}/{format}")
async def download_material(task_id: str, format: ExportFormatEnum):
    task_result = celery_app.AsyncResult(task_id)

    if not task_result.successful():
        return JSONResponse(
            status_code=400,
            content={"error": "任务尚未完成或已失败"}
        )

    job_dir = OUTPUT_DIR / task_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail=f"找不到结果目录: {task_id}")

    ext_map = {
        "materialx": "mtlx",
        "mdl": "mdl",
        "gltf": "gltf",
        "json": "json",
        "substance_painter": "spsm",
        "unreal": "uemtl",
        "unity": "umtl"
    }

    ext = ext_map.get(format.value)
    if not ext:
        raise HTTPException(status_code=400, detail=f"不支持的格式: {format}")

    if format.value in ["substance_painter", "unreal", "unity"]:
        file = next(job_dir.glob(f"materials/*.{ext}"), None)
    else:
        file = next(job_dir.glob(f"*.{ext}"), None)
    if not file:
        raise HTTPException(status_code=404, detail=f"找不到 {format} 格式文件")

    return FileResponse(
        str(file),
        media_type="application/octet-stream",
        filename=file.name
    )


@app.get("/tasks")
async def list_tasks(limit: int = Query(10, ge=1, le=100)):
    import glob
    task_dirs = sorted(glob.glob(str(OUTPUT_DIR / "*")), key=os.path.getmtime, reverse=True)[:limit]

    tasks = []
    for dir_path in task_dirs:
        task_id = os.path.basename(dir_path)
        task_result = celery_app.AsyncResult(task_id)

        files = os.listdir(dir_path)
        has_result = any(f.endswith(('.mtlx', '.mdl', '.gltf', '.json')) for f in files)

        tasks.append({
            "task_id": task_id,
            "status": task_result.state,
            "has_result": has_result,
            "modified": os.path.getmtime(dir_path),
            "num_files": len(files)
        })

    return {"tasks": tasks}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
