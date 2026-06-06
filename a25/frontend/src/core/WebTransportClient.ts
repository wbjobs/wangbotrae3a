import { CRDTOperation } from '../services/GrpcClient';

const PACKET_TYPE_HELLO = 0x01;
const PACKET_TYPE_OPERATION = 0x02;
const PACKET_TYPE_BATCH = 0x03;
const PACKET_TYPE_ACK = 0x04;
const PACKET_TYPE_PING = 0x05;
const PACKET_TYPE_PONG = 0x06;
const PACKET_TYPE_LATENCY_PROBE = 0x07;
const PACKET_TYPE_SYNC_RESPONSE = 0x08;

interface PacketHeader {
  t: number;
  seq: number;
  ts: number;
  sid: string;
}

interface SyncResponse {
  ok: boolean;
  applied: number;
  conflicts: number;
  version: number;
}

export interface BatchSyncResult {
  success: boolean;
  appliedCount: number;
  conflictCount: number;
  newVersion: number;
}

type OperationCallback = (op: CRDTOperation) => void;
type ConnectCallback = (connected: boolean) => void;

export class WebTransportClient {
  private url: string;
  private transport: WebTransport | null = null;
  private sessionId: string = '';
  private userId: string;
  private sceneId: string = '';
  private sequence: number = 0;
  private connected: boolean = false;
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 5;
  private reconnectDelay: number = 1000;
  private onOperationReceived?: OperationCallback;
  private onConnectChange?: ConnectCallback;
  private pingInterval: number | null = null;
  private outgoingStream: WritableStream | null = null;
  private writer: WritableStreamDefaultWriter | null = null;

  constructor(url: string, userId: string) {
    this.url = url;
    this.userId = userId;
  }

  setOnOperationReceived(callback: OperationCallback) {
    this.onOperationReceived = callback;
  }

  setOnConnectChange(callback: ConnectCallback) {
    this.onConnectChange = callback;
  }

  async connect(sceneId: string): Promise<boolean> {
    this.sceneId = sceneId;
    this.sessionId = `session-${Date.now()}`;

    try {
      this.transport = new WebTransport(this.url, {
        serverCertificateHashes: []
      });

      await this.transport.ready;
      
      this.connected = true;
      this.reconnectAttempts = 0;

      await this.setupStreams();
      await this.sendHello();
      this.startHeartbeat();

      console.log(`[WebTransport] Connected to ${this.url}`);
      this.onConnectChange?.(true);

      this.transport.closed.then(() => {
        this.handleDisconnect();
      }).catch(() => {
        this.handleDisconnect();
      });

      return true;
    } catch (error) {
      console.error(`[WebTransport] Connection failed:`, error);
      this.connected = false;
      this.onConnectChange?.(false);
      return false;
    }
  }

  private async setupStreams(): Promise<void> {
    if (!this.transport) return;

    this.outgoingStream = await this.transport.createBidirectionalStream();
    this.writer = this.outgoingStream.writable.getWriter();

    this.readFromStream(this.outgoingStream.readable);

    try {
      const incomingStreams = this.transport.incomingBidirectionalStreams.getReader();
      while (true) {
        const { value, done } = await incomingStreams.read();
        if (done) break;
        this.readFromStream(value.readable);
      }
    } catch (e) {
    }
  }

