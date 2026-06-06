export interface Transform {
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
}

export interface Material {
  id: string;
  name: string;
  color: [number, number, number];
  metallic: number;
  roughness: number;
  opacity: number;
}

export type LODLevel = 0 | 1 | 2 | 3;

export interface GeometryData {
  lodLevel: LODLevel;
  gltfUrl: string;
  vertexCount: number;
  triangleCount: number;
}

export interface BIMComponent {
  id: string;
  parentId: string;
  name: string;
  type: string;
  transform: Transform;
  children: string[];
  properties: Record<string, string>;
  materialId: string;
  geometries: GeometryData[];
  visible: boolean;
  version: number;
}

export interface SceneGraph {
  id: string;
  name: string;
  nodes: Record<string, BIMComponent>;
  rootId: string;
  version: number;
  materials: Record<string, Material>;
}

export interface UserInfo {
  userId: string;
  userName: string;
  selectedComponentIds: string[];
  cursor: {
    position: [number, number, number];
    color: string;
  };
}

export interface FrustumCullResult {
  componentId: string;
  distance: number;
  isVisible: boolean;
  recommendedLOD: LODLevel;
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
  };
}
