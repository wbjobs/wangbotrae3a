import { PointCloudReader } from './PointCloudReader';
import { PointCloudCompressor } from './PointCloudCompressor';
import { WebRTCServer } from './WebRTCServer';
import { ClientConnection } from './ClientConnection';
import { AdaptiveBitrateController } from './AdaptiveBitrateController';
import { ServerConfig, CompressedFrame } from './types';

export class FrameScheduler {
  private config: ServerConfig;
  private reader: PointCloudReader;
  private compressor: PointCloudCompressor;
  private webrtcServer: WebRTCServer;
  private abrController: AdaptiveBitrateController;
  private isRunning: boolean = false;
  private frameIntervalId: NodeJS.Timeout | null = null;
  private baseIntervalMs: number;
  private statsIntervalId: NodeJS.Timeout | null = null;
  private frameCount: number = 0;
  private lastStatsTime: number = Date.now();
  private compressedFrameCache: Map<number, CompressedFrame> = new Map();
  private maxCacheSize: number = 5;

  constructor(
    config: ServerConfig,
    reader: PointCloudReader,
    compressor: PointCloudCompressor,
    webrtcServer: WebRTCServer,
    abrController: AdaptiveBitrateController
  ) {
    this.config = config;
    this.reader = reader;
    this.compressor = compressor;
    this.webrtcServer = webrtcServer;
    this.abrController = abrController;
    this.baseIntervalMs = 1000 / this.config.targetFps;
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    this.webrtcServer.setOnClientConnected((client: ClientConnection) => {
      this.abrController.registerClient(client);
    });

    this.abrController.start();
    this.scheduleNextFrame();
    this.startStatsReporting();
  }

  private scheduleNextFrame(): void {
    if (!this.isRunning) return;

    this.processFrame();
    this.frameIntervalId = setTimeout(() => {
      this.scheduleNextFrame();
    }, this.baseIntervalMs);
  }

  private async processFrame(): Promise<void> {
    try {
      const frameIndex = this.reader.getCurrentFrameIndex();
      let compressedFrame = this.compressedFrameCache.get(frameIndex);

      if (!compressedFrame) {
        const frame = this.reader.getNextFrame();
        compressedFrame = await this.compressor.compressAsync(frame);
        this.compressedFrameCache.set(compressedFrame.frameIndex, compressedFrame);
        
        if (this.compressedFrameCache.size > this.maxCacheSize) {
          const oldestKey = Array.from(this.compressedFrameCache.keys())[0];
          this.compressedFrameCache.delete(oldestKey);
        }
      }

      this.broadcastFrame(compressedFrame);
      this.frameCount++;
    } catch (err) {
      console.error('Error processing frame:', err);
    }
  }

  private broadcastFrame(compressedFrame: CompressedFrame): void {
    const clients = this.webrtcServer.getClients();
    let sentCount = 0;

    clients.forEach((client) => {
      if (client.isReady()) {
        const sent = client.sendFrame(compressedFrame);
        if (sent) sentCount++;
      }
    });

    if (sentCount > 0 && this.frameCount % 60 === 0) {
      const ratio = compressedFrame.originalSize > 0 
        ? (compressedFrame.compressedSize / compressedFrame.originalSize * 100).toFixed(1)
        : 'N/A';
      console.log(
        `Frame ${compressedFrame.frameIndex}: ` +
        `${compressedFrame.pointCount.toLocaleString()} points, ` +
        `${(compressedFrame.originalSize / 1024 / 1024).toFixed(2)} MB -> ` +
        `${(compressedFrame.compressedSize / 1024 / 1024).toFixed(2)} MB (${ratio}%)`
      );
    }
  }

  private startStatsReporting(): void {
    this.statsIntervalId = setInterval(() => {
      const now = Date.now();
      const elapsed = (now - this.lastStatsTime) / 1000;
      const fps = elapsed > 0 ? this.frameCount / elapsed : 0;

      if (this.webrtcServer.getClientCount() > 0) {
        console.log(`=== Server Stats ===`);
        console.log(`Capture FPS: ${fps.toFixed(1)}`);
        console.log(`Connected clients: ${this.webrtcServer.getClientCount()}`);
        
        this.webrtcServer.getClients().forEach((client) => {
          const stats = client.getStats();
          const state = this.abrController.getClientState(client.getClientId());
          console.log(`  ${client.getClientId()}: ` +
            `send=${client.getSendFps().toFixed(1)}fps, ` +
            `render=${stats.renderFps.toFixed(1)}fps, ` +
            `target=${state?.targetFps.toFixed(1) || 'N/A'}fps, ` +
            `latency=${stats.averageLatency.toFixed(0)}ms`
          );
        });
        console.log(`====================`);
      }

      this.frameCount = 0;
      this.lastStatsTime = now;
    }, 5000);
  }

  public stop(): void {
    this.isRunning = false;
    if (this.frameIntervalId) {
      clearTimeout(this.frameIntervalId);
      this.frameIntervalId = null;
    }
    if (this.statsIntervalId) {
      clearInterval(this.statsIntervalId);
      this.statsIntervalId = null;
    }
    this.abrController.stop();
    this.compressedFrameCache.clear();
  }
}
