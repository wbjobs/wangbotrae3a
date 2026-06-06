import { SceneGraph } from '../types/bim';
import { CRDTOperation, BIMGrpcClient } from '../services/GrpcClient';
import { CRDTStateManager } from './CRDTStateManager';
import { OfflineDraftsManager, DraftOperation } from './OfflineDrafts';
import { NetworkDetector, NetworkStatus, ConnectionType } from './NetworkDetector';
import { WebTransportClient } from './WebTransportClient';

export interface SyncStatus {
  isOnline: boolean;
  connectionType: ConnectionType;
  pendingCount: number;
  isSyncing: boolean;
  lastSyncTime: number | null;
}

type SyncStatusCallback = (status: SyncStatus) => void;
type SceneChangeCallback = (scene: SceneGraph) => void;

export class SyncManager {
  private userId: string;
  private sceneId: string = '';
  private grpcClient: BIMGrpcClient;
  private webTransportClient: WebTransportClient;
  private crdtManager: CRDTStateManager;
  private offlineDrafts: OfflineDraftsManager;
  private networkDetector: NetworkDetector;
  private currentConnection: ConnectionType = 'gRPC-Web';
  private isSyncing: boolean = false;
  private syncInProgress: boolean = false;
  private lastSyncTime: number | null = null;
  private statusCallbacks: Set<SyncStatusCallback> = new Set();
  private sceneChangeCallbacks: Set<SceneChangeCallback> = new Set();
  private initialized: boolean = false;

  constructor(
    userId: string,
    grpcEndpoint: string,
    webTransportEndpoint: string
  ) {
    this.userId = userId;
    this.grpcClient = new BIMGrpcClient(grpcEndpoint, userId);
    this.webTransportClient = new WebTransportClient(webTransportEndpoint, userId);
    this.crdtManager = new CRDTStateManager(userId);
    this.offlineDrafts = new OfflineDraftsManager(userId);
    this.networkDetector = new NetworkDetector(grpcEndpoint, webTransportEndpoint);
  }

  async init(sceneId: string): Promise<void> {
    this.sceneId = sceneId;

    await this.offlineDrafts.init();
    await this.offlineDrafts.startSession(sceneId);

    this.crdtManager.setOnStateChange((scene) => {
      this.sceneChangeCallbacks.forEach(cb => cb(scene));
    });

    this.networkDetector.onStatusChange((status) => {
      this.handleNetworkStatusChange(status);
    });

    this.offlineDrafts.setOnSyncNeeded((count) => {
      this.notifyStatusCallbacks();
      if (count > 0 && this.networkDetector.getStatus().isOnline) {
        this.triggerSync();
      }
    });

    this.grpcClient.setOnOperationReceived((op) => {
      this.crdtManager.receiveRemoteOperation(op);
    });

    this.webTransportClient.setOnOperationReceived((op) => {
      this.crdtManager.receiveRemoteOperation(op);
    });

    this.webTransportClient.setOnConnectChange((connected) => {
      if (connected && this.currentConnection === 'WebTransport') {
        this.triggerSync();
      }
    });

    const snapshot = await this.offlineDrafts.loadSceneSnapshot(sceneId);
    if (snapshot) {
      try {
        const scene = JSON.parse(snapshot);
        this.crdtManager.setSceneGraph(scene);
      } catch (e) {
      }
    }

    this.networkDetector.start();
    this.initialized = true;

    this.notifyStatusCallbacks();
  }

  private handleNetworkStatusChange(status: NetworkStatus): void {
    const wasOnline = this.currentConnection !== 'Offline';
    const isNowOnline = status.isOnline;

    if (!wasOnline && isNowOnline) {
      console.log('[Sync] Network restored, initiating sync...');
      this.connectWithPreferredTransport(status.connectionType);
    } else if (wasOnline && !isNowOnline) {
      console.log('[Sync] Network lost, working offline');
      this.currentConnection = 'Offline';
    } else if (isNowOnline && status.connectionType !== this.currentConnection) {
      this.switchTransport(status.connectionType);
    }

    this.notifyStatusCallbacks();
  }

  private async connectWithPreferredTransport(type: ConnectionType): Promise<void> {
    if (type === 'WebTransport' && 'WebTransport' in window) {
      const success = await this.webTransportClient.connect(this.sceneId);
      if (success) {
        this.currentConnection = 'WebTransport';
      } else {
        this.currentConnection = 'gRPC-Web';
        this.grpcClient.startSyncStream(this.sceneId);
      }
    } else {
      this.currentConnection = 'gRPC-Web';
      this.grpcClient.startSyncStream(this.sceneId);
    }

    this.triggerSync();
  }

  private switchTransport(type: ConnectionType): void {
    console.log(`[Sync] Switching transport: ${this.currentConnection} -> ${type}`);
    
    if (type === 'WebTransport' && 'WebTransport' in window) {
      this.grpcClient.stopSyncStream();
      this.webTransportClient.connect(this.sceneId);
    } else {
      this.webTransportClient.disconnect();
      this.grpcClient.startSyncStream(this.sceneId);
    }
    
    this.currentConnection = type;
  }

