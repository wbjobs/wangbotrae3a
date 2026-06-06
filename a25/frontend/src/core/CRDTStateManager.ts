import { SceneGraph, BIMComponent, Transform } from '../types/bim';
import { CRDTOperation, VectorClock } from '../services/GrpcClient';

interface PendingOperation {
  operation: CRDTOperation;
  timestamp: number;
  applied: boolean;
}

interface ComponentVersion {
  version: number;
  lastWriter: string;
  lastUpdateTime: number;
}

export class CRDTStateManager {
  private sceneGraph: SceneGraph | null = null;
  private vectorClock: Map<string, number> = new Map();
  private operationBuffer: Map<string, PendingOperation> = new Map();
  private appliedOperations: Set<string> = new Set();
  private componentVersions: Map<string, ComponentVersion> = new Map();
  private localOperationQueue: CRDTOperation[] = [];
  private maxBufferSize: number = 1000;
  private onStateChange?: (scene: SceneGraph) => void;
  private userId: string;
  private debounceTimers: Map<string, number> = new Map();
  private componentUpdateCooldown: number = 50;

  constructor(userId: string) {
    this.userId = userId;
  }

  setOnStateChange(callback: (scene: SceneGraph) => void) {
    this.onStateChange = callback;
  }

  setSceneGraph(scene: SceneGraph) {
    this.sceneGraph = JSON.parse(JSON.stringify(scene));
    
    this.componentVersions.clear();
    Object.values(scene.nodes).forEach(node => {
      this.componentVersions.set(node.id, {
        version: node.version,
        lastWriter: 'initial',
        lastUpdateTime: Date.now()
      });
    });
  }

  getSceneGraph(): SceneGraph | null {
    return this.sceneGraph;
  }

  getVectorClock(): VectorClock {
    const clocks: Record<string, string> = {};
    this.vectorClock.forEach((value, key) => {
      clocks[key] = value.toString();
    });
    return { clocks };
  }

  applyLocalOperation(operation: CRDTOperation): boolean {
    if (!this.sceneGraph) return false;

    const opClock = this.parseVectorClock(operation.vectorClock);
    this.mergeVectorClock(opClock);

    const success = this.executeOperation(operation, true);
    if (success) {
      this.localOperationQueue.push(operation);
      this.appliedOperations.add(operation.id);
      this.notifyStateChange();
    }

    return success;
  }

  receiveRemoteOperation(operation: CRDTOperation): boolean {
    if (!this.sceneGraph) return false;
    
    if (this.appliedOperations.has(operation.id)) {
      return false;
    }

    const opClock = this.parseVectorClock(operation.vectorClock);

    if (this.canApplyOperation(opClock)) {
      return this.applyRemoteOperationInternal(operation);
    } else {
      this.bufferOperation(operation);
      this.tryProcessBuffer();
      return false;
    }
  }

  private applyRemoteOperationInternal(operation: CRDTOperation): boolean {
    const componentId = operation.componentId;
    const remoteVersion = this.getVersionFromClock(operation.vectorClock);
    const localVersionInfo = this.componentVersions.get(componentId);

    if (localVersionInfo) {
      const causalOrder = this.compareVectorClocks(
        this.parseVectorClock(operation.vectorClock),
        this.vectorClock
      );

      if (causalOrder < 0) {
        console.log(`[CRDT] Dropping stale operation for ${componentId}: remote < local`);
        this.appliedOperations.add(operation.id);
        return false;
      }

      if (causalOrder === 0) {
        const isOurOperation = operation.userId === this.userId;
        const localTime = localVersionInfo.lastUpdateTime;
        const remoteTime = parseInt(operation.timestamp);

        if (!isOurOperation && remoteTime < localTime) {
          console.log(`[CRDT] Concurrent update resolved by timestamp for ${componentId}`);
          this.appliedOperations.add(operation.id);
          return false;
        }
      }
    }

    const opClock = this.parseVectorClock(operation.vectorClock);
    this.mergeVectorClock(opClock);

    const success = this.executeOperation(operation, false);
    if (success) {
      this.appliedOperations.add(operation.id);
      
      const cooldownKey = `cooldown-${componentId}`;
      if (!this.debounceTimers.has(cooldownKey)) {
        this.notifyStateChange();
        this.debounceTimers.set(cooldownKey, window.setTimeout(() => {
          this.debounceTimers.delete(cooldownKey);
        }, this.componentUpdateCooldown));
      }
    }

    return success;
  }

  private canApplyOperation(opClock: Map<string, number>): boolean {
    for (const [node, time] of opClock) {
      const localTime = this.vectorClock.get(node) || 0;
      if (time > localTime + 1) {
        return false;
      }
    }
    return true;
  }

  private bufferOperation(operation: CRDTOperation) {
    if (this.operationBuffer.size >= this.maxBufferSize) {
      const oldestKey = Array.from(this.operationBuffer.keys())[0];
      this.operationBuffer.delete(oldestKey);
    }
    this.operationBuffer.set(operation.id, {
      operation,
      timestamp: Date.now(),
      applied: false
    });
  }

  private tryProcessBuffer() {
    let applied = true;
    while (applied) {
      applied = false;
      for (const [id, pending] of this.operationBuffer) {
        if (pending.applied) continue;

        const opClock = this.parseVectorClock(pending.operation.vectorClock);
        if (this.canApplyOperation(opClock)) {
          this.applyRemoteOperationInternal(pending.operation);
          pending.applied = true;
          this.operationBuffer.delete(id);
          applied = true;
          break;
        }
      }
    }
  }

