import * as http from 'http';
import * as express from 'express';
import * as cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import { RTCPeerConnection, RTCSessionDescription, RTCDataChannel } from 'wrtc';
import { ClientConnection } from './ClientConnection';
import { ServerConfig, DEFAULT_CONFIG } from './types';

export class WebRTCServer {
  private config: ServerConfig;
  private app: express.Express;
  private server: http.Server;
  private wss: WebSocketServer;
  private clients: Map<string, ClientConnection> = new Map();
  private onClientConnected: ((client: ClientConnection) => void) | null = null;

  constructor(config: Partial<ServerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.app = express();
    this.app.use(cors());
    this.app.use(express.json());
    this.server = http.createServer(this.app);
    this.wss = new WebSocketServer({ server: this.server });
  }

  public start(): Promise<void> {
    return new Promise((resolve) => {
      this.wss.on('connection', (ws: WebSocket, req) => {
        this.handleSignalingConnection(ws, req);
      });

      this.server.listen(this.config.websocketPort, () => {
        console.log(`WebSocket signaling server listening on port ${this.config.websocketPort}`);
        resolve();
      });
    });
  }

  private handleSignalingConnection(ws: WebSocket, req: http.IncomingMessage): void {
    const clientId = this.generateClientId();
    console.log(`New signaling connection: ${clientId}`);

    if (this.clients.size >= this.config.maxClients) {
      ws.send(JSON.stringify({
        type: 'error',
        message: 'Maximum number of clients reached'
      }));
      ws.close();
      return;
    }

    const client = new ClientConnection(clientId, ws, this.config);
    this.clients.set(clientId, client);

    client.on('close', () => {
      this.clients.delete(clientId);
      console.log(`Client disconnected: ${clientId}`);
    });

    if (this.onClientConnected) {
      this.onClientConnected(client);
    }
  }

  public setOnClientConnected(callback: (client: ClientConnection) => void): void {
    this.onClientConnected = callback;
  }

  public getClients(): Map<string, ClientConnection> {
    return this.clients;
  }

  public getClient(clientId: string): ClientConnection | undefined {
    return this.clients.get(clientId);
  }

  public getClientCount(): number {
    return this.clients.size;
  }

  private generateClientId(): string {
    return `client_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  public broadcastFrame(compressedFrame: any): void {
    this.clients.forEach((client) => {
      if (client.isReady()) {
        client.sendFrame(compressedFrame);
      }
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.clients.forEach((client) => client.close());
      this.clients.clear();
      this.wss.close((err) => {
        if (err) reject(err);
        this.server.close((err2) => {
          if (err2) reject(err2);
          resolve();
        });
      });
    });
  }
}