  async joinSession(userName: string): Promise<SceneGraph | null> {
    try {
      const response = await this.grpcClient.joinSession(this.sceneId, userName);
      if (response.success) {
        this.crdtManager.setSceneGraph(response.scene);
        this.saveSceneSnapshot();
        return response.scene;
      }
    } catch (error) {
      const snapshot = await this.offlineDrafts.loadSceneSnapshot(this.sceneId);
      if (snapshot) {
        return JSON.parse(snapshot);
      }
    }
    return null;
  }

  async submitOperation(operation: CRDTOperation): Promise<void> {
    this.crdtManager.applyLocalOperation(operation);
    await this.offlineDrafts.addOperation(operation);
    this.saveSceneSnapshot();

    if (this.networkDetector.getStatus().isOnline) {
      this.sendOperation(operation);
    }
  }

  private async sendOperation(operation: CRDTOperation): Promise<void> {
    try {
      let success = false;

      if (this.currentConnection === 'WebTransport') {
        success = await this.webTransportClient.sendOperation(operation);
      } else if (this.currentConnection === 'gRPC-Web') {
        const response = await this.grpcClient.sendOperation(operation);
        success = response.applied;
      }

      if (success) {
        await this.offlineDrafts.markSynced([operation.id]);
      } else {
        await this.offlineDrafts.markFailed(operation.id, 'Send failed');
      }
    } catch (error) {
      await this.offlineDrafts.markFailed(operation.id, String(error));
    }
  }

  async triggerSync(): Promise<void> {
    if (this.syncInProgress) return;
    
    const pending = this.offlineDrafts.getPendingOperations();
    if (pending.length === 0) return;

    this.syncInProgress = true;
    this.isSyncing = true;
    this.notifyStatusCallbacks();

    try {
      const batchSize = 50;
      for (let i = 0; i < pending.length; i += batchSize) {
        const batch = pending.slice(i, i + batchSize);
        await this.syncBatch(batch);
      }

      this.lastSyncTime = Date.now();
    } catch (error) {
      console.error('[Sync] Batch sync failed:', error);
    } finally {
      this.syncInProgress = false;
      this.isSyncing = false;
      this.notifyStatusCallbacks();
    }
  }

  private async syncBatch(batch: DraftOperation[]): Promise<void> {
    const operations = batch.map(d => d.operation);
    
    try {
      let result;

      if (this.currentConnection === 'WebTransport') {
        result = await this.webTransportClient.sendBatchOperations(operations);
      } else {
        result = {
          success: true,
          appliedCount: operations.length,
          conflictCount: 0,
          newVersion: 0
        };
        
        for (const op of operations) {
          try {
            await this.grpcClient.sendOperation(op);
          } catch (e) {
            result.conflictCount++;
            result.appliedCount--;
          }
        }
      }

      if (result.success && result.appliedCount > 0) {
        const syncedIds = batch.slice(0, result.appliedCount).map(d => d.id);
        await this.offlineDrafts.markSynced(syncedIds);
      }

      if (result.conflictCount > 0) {
        console.log(`[Sync] ${result.conflictCount} conflicts during batch sync`);
      }

    } catch (error) {
      console.error('[Sync] Batch sync error:', error);
      throw error;
    }
  }

  private saveSceneSnapshot(): void {
    const scene = this.crdtManager.getSceneGraph();
    if (scene) {
      this.offlineDrafts.saveSceneSnapshot(JSON.stringify(scene));
    }
  }

  getSceneGraph(): SceneGraph | null {
    return this.crdtManager.getSceneGraph();
  }

  getStatus(): SyncStatus {
    return {
      isOnline: this.networkDetector.getStatus().isOnline,
      connectionType: this.currentConnection,
      pendingCount: this.offlineDrafts.getPendingCount(),
      isSyncing: this.isSyncing,
      lastSyncTime: this.lastSyncTime
    };
  }

  onStatusChange(callback: SyncStatusCallback): () => void {
    this.statusCallbacks.add(callback);
    return () => this.statusCallbacks.delete(callback);
  }

  onSceneChange(callback: SceneChangeCallback): () => void {
    this.sceneChangeCallbacks.add(callback);
    return () => this.sceneChangeCallbacks.delete(callback);
  }

  private notifyStatusCallbacks(): void {
    const status = this.getStatus();
    this.statusCallbacks.forEach(cb => cb(status));
  }

  async disconnect(): Promise<void> {
    this.networkDetector.stop();
    this.grpcClient.leaveSession();
    this.grpcClient.stopSyncStream();
    this.webTransportClient.disconnect();
    this.offlineDrafts.close();
    this.initialized = false;
  }

  isInitialized(): boolean {
    return this.initialized;
  }
}

export default SyncManager;