  private executeOperation(operation: CRDTOperation, isLocal: boolean): boolean {
    if (!this.sceneGraph) return false;

    const componentId = operation.componentId;
    let success = false;

    switch (operation.type) {
      case 'OP_CREATE':
        success = this.executeCreate(operation);
        break;
      case 'OP_DELETE':
        success = this.executeDelete(operation);
        break;
      case 'OP_UPDATE_TRANSFORM':
        success = this.executeUpdateTransform(operation);
        break;
      case 'OP_UPDATE_PROPERTIES':
        success = this.executeUpdateProperties(operation);
        break;
      case 'OP_UPDATE_MATERIAL':
        success = this.executeUpdateMaterial(operation);
        break;
      case 'OP_SET_VISIBILITY':
        success = this.executeSetVisibility(operation);
        break;
      default:
        return false;
    }

    if (success) {
      const version = this.getVersionFromClock(operation.vectorClock);
      this.componentVersions.set(componentId, {
        version,
        lastWriter: operation.userId,
        lastUpdateTime: Date.now()
      });

      if (this.sceneGraph.nodes[componentId]) {
        this.sceneGraph.nodes[componentId].version = version;
      }
      this.sceneGraph.version = Math.max(
        this.sceneGraph.version,
        version
      );
    }

    return success;
  }

  private executeCreate(operation: CRDTOperation): boolean {
    if (!this.sceneGraph || !operation.payload?.component) return false;
    const component = operation.payload.component as BIMComponent;
    this.sceneGraph.nodes[component.id] = JSON.parse(JSON.stringify(component));
    return true;
  }

  private executeDelete(operation: CRDTOperation): boolean {
    if (!this.sceneGraph) return false;
    delete this.sceneGraph.nodes[operation.componentId];
    return true;
  }

  private executeUpdateTransform(operation: CRDTOperation): boolean {
    if (!this.sceneGraph || !operation.payload?.transform) return false;
    
    const node = this.sceneGraph.nodes[operation.componentId];
    if (!node) return false;

    const newTransform = operation.payload.transform as Transform;
    const currentTransform = node.transform;

    const distance = this.transformDistance(currentTransform, newTransform);
    if (distance < 0.001 && operation.userId !== this.userId) {
      return false;
    }

    node.transform = { ...newTransform };
    return true;
  }

  private executeUpdateProperties(operation: CRDTOperation): boolean {
    if (!this.sceneGraph || !operation.payload?.properties) return false;
    
    const node = this.sceneGraph.nodes[operation.componentId];
    if (!node) return false;

    node.properties = {
      ...node.properties,
      ...operation.payload.properties
    };
    return true;
  }

  private executeUpdateMaterial(operation: CRDTOperation): boolean {
    if (!this.sceneGraph || !operation.payload?.materialId) return false;
    
    const node = this.sceneGraph.nodes[operation.componentId];
    if (!node) return false;

    node.materialId = operation.payload.materialId;
    return true;
  }

  private executeSetVisibility(operation: CRDTOperation): boolean {
    if (!this.sceneGraph || operation.payload?.visible === undefined) return false;
    
    const node = this.sceneGraph.nodes[operation.componentId];
    if (!node) return false;

    node.visible = operation.payload.visible;
    return true;
  }

  private parseVectorClock(clock: VectorClock): Map<string, number> {
    const result = new Map<string, number>();
    Object.entries(clock.clocks).forEach(([key, value]) => {
      result.set(key, parseInt(value) || 0);
    });
    return result;
  }

  private mergeVectorClock(other: Map<string, number>) {
    other.forEach((value, key) => {
      const current = this.vectorClock.get(key) || 0;
      this.vectorClock.set(key, Math.max(current, value));
    });
  }

  private compareVectorClocks(a: Map<string, number>, b: Map<string, number>): number {
    let aGreater = false;
    let bGreater = false;

    const allKeys = new Set([...a.keys(), ...b.keys()]);
    
    for (const key of allKeys) {
      const av = a.get(key) || 0;
      const bv = b.get(key) || 0;
      if (av > bv) aGreater = true;
      if (bv > av) bGreater = true;
    }

    if (aGreater && !bGreater) return 1;
    if (bGreater && !aGreater) return -1;
    return 0;
  }

  private getVersionFromClock(clock: VectorClock): number {
    let max = 0;
    Object.values(clock.clocks).forEach(v => {
      const num = parseInt(v) || 0;
      if (num > max) max = num;
    });
    return max;
  }

  private transformDistance(a: Transform, b: Transform): number {
    let dist = 0;
    for (let i = 0; i < 3; i++) {
      dist += Math.pow(a.position[i] - b.position[i], 2);
    }
    return Math.sqrt(dist);
  }

  private notifyStateChange() {
    if (this.onStateChange && this.sceneGraph) {
      this.onStateChange(JSON.parse(JSON.stringify(this.sceneGraph)));
    }
  }

  incrementLocalClock(): number {
    const current = this.vectorClock.get(this.userId) || 0;
    const next = current + 1;
    this.vectorClock.set(this.userId, next);
    return next;
  }

  flushLocalOperations(): CRDTOperation[] {
    const operations = [...this.localOperationQueue];
    this.localOperationQueue = [];
    return operations;
  }

  getStats() {
    return {
      bufferSize: this.operationBuffer.size,
      appliedCount: this.appliedOperations.size,
      vectorClockEntries: this.vectorClock.size,
      trackedComponents: this.componentVersions.size
    };
  }

  dispose() {
    this.debounceTimers.forEach(timer => clearTimeout(timer));
    this.debounceTimers.clear();
  }
}

export default CRDTStateManager;
