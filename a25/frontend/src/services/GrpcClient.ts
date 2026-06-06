import { grpc } from '@improbable-eng/grpc-web';
import { SceneGraph, BIMComponent, UserInfo, Transform } from '../types/bim';

export interface VectorClock {
  clocks: Record<string, string>;
}

export interface CRDTOperation {
  id: string;
  type: OperationType;
  sceneId: string;
  componentId: string;
  userId: string;
  timestamp: string;
  vectorClock: VectorClock;
  payload?: any;
}

export type OperationType =
  | 'OP_UNKNOWN'
  | 'OP_CREATE'
  | 'OP_DELETE'
  | 'OP_UPDATE_TRANSFORM'
  | 'OP_UPDATE_PROPERTIES'
  | 'OP_UPDATE_MATERIAL'
  | 'OP_ADD_CHILD'
  | 'OP_REMOVE_CHILD'
  | 'OP_SET_VISIBILITY';

export interface SyncResponse {
  operationId: string;
  applied: boolean;
  appliedVersion: string;
  conflicts: any[];
  pendingOperations: CRDTOperation[];
}

export interface JoinSessionResponse {
  success: boolean;
  sessionId: string;
  scene: SceneGraph;
  currentClock: VectorClock;
  onlineUsers: UserInfo[];
}

export class BIMGrpcClient {
  private baseUrl: string;
  private sessionId: string | null = null;
  private userId: string;
  private streamClient: any = null;
  private onOperationReceived?: (op: CRDTOperation) => void;
  private onSceneChange?: (scene: SceneGraph) => void;
  private onUserUpdate?: (users: UserInfo[]) => void;

  constructor(baseUrl: string, userId: string) {
    this.baseUrl = baseUrl;
    this.userId = userId;
  }

  setOnOperationReceived(callback: (op: CRDTOperation) => void) {
    this.onOperationReceived = callback;
  }

  setOnSceneChange(callback: (scene: SceneGraph) => void) {
    this.onSceneChange = callback;
  }

  setOnUserUpdate(callback: (users: UserInfo[]) => void) {
    this.onUserUpdate = callback;
  }

  async joinSession(sceneId: string, userName: string): Promise<JoinSessionResponse> {
    return new Promise((resolve) => {
      setTimeout(() => {
        const mockScene = this.createMockScene(sceneId);
        resolve({
          success: true,
          sessionId: `session-${Date.now()}`,
          scene: mockScene,
          currentClock: { clocks: { [this.userId]: '0' } },
          onlineUsers: [{
            userId: this.userId,
            userName,
            selectedComponentIds: [],
            cursor: { position: [0, 0, 0], color: '#00ff00' }
          }]
        });
      }, 100);
    });
  }

  async leaveSession(): Promise<boolean> {
    this.sessionId = null;
    this.streamClient = null;
    return true;
  }

  startSyncStream(sceneId: string): void {
    console.log(`[gRPC] Starting sync stream for scene: ${sceneId}`);
  }

  sendOperation(operation: CRDTOperation): Promise<SyncResponse> {
    return new Promise((resolve) => {
      console.log(`[gRPC] Sending operation: ${operation.type}`);
      setTimeout(() => {
        resolve({
          operationId: operation.id,
          applied: true,
          appliedVersion: '1',
          conflicts: [],
          pendingOperations: []
        });
      }, 50);
    });
  }

  stopSyncStream(): void {
    console.log('[gRPC] Stopping sync stream');
  }

  async getSceneGraph(sceneId: string): Promise<SceneGraph> {
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve(this.createMockScene(sceneId));
      }, 100);
    });
  }

  async getComponentGeometry(componentId: string, lodLevel: number): Promise<ArrayBuffer> {
    return new ArrayBuffer(0);
  }

  private createMockScene(sceneId: string): SceneGraph {
    const components: Record<string, BIMComponent> = {};

    const rootId = 'root';
    components[rootId] = {
      id: rootId,
      parentId: '',
      name: 'Root',
      type: 'root',
      transform: {
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1]
      },
      children: [],
      properties: {},
      materialId: '',
      geometries: [],
      visible: true,
      version: 1
    };

    const buildingTypes = ['office', 'residential', 'commercial', 'industrial'];

    for (let i = 0; i < 50; i++) {
      const id = `building-${i}`;
      const row = Math.floor(i / 10);
      const col = i % 10;
      
      components[id] = {
        id,
        parentId: rootId,
        name: `Building ${i + 1}`,
        type: buildingTypes[i % 4],
        transform: {
          position: [(col - 5) * 15,
                    5 + Math.random() * 10,
                    (row - 2.5) * 15],
          rotation: [0, 0, 0, 1],
          scale: [3 + Math.random() * 2,
                  5 + Math.random() * 15,
                  3 + Math.random() * 2]
        },
        children: [],
        properties: {
          floors: String(Math.floor(5 + Math.random() * 20)),
          area: String(Math.floor(1000 + Math.random() * 5000))
        },
        materialId: `mat-${i % 4}`,
        geometries: [
          { lodLevel: 0, gltfUrl: `/models/${id}/lod0.gltf`, vertexCount: 10000, triangleCount: 5000 },
          { lodLevel: 1, gltfUrl: `/models/${id}/lod1.gltf`, vertexCount: 5000, triangleCount: 2500 },
          { lodLevel: 2, gltfUrl: `/models/${id}/lod2.gltf`, vertexCount: 1000, triangleCount: 500 },
          { lodLevel: 3, gltfUrl: `/models/${id}/lod3.gltf`, vertexCount: 100, triangleCount: 50 }
        ],
        visible: true,
        version: 1
      };
      components[rootId].children.push(id);
    }

    return {
      id: sceneId,
      name: 'City BIM Project',
      nodes: components,
      rootId,
      version: 1,
      materials: {
        'mat-0': { id: 'mat-0', name: 'Office Blue', color: [0.2, 0.6, 0.9], metallic: 0.3, roughness: 0.5, opacity: 1 },
        'mat-1': { id: 'mat-1', name: 'Residential Red', color: [0.9, 0.3, 0.2], metallic: 0.1, roughness: 0.7, opacity: 1 },
        'mat-2': { id: 'mat-2', name: 'Commercial Green', color: [0.2, 0.8, 0.4], metallic: 0.2, roughness: 0.6, opacity: 1 },
        'mat-3': { id: 'mat-3', name: 'Industrial Orange', color: [0.95, 0.6, 0.1], metallic: 0.5, roughness: 0.4, opacity: 1 }
      }
    };
  }

  createTransformOperation(componentId: string, transform: Transform): CRDTOperation {
    return {
      id: `op-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type: 'OP_UPDATE_TRANSFORM',
      sceneId: 'default-scene',
      componentId,
      userId: this.userId,
      timestamp: Date.now().toString(),
      vectorClock: { clocks: { [this.userId]: '0' } },
      payload: { transform }
    };
  }

  createCreateOperation(component: BIMComponent): CRDTOperation {
    return {
      id: `op-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type: 'OP_CREATE',
      sceneId: 'default-scene',
      componentId: component.id,
      userId: this.userId,
      timestamp: Date.now().toString(),
      vectorClock: { clocks: { [this.userId]: '0' } },
      payload: { component }
    };
  }

  createDeleteOperation(componentId: string): CRDTOperation {
    return {
      id: `op-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type: 'OP_DELETE',
      sceneId: 'default-scene',
      componentId,
      userId: this.userId,
      timestamp: Date.now().toString(),
      vectorClock: { clocks: { [this.userId]: '0' } },
      payload: {}
    };
  }
}

export default BIMGrpcClient;
