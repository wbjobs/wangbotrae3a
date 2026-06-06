import { CRDTOperation } from '../services/GrpcClient';

export interface DraftOperation {
  id: string;
  operation: CRDTOperation;
  timestamp: number;
  synced: boolean;
  syncAttempts: number;
  error?: string;
}

export interface DraftSession {
  sceneId: string;
  userId: string;
  operations: DraftOperation[];
  lastModified: number;
  sceneSnapshot?: string;
}

const DB_NAME = 'BIMOfflineDrafts';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_OPERATIONS = 'operations';

export class OfflineDraftsManager {
  private db: IDBDatabase | null = null;
  private userId: string;
  private currentSceneId: string = '';
  private pendingOperations: Map<string, DraftOperation> = new Map();
  private onSyncNeeded?: (count: number) => void;
  private isOnline: boolean = true;

  constructor(userId: string) {
    this.userId = userId;
  }

  setOnSyncNeeded(callback: (count: number) => void) {
    this.onSyncNeeded = callback;
  }

  setOnlineStatus(online: boolean) {
    this.isOnline = online;
  }

  async init(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          const sessionStore = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
          sessionStore.createIndex('sceneId', 'sceneId', { unique: false });
          sessionStore.createIndex('userId', 'userId', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_OPERATIONS)) {
          const opStore = db.createObjectStore(STORE_OPERATIONS, { keyPath: 'id' });
          opStore.createIndex('sessionId', 'sessionId', { unique: false });
          opStore.createIndex('synced', 'synced', { unique: false });
          opStore.createIndex('timestamp', 'timestamp', { unique: false });
        }
      };
    });
  }

  async startSession(sceneId: string): Promise<void> {
    this.currentSceneId = sceneId;
    await this.loadPendingOperations(sceneId);
  }

  private async loadPendingOperations(sceneId: string): Promise<void> {
    if (!this.db) return;

    const sessionId = this.getSessionId(sceneId);
    const tx = this.db.transaction(STORE_OPERATIONS, 'readonly');
    const store = tx.objectStore(STORE_OPERATIONS);
    const index = store.index('sessionId');

    return new Promise((resolve) => {
      const request = index.getAll(sessionId);
      request.onsuccess = () => {
        const ops = request.result as DraftOperation[];
        ops.filter(op => !op.synced).forEach(op => {
          this.pendingOperations.set(op.id, op);
        });
        this.notifySyncNeeded();
        resolve();
      };
      request.onerror = () => resolve();
    });
  }

  async addOperation(operation: CRDTOperation): Promise<void> {
    const draftOp: DraftOperation = {
      id: operation.id,
      operation,
      timestamp: Date.now(),
      synced: false,
      syncAttempts: 0
    };

    this.pendingOperations.set(operation.id, draftOp);

    if (this.db) {
      await this.saveOperation(draftOp);
    }

    this.notifySyncNeeded();
  }

  private async saveOperation(op: DraftOperation): Promise<void> {
    if (!this.db) return;

    const sessionId = this.getSessionId(this.currentSceneId);
    const opWithSession = {
      ...op,
      sessionId,
      sceneId: this.currentSceneId,
      userId: this.userId
    };

    const tx = this.db.transaction(STORE_OPERATIONS, 'readwrite');
    const store = tx.objectStore(STORE_OPERATIONS);
    store.put(opWithSession);

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async markSynced(operationIds: string[]): Promise<void> {
    for (const id of operationIds) {
      const op = this.pendingOperations.get(id);
      if (op) {
        op.synced = true;
        await this.saveOperation(op);
        this.pendingOperations.delete(id);
      }
    }
    this.notifySyncNeeded();
  }

  async markFailed(operationId: string, error: string): Promise<void> {
    const op = this.pendingOperations.get(operationId);
    if (op) {
      op.syncAttempts++;
      op.error = error;
      await this.saveOperation(op);
    }
  }

  getPendingOperations(): DraftOperation[] {
    return Array.from(this.pendingOperations.values())
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  getPendingCount(): number {
    return this.pendingOperations.size;
  }

  async saveSceneSnapshot(sceneData: string): Promise<void> {
    if (!this.db) return;

    const sessionId = this.getSessionId(this.currentSceneId);
    const tx = this.db.transaction(STORE_SESSIONS, 'readwrite');
    const store = tx.objectStore(STORE_SESSIONS);

    store.put({
      id: sessionId,
      sceneId: this.currentSceneId,
      userId: this.userId,
      lastModified: Date.now(),
      sceneSnapshot: sceneData
    });

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async loadSceneSnapshot(sceneId: string): Promise<string | null> {
    if (!this.db) return null;

    const sessionId = this.getSessionId(sceneId);
    const tx = this.db.transaction(STORE_SESSIONS, 'readonly');
    const store = tx.objectStore(STORE_SESSIONS);

    return new Promise((resolve) => {
      const request = store.get(sessionId);
      request.onsuccess = () => {
        const session = request.result;
        resolve(session?.sceneSnapshot || null);
      };
      request.onerror = () => resolve(null);
    });
  }

  async clearSyncedOperations(): Promise<void> {
    if (!this.db) return;

    const tx = this.db.transaction(STORE_OPERATIONS, 'readwrite');
    const store = tx.objectStore(STORE_OPERATIONS);
    const index = store.index('synced');

    return new Promise((resolve) => {
      const request = index.openCursor(IDBKeyRange.only(true));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        } else {
          resolve();
        }
      };
      request.onerror = () => resolve();
    });
  }

  async clearAll(): Promise<void> {
    if (!this.db) return;

    const tx1 = this.db.transaction(STORE_OPERATIONS, 'readwrite');
    tx1.objectStore(STORE_OPERATIONS).clear();

    const tx2 = this.db.transaction(STORE_SESSIONS, 'readwrite');
    tx2.objectStore(STORE_SESSIONS).clear();

    this.pendingOperations.clear();
    this.notifySyncNeeded();
  }

  private getSessionId(sceneId: string): string {
    return `${this.userId}-${sceneId}`;
  }

  private notifySyncNeeded() {
    if (this.onSyncNeeded) {
      this.onSyncNeeded(this.pendingOperations.size);
    }
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

export default OfflineDraftsManager;
