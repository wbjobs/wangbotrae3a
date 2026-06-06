from typing import List, Optional, Dict, Any, Tuple
from pydantic import BaseModel, Field
from enum import Enum


class BRDFTypeEnum(str, Enum):
    LAMBERTIAN = "lambertian"
    GGX = "ggx"
    DISNEY_PRINCIPLED = "disney_principled"


class ExportFormatEnum(str, Enum):
    MATERIALX = "materialx"
    MDL = "mdl"
    GLTF = "gltf"
    JSON = "json"
    TEXTURES = "textures"
    SUBSTANCE_PAINTER = "substance_painter"
    UNREAL = "unreal"
    UNITY = "unity"


class CameraPose(BaseModel):
    matrix: List[float] = Field(..., description="4x4 camera extrinsic matrix as flat list")


class InitialMaterialParams(BaseModel):
    base_color: Optional[List[float]] = Field(None, description="Initial RGB base color [0-1]")
    roughness: Optional[List[float]] = Field(None, description="Initial roughness [0-1]")
    metallic: Optional[List[float]] = Field(None, description="Initial metallic [0-1]")


class MaterialBrushConstraint(BaseModel):
    material_id: int = Field(..., description="Material ID to assign", ge=0, lt=5)
    pixel_coordinates: List[Tuple[int, int]] = Field(..., description="List of (x, y) pixel coordinates")
    brush_radius: int = Field(10, description="Brush radius in pixels")


class EstimationRequest(BaseModel):
    brdf_type: BRDFTypeEnum = Field(BRDFTypeEnum.GGX, description="BRDF model to use")
    num_iterations: int = Field(500, ge=10, le=5000, description="Number of optimization iterations")
    learning_rate: float = Field(0.01, gt=0, lt=1.0, description="Learning rate for optimization")
    optimize_lights: bool = Field(True, description="Whether to estimate unknown light sources")
    export_formats: List[ExportFormatEnum] = Field(
        [ExportFormatEnum.MATERIALX, ExportFormatEnum.JSON],
        description="Formats to export"
    )
    initial_params: Optional[InitialMaterialParams] = Field(None, description="Initial material parameters")
    camera_poses: Optional[List[CameraPose]] = Field(None, description="Camera poses for each view")

    use_multimaterial: bool = Field(False, description="Enable multi-material estimation")
    num_materials: int = Field(3, description="Maximum number of materials to estimate", ge=1, le=5)
    use_clustering: bool = Field(True, description="Enable automatic material clustering")
    use_multiscale: bool = Field(True, description="Enable multi-scale optimization")

    brush_constraints: Optional[List[MaterialBrushConstraint]] = Field(
        None, description="User brush constraints for material assignment"
    )

    export_resolution: Optional[Tuple[int, int]] = Field(
        None, description="Export texture resolution (width, height)"
    )


class EstimationResponse(BaseModel):
    task_id: str
    status: str
    message: str


class TaskStatusResponse(BaseModel):
    task_id: str
    status: str
    progress: int
    message: str
    loss: Optional[float] = None
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class DownloadRequest(BaseModel):
    task_id: str
    format: ExportFormatEnum
