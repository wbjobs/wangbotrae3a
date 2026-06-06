import * as THREE from 'three';
import { BIMComponent, LODLevel, FrustumCullResult } from '../types/bim';

export interface LODLoadRequest {
  componentId: string;
  lodLevel: LODLevel;
  priority: number;
}

export interface LODLoadResult {
  componentId: string;
  lodLevel: LODLevel;
  mesh: THREE.Mesh | null;
}

interface ComponentLODState {
  currentLOD: LODLevel | null;
  targetLOD: LODLevel | null;
  lastChangeTime: number;
  consecutiveFrames: number;
  loadAttempts: number;
}

export class LODScheduler {
  private frustum: THREE.Frustum;
  private matrix: THREE.Matrix4;
  private lodDistances: number[] = [5, 20, 50, 100];
  private maxConcurrentLoads: number = 4;
  private maxRequestsPerFrame: number = 8;
  
  private pendingLoads: Map<string, LODLoadRequest> = new Map();
  private activeLoads: Set<string> = new Set();
  private loadedMeshes: Map<string, Map<LODLevel, THREE.Mesh>> = new Map();
  private componentStates: Map<string, ComponentLODState> = new Map();
  
  private onLoadCallback?: (result: LODLoadResult) => void;
  
  private debounceTimer: number | null = null;
  private debounceDelay: number = 150;
  private lastScheduleTime: number = 0;
  
  private lodChangeCooldown: number = 500;
  private minConsecutiveFrames: number = 5;
  private consecutiveFrameMap: Map<string, number> = new Map();
  
  private batchTimer: number | null = null;
  private batchInterval: number = 100;
  private accumulatedRequests: LODLoadRequest[] = [];
  
  private cameraVelocity: THREE.Vector3 = new THREE.Vector3();
  private lastCameraPosition: THREE.Vector3 = new THREE.Vector3();
  private velocityThreshold: number = 50;
  private isMovingFast: boolean = false;
  
  private requestHistory: { time: number; count: number }[] = [];
  private requestRateLimit: number = 20;
  private requestRateWindow: number = 1000;

  constructor() {
    this.frustum = new THREE.Frustum();
    this.matrix = new THREE.Matrix4();
  }

  setOnLoadCallback(callback: (result: LODLoadResult) => void) {
    this.onLoadCallback = callback;
  }

  setLODDistances(distances: number[]) {
    this.lodDistances = distances;
  }

  setMaxConcurrentLoads(max: number) {
    this.maxConcurrentLoads = max;
  }

  setDebounceDelay(delay: number) {
    this.debounceDelay = delay;
  }

  setLODChangeCooldown(cooldown: number) {
    this.lodChangeCooldown = cooldown;
  }

  updateCamera(camera: THREE.Camera) {
    const currentPos = new THREE.Vector3();
    camera.getWorldPosition(currentPos);
    
    this.cameraVelocity.subVectors(currentPos, this.lastCameraPosition);
    const speed = this.cameraVelocity.length();
    this.isMovingFast = speed > this.velocityThreshold;
    
    this.lastCameraPosition.copy(currentPos);

    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    this.matrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    this.frustum.setFromProjectionMatrix(this.matrix);
  }

  cullAndSchedule(
    components: BIMComponent[],
    cameraPosition: THREE.Vector3
  ): FrustumCullResult[] {
    const now = Date.now();
    const results: FrustumCullResult[] = [];
    const loadRequests: LODLoadRequest[] = [];

    for (const component of components) {
      if (!component.visible) continue;

      const cullResult = this.cullComponent(component, cameraPosition);
      results.push(cullResult);

      if (cullResult.isVisible) {
        const request = this.evaluateLODChange(
          component, 
          cullResult.recommendedLOD, 
          now,
          cullResult.distance
        );
        if (request) {
          loadRequests.push(request);
        }
      }
    }

    if (loadRequests.length > 0 && !this.isMovingFast) {
      loadRequests.sort((a, b) => b.priority - a.priority);
      this.accumulatedRequests.push(...loadRequests.slice(0, this.maxRequestsPerFrame));
      
      this.scheduleBatchedLoads();
    }

    return results;
  }

