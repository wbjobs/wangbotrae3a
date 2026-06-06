import { ClientConnection } from './ClientConnection';
import { ClientStats, ServerConfig } from './types';

interface ClientTargetFps {
  currentFps: number;
  targetFps: number;
  lastUpdateTime: number;
  history: { fps: number; timestamp: number }[];
}

export class AdaptiveBitrateController {
  private config: ServerConfig;
  private clientStates: Map<string, ClientTargetFps> = new Map();
  private updateIntervalMs: number = 1000;
  private timer: NodeJS.Timeout | null = null;

  constructor(config: ServerConfig) {
    this.config = config;
  }

  public start(): void {
    this.timer = setInterval(() => {
      this.adjustAllClients();
    }, this.updateIntervalMs);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public registerClient(client: ClientConnection): void {
    this.clientStates.set(client.getClientId(), {
      currentFps: this.config.targetFps,
      targetFps: this.config.targetFps,
      lastUpdateTime: Date.now(),
      history: [],
    });
    client.on('stats', (stats: ClientStats) => {
      this.updateClientStats(client, stats);
    });
  }

  public unregisterClient(clientId: string): void {
    this.clientStates.delete(clientId);
  }

  private updateClientStats(client: ClientConnection, stats: ClientStats): void {
    const state = this.clientStates.get(client.getClientId());
    if (!state) return;

    state.history.push({
      fps: stats.renderFps,
      timestamp: Date.now(),
    });

    while (state.history.length > 30) {
      state.history.shift();
    }
  }

  private adjustAllClients(): void {
    this.clientStates.forEach((state, clientId) => {
      const client = this.getClientById(clientId);
      if (!client) return;
      this.adjustClientBitrate(client, state);
    });
  }

  private adjustClientBitrate(client: ClientConnection, state: ClientTargetFps): void {
    const stats = client.getStats();
    const now = Date.now();

    if (now - state.lastUpdateTime < 2000) {
      return;
    }

    const avgRenderFps = this.calculateAverageFps(state);
    const sendFps = client.getSendFps();

    let newTargetFps = state.targetFps;

    if (avgRenderFps < state.targetFps * 0.8) {
      newTargetFps = Math.max(this.config.minFps, state.targetFps * 0.8);
      console.log(`Reducing FPS for ${client.getClientId()}: ${state.targetFps} -> ${newTargetFps} (render: ${avgRenderFps.toFixed(1)})`);
    } else if (avgRenderFps > state.targetFps * 1.1 && state.targetFps < this.config.maxFps) {
      newTargetFps = Math.min(this.config.maxFps, state.targetFps * 1.1);
      console.log(`Increasing FPS for ${client.getClientId()}: ${state.targetFps} -> ${newTargetFps} (render: ${avgRenderFps.toFixed(1)})`);
    }

    if (stats.bufferSize > 5) {
      newTargetFps = Math.max(this.config.minFps, newTargetFps * 0.9);
    } else if (stats.bufferSize < 1) {
      newTargetFps = Math.min(this.config.maxFps, newTargetFps * 1.05);
    }

    if (stats.averageLatency > 200) {
      newTargetFps = Math.max(this.config.minFps, newTargetFps * 0.85);
    }

    if (newTargetFps !== state.targetFps) {
      state.targetFps = newTargetFps;
      state.lastUpdateTime = now;
      client.setTargetFps(newTargetFps);
    }

    state.currentFps = sendFps;
  }

  private calculateAverageFps(state: ClientTargetFps): number {
    if (state.history.length === 0) return this.config.targetFps;

    const recentHistory = state.history.filter(
      h => Date.now() - h.timestamp < 3000
    );

    if (recentHistory.length === 0) return this.config.targetFps;

    const sum = recentHistory.reduce((acc, h) => acc + h.fps, 0);
    return sum / recentHistory.length;
  }

  private getClientById(clientId: string): ClientConnection | null {
    const globalClients = (global as any).clients;
    if (globalClients && globalClients instanceof Map) {
      return globalClients.get(clientId) || null;
    }
    return null;
  }

  public getClientState(clientId: string): ClientTargetFps | undefined {
    return this.clientStates.get(clientId);
  }

  public getAllStates(): Map<string, ClientTargetFps> {
    return new Map(this.clientStates);
  }
}