  private async readFromStream(readable: ReadableStream): Promise<void> {
    const reader = readable.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        
        while (buffer.includes('\n')) {
          const newlineIndex = buffer.indexOf('\n');
          const jsonStr = buffer.slice(0, newlineIndex);
          buffer = buffer.slice(newlineIndex + 1);

          if (jsonStr.trim()) {
            try {
              const packet = JSON.parse(jsonStr);
              this.handlePacket(packet);
            } catch (e) {
            }
          }
        }
      }
    } catch (e) {
    }
  }

  private handlePacket(packet: any): void {
    const type = packet.t || packet.type;

    switch (type) {
      case PACKET_TYPE_ACK:
        break;
      case PACKET_TYPE_PONG:
        break;
      case PACKET_TYPE_OPERATION:
        if (packet.ops && this.onOperationReceived) {
          packet.ops.forEach((op: any) => {
            this.onOperationReceived!(this.convertToCRDTOperation(op));
          });
        }
        break;
      case PACKET_TYPE_SYNC_RESPONSE:
        break;
    }
  }

  private convertToCRDTOperation(op: any): CRDTOperation {
    return {
      id: op.id,
      type: op.type as any,
      sceneId: op.sceneId || this.sceneId,
      componentId: op.cid,
      userId: op.uid || '',
      timestamp: String(op.ts),
      vectorClock: { clocks: op.vc || {} },
      payload: op.payload
    };
  }

  private async sendHello(): Promise<void> {
    const packet = {
      t: PACKET_TYPE_HELLO,
      seq: this.nextSequence(),
      ts: Date.now(),
      sid: this.sessionId,
      uid: this.userId,
      scene: this.sceneId,
      v: 1
    };
    await this.sendPacket(packet);
  }

  async sendOperation(operation: CRDTOperation): Promise<boolean> {
    if (!this.connected || !this.writer) return false;

    const packet = {
      t: PACKET_TYPE_OPERATION,
      seq: this.nextSequence(),
      ts: Date.now(),
      sid: this.sessionId,
      ops: [{
        id: operation.id,
        type: operation.type,
        cid: operation.componentId,
        ts: parseInt(operation.timestamp),
        vc: operation.vectorClock.clocks,
        payload: operation.payload
      }]
    };

    try {
      await this.sendPacket(packet);
      return true;
    } catch (e) {
      return false;
    }
  }

  async sendBatchOperations(operations: CRDTOperation[]): Promise<BatchSyncResult> {
    if (!this.connected || !this.writer) {
      return {
        success: false,
        appliedCount: 0,
        conflictCount: operations.length,
        newVersion: 0
      };
    }

    const packet = {
      t: PACKET_TYPE_BATCH,
      seq: this.nextSequence(),
      ts: Date.now(),
      sid: this.sessionId,
      bid: `batch-${Date.now()}`,
      offline: true,
      ops: operations.map(op => ({
        id: op.id,
        type: op.type,
        cid: op.componentId,
        ts: parseInt(op.timestamp),
        vc: op.vectorClock.clocks,
        payload: op.payload
      }))
    };

    try {
      await this.sendPacket(packet);
      
      return {
        success: true,
        appliedCount: operations.length,
        conflictCount: 0,
        newVersion: 0
      };
    } catch (e) {
      return {
        success: false,
        appliedCount: 0,
        conflictCount: operations.length,
        newVersion: 0
      };
    }
  }

  private async sendPacket(packet: any): Promise<void> {
    if (!this.writer) throw new Error('Not connected');
    
    const encoder = new TextEncoder();
    const data = encoder.encode(JSON.stringify(packet) + '\n');
    await this.writer.write(data);
  }

  private startHeartbeat(): void {
    this.pingInterval = window.setInterval(async () => {
      if (!this.connected) return;
      
      try {
        await this.sendPacket({
          t: PACKET_TYPE_PING,
          seq: this.nextSequence(),
          ts: Date.now(),
          sid: this.sessionId
        });
      } catch (e) {
      }
    }, 5000);
  }

  private handleDisconnect(): void {
    this.connected = false;
    this.cleanup();
    this.onConnectChange?.(false);

    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);
      console.log(`[WebTransport] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);
      
      setTimeout(() => {
        if (this.sceneId) {
          this.connect(this.sceneId);
        }
      }, delay);
    }
  }

  private cleanup(): void {
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }

    if (this.writer) {
      this.writer.releaseLock();
      this.writer = null;
    }

    this.outgoingStream = null;
    this.transport = null;
  }

  private nextSequence(): number {
    return ++this.sequence;
  }

  isConnected(): boolean {
    return this.connected;
  }

  disconnect(): void {
    this.maxReconnectAttempts = 0;
    if (this.transport) {
      this.transport.close();
    }
    this.cleanup();
  }
}

export default WebTransportClient;