  private cullComponent(
    component: BIMComponent,
    cameraPosition: THREE.Vector3
  ): FrustumCullResult {
    const position = new THREE.Vector3(...component.transform.position);
    const scale = new THREE.Vector3(...component.transform.scale);
    const size = Math.max(scale.x, scale.y, scale.z) * 5;

    const boundingSphere = new THREE.Sphere(position, size);
    const isVisible = this.frustum.intersectsSphere(boundingSphere);

    const distance = position.distanceTo(cameraPosition);
    const recommendedLOD = this.calculateLODLevel(distance);

    const min: [number, number, number] = [
      position.x - size,
      position.y - size,
      position.z - size
    ];
    const max: [number, number, number] = [
      position.x + size,
      position.y + size,
      position.z + size
    ];

    return {
      componentId: component.id,
      distance,
      isVisible,
      recommendedLOD,
      boundingBox: { min, max }
    };
  }

  private calculateLODLevel(distance: number): LODLevel {
    for (let i = 0; i < this.lodDistances.length; i++) {
      if (distance < this.lodDistances[i]) {
        return i as LODLevel;
      }
    }
    return 3;
  }

  private calculatePriority(distance: number): number {
    return 1000 / (distance + 1);
  }

  private evaluateLODChange(
    component: BIMComponent,
    recommendedLOD: LODLevel,
    now: number,
    distance: number
  ): LODLoadRequest | null {
    const componentId = component.id;
    let state = this.componentStates.get(componentId);
    
    if (!state) {
      state = {
        currentLOD: this.getBestLoadedLOD(componentId),
        targetLOD: null,
        lastChangeTime: 0,
        consecutiveFrames: 0,
        loadAttempts: 0
      };
      this.componentStates.set(componentId, state);
    }

    if (state.currentLOD === recommendedLOD) {
      this.consecutiveFrameMap.delete(componentId);
      return null;
    }

    if (state.targetLOD === recommendedLOD) {
      return null;
    }

    const cooldownRemaining = state.lastChangeTime + this.lodChangeCooldown - now;
    if (cooldownRemaining > 0) {
      return null;
    }

    const consecutive = (this.consecutiveFrameMap.get(componentId) || 0) + 1;
    this.consecutiveFrameMap.set(componentId, consecutive);
    
    if (consecutive < this.minConsecutiveFrames) {
      return null;
    }

    if (this.isLoaded(componentId, recommendedLOD)) {
      state.currentLOD = recommendedLOD;
      state.lastChangeTime = now;
      state.targetLOD = null;
      this.consecutiveFrameMap.delete(componentId);
      return null;
    }

    const key = `${componentId}-${recommendedLOD}`;
    if (this.activeLoads.has(key)) {
      return null;
    }

    state.targetLOD = recommendedLOD;
    
    return {
      componentId,
      lodLevel: recommendedLOD,
      priority: this.calculatePriority(distance)
    };
  }

  private scheduleBatchedLoads() {
    if (this.batchTimer !== null) {
      return;
    }

    this.batchTimer = window.setTimeout(() => {
      this.batchTimer = null;
      this.processAccumulatedRequests();
    }, this.batchInterval);
  }

  private processAccumulatedRequests() {
    if (this.accumulatedRequests.length === 0) return;

    if (!this.checkRateLimit()) {
      console.log('[LOD] Rate limit exceeded, deferring requests');
      return;
    }

    const uniqueRequests = new Map<string, LODLoadRequest>();
    for (const req of this.accumulatedRequests) {
      const key = `${req.componentId}-${req.lodLevel}`;
      const existing = uniqueRequests.get(key);
      if (!existing || req.priority > existing.priority) {
        uniqueRequests.set(key, req);
      }
    }

    const sortedRequests = Array.from(uniqueRequests.values())
      .sort((a, b) => b.priority - a.priority)
      .slice(0, this.maxRequestsPerFrame);

    for (const req of sortedRequests) {
      const key = `${req.componentId}-${req.lodLevel}`;
      if (!this.activeLoads.has(key) && !this.isLoaded(req.componentId, req.lodLevel)) {
        this.pendingLoads.set(key, req);
      }
    }

    this.accumulatedRequests = [];
    this.recordRequest(sortedRequests.length);
    this.processPendingLoads();
  }

  private checkRateLimit(): boolean {
    const now = Date.now();
    this.requestHistory = this.requestHistory.filter(
      h => now - h.time < this.requestRateWindow
    );
    const total = this.requestHistory.reduce((sum, h) => sum + h.count, 0);
    return total < this.requestRateLimit;
  }

  private recordRequest(count: number) {
    this.requestHistory.push({ time: Date.now(), count });
  }

  private isLoaded(componentId: string, lodLevel: LODLevel): boolean {
    const lodMap = this.loadedMeshes.get(componentId);
    return lodMap?.has(lodLevel) ?? false;
  }

