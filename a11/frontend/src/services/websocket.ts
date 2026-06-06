import type { DataPoint, ReplayStatus, WebSocketMessage } from '../types';

const WS_BASE_URL = 'ws://localhost:8080/ws/realtime';

type DataCallback = (data: DataPoint) => void;
type ReplayStatusCallback = (status: ReplayStatus) => void;
type StatusCallback = (status: 'connecting' | 'connected' | 'disconnected' | 'error') => void;
type ErrorCallback = (error: Event) => void;

class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 3000;
  private dataCallbacks: Set<DataCallback> = new Set();
  private replayCallbacks: Set<ReplayStatusCallback> = new Set();
  private statusCallbacks: Set<StatusCallback> = new Set();
  private errorCallbacks: Set<ErrorCallback> = new Set();
  private status: 'connecting' | 'connected' | 'disconnected' | 'error' = 'disconnected';

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.updateStatus('connecting');

    try {
      this.ws = new WebSocket(WS_BASE_URL);

      this.ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.updateStatus('connected');
      };

      this.ws.onmessage = (event: MessageEvent<string>) => {
        try {
          const message: WebSocketMessage = JSON.parse(event.data);
          if (message.type === 'data') {
            const dataPoint = message.payload as DataPoint;
            this.dataCallbacks.forEach((callback) => callback(dataPoint));
          } else if (message.type === 'replay_status') {
            const replayStatus = message.payload as ReplayStatus;
            this.replayCallbacks.forEach((callback) => callback(replayStatus));
          }
        } catch (error) {
          console.error('Failed to parse WebSocket message:', error);
        }
      };

      this.ws.onerror = (error: Event) => {
        this.updateStatus('error');
        this.errorCallbacks.forEach((callback) => callback(error));
      };

      this.ws.onclose = () => {
        this.updateStatus('disconnected');
        this.tryReconnect();
      };
    } catch (error) {
      console.error('Failed to create WebSocket connection:', error);
      this.updateStatus('error');
      this.tryReconnect();
    }
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.reconnectAttempts = 0;
    this.updateStatus('disconnected');
  }

  private tryReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Max reconnect attempts reached');
      return;
    }

    this.reconnectAttempts++;
    setTimeout(() => {
      if (this.status === 'disconnected' || this.status === 'error') {
        this.connect();
      }
    }, this.reconnectDelay);
  }

  private updateStatus(status: 'connecting' | 'connected' | 'disconnected' | 'error'): void {
    this.status = status;
    this.statusCallbacks.forEach((callback) => callback(status));
  }

  onData(callback: DataCallback): () => void {
    this.dataCallbacks.add(callback);
    return () => {
      this.dataCallbacks.delete(callback);
    };
  }

  onReplayStatus(callback: ReplayStatusCallback): () => void {
    this.replayCallbacks.add(callback);
    return () => {
      this.replayCallbacks.delete(callback);
    };
  }

  onStatusChange(callback: StatusCallback): () => void {
    this.statusCallbacks.add(callback);
    return () => {
      this.statusCallbacks.delete(callback);
    };
  }

  onError(callback: ErrorCallback): () => void {
    this.errorCallbacks.add(callback);
    return () => {
      this.errorCallbacks.delete(callback);
    };
  }

  getStatus(): 'connecting' | 'connected' | 'disconnected' | 'error' {
    return this.status;
  }
}

export const websocketService = new WebSocketService();

export default websocketService;
