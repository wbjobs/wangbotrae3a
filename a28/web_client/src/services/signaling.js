import { v4 as uuidv4 } from 'uuid';

export class SignalingService {
  constructor() {
    this.ws = null;
    this.clientId = uuidv4();
    this.requestId = 0;
    this.pendingRequests = new Map();
    this.eventListeners = new Map();
    this.reconnectInterval = null;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.isManualClose = false;
  }

  async connect(url = '/signaling') {
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }

      this.isManualClose = false;
      const wsUrl = `${url}?client_id=${this.clientId}`;

      try {
        this.ws = new WebSocket(wsUrl);
      } catch (err) {
        reject(err);
        return;
      }

      this.ws.onopen = () => {
        console.log('[Signaling] Connected to signaling server');
        this.reconnectAttempts = 0;
        this.send('register', { client_id: this.clientId })
          .then(() => resolve())
          .catch(reject);
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          this.handleMessage(message);
        } catch (err) {
          console.error('[Signaling] Error parsing message:', err);
        }
      };

      this.ws.onerror = (error) => {
        console.error('[Signaling] WebSocket error:', error);
        reject(error);
      };

      this.ws.onclose = (event) => {
        console.log(`[Signaling] Disconnected. Code: ${event.code}, Reason: ${event.reason}`);
        this.scheduleReconnect();
      };
    });
  }

  scheduleReconnect() {
    if (this.isManualClose || this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.emit('connection_lost');
      return;
    }

    this.reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts - 1), 10000);

    console.log(`[Signaling] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);

    this.reconnectInterval = setTimeout(() => {
      this.connect().catch(() => {
        this.scheduleReconnect();
      });
    }, delay);
  }

  handleMessage(message) {
    const { type, success, payload, error } = message;

    if (message.requestId !== undefined) {
      const pending = this.pendingRequests.get(message.requestId);
      if (pending) {
        this.pendingRequests.delete(message.requestId);
        if (success) {
          pending.resolve(payload);
        } else {
          pending.reject(new Error(error || `Request ${type} failed`));
        }
      }
      return;
    }

    this.emit(type, payload);
  }

  send(type, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Not connected to signaling server'));
        return;
      }

      const requestId = ++this.requestId;
      const message = JSON.stringify({
        type,
        payload,
        requestId,
      });

      this.pendingRequests.set(requestId, { resolve, reject, type });
      this.ws.send(message);

      setTimeout(() => {
        if (this.pendingRequests.has(requestId)) {
          this.pendingRequests.delete(requestId);
          reject(new Error(`Request ${type} timed out`));
        }
      }, 10000);
    });
  }

  sendTwistCommand(linearX, angularZ) {
    return this.send('twist_command', {
      linear_x: linearX,
      linear_y: 0,
      linear_z: 0,
      angular_x: 0,
      angular_y: 0,
      angular_z: angularZ,
    });
  }

  sendEmergencyStop(robotId) {
    return this.send('emergency_stop', { robot_id: robotId });
  }

  sendEmergencyStopRelease(robotId) {
    return this.send('release_stop', { robot_id: robotId });
  }

  sendBinary(data) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(data);
    return true;
  }

  on(event, callback) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.delete(callback);
    }
  }

  emit(event, data) {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      for (const callback of listeners) {
        try {
          callback(data);
        } catch (err) {
          console.error(`[Signaling] Error in ${event} listener:`, err);
        }
      }
    }
  }

  close() {
    this.isManualClose = true;
    if (this.reconnectInterval) {
      clearTimeout(this.reconnectInterval);
      this.reconnectInterval = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.pendingRequests.clear();
  }

  isConnected() {
    return this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  getClientId() {
    return this.clientId;
  }
}

export const signalingService = new SignalingService();