  private getBestLoadedLOD(componentId: string): LODLevel | null {
    const lodMap = this.loadedMeshes.get(componentId);
    if (!lodMap || lodMap.size === 0) return null;
    
    const levels = Array.from(lodMap.keys()).sort((a, b) => a - b);
    return levels[0] as LODLevel;
  }

  private processPendingLoads() {
    while (
      this.activeLoads.size < this.maxConcurrentLoads &&
      this.pendingLoads.size > 0
    ) {
      const entries = Array.from(this.pendingLoads.entries());
      entries.sort((a, b) => b[1].priority - a[1].priority);
      
      const [key, request] = entries[0];
      this.pendingLoads.delete(key);
      this.activeLoads.add(key);

      const state = this.componentStates.get(request.componentId);
      if (state) {
        state.loadAttempts++;
      }

      this.loadMesh(request).then((result) => {
        this.activeLoads.delete(key);
        this.storeMesh(result);
        
        const componentState = this.componentStates.get(result.componentId);
        if (componentState) {
          componentState.currentLOD = result.lodLevel;
          componentState.targetLOD = null;
          componentState.lastChangeTime = Date.now();
        }
        
        if (this.onLoadCallback) {
          this.onLoadCallback(result);
        }
        
        this.processPendingLoads();
      });
    }
  }

  private async loadMesh(request: LODLoadRequest): Promise<LODLoadResult> {
    await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 150));

    const geometry = this.createPlaceholderGeometry(request.lodLevel);
    const material = new THREE.MeshStandardMaterial({
      color: this.getLODColor(request.lodLevel),
      metalness: 0.3,
      roughness: 0.7
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    return {
      componentId: request.componentId,
      lodLevel: request.lodLevel,
      mesh
    };
  }

  private createPlaceholderGeometry(lodLevel: LODLevel): THREE.BufferGeometry {
    const segments = Math.max(1, 8 - lodLevel * 2);
    switch (lodLevel) {
      case 0:
        return new THREE.BoxGeometry(1, 1, 1, segments, segments, segments);
      case 1:
        return new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
      case 2:
        return new THREE.BoxGeometry(1, 1, 1, 2, 2, 2);
      case 3:
        return new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
      default:
        return new THREE.BoxGeometry(1, 1, 1);
    }
  }

  private getLODColor(lodLevel: LODLevel): number {
    switch (lodLevel) {
      case 0: return 0x4CAF50;
      case 1: return 0x2196F3;
      case 2: return 0xFF9800;
      case 3: return 0xF44336;
      default: return 0x888888;
    }
  }

  private storeMesh(result: LODLoadResult) {
    if (!result.mesh) return;
    
    let lodMap = this.loadedMeshes.get(result.componentId);
    if (!lodMap) {
      lodMap = new Map();
      this.loadedMeshes.set(result.componentId, lodMap);
    }
    lodMap.set(result.lodLevel, result.mesh);
  }

  getMesh(componentId: string, lodLevel: LODLevel): THREE.Mesh | null {
    const lodMap = this.loadedMeshes.get(componentId);
    if (!lodMap) return null;

    for (let level = lodLevel; level >= 0; level--) {
      const mesh = lodMap.get(level as LODLevel);
      if (mesh) return mesh.clone();
    }
    
    return null;
  }

  getBestAvailableMesh(componentId: string): THREE.Mesh | null {
    const state = this.componentStates.get(componentId);
    const targetLOD = state?.currentLOD ?? 3;
    
    return this.getMesh(componentId, targetLOD);
  }

  clearCache() {
    this.loadedMeshes.forEach((lodMap) => {
      lodMap.forEach((mesh) => {
        mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach(m => m.dispose());
        } else {
          mesh.material.dispose();
        }
      });
    });
    
    this.loadedMeshes.clear();
    this.pendingLoads.clear();
    this.activeLoads.clear();
    this.componentStates.clear();
    this.consecutiveFrameMap.clear();
    this.accumulatedRequests = [];
    
    if (this.batchTimer !== null) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  getStats() {
    let totalMeshes = 0;
    this.loadedMeshes.forEach(lodMap => {
      totalMeshes += lodMap.size;
    });

    return {
      loadedComponents: this.loadedMeshes.size,
      totalMeshes,
      pendingLoads: this.pendingLoads.size,
      activeLoads: this.activeLoads.size,
      trackedComponents: this.componentStates.size,
      accumulatedRequests: this.accumulatedRequests.length,
      isMovingFast: this.isMovingFast,
      cameraVelocity: this.cameraVelocity.length().toFixed(2)
    };
  }
}

export default LODScheduler;
