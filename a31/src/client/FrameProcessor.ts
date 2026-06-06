import { EventEmitter } from 'events';
import { WasmProcessor, ProcessResult } from './WasmProcessor';
import { WebRTCClient } from './WebRTCClient';
import { PointCloudFrame, ClientConfig, RenderStats } from './types';

export class FrameProcessor extends EventEmitter {
  private config: ClientConfig;
  private wasmProcessor: WasmProcessor;
  private webrtcClient: WebRTCClient;
  private isProcessing: boolean = false;
  private lastRenderTimes: number[] = [];
  private stats: RenderStats = {
    renderFps: 0,
    decodeTime: 0,
    decompressTime: 0,
    downsampleTime: 0,
    totalProcessTime: 0,
    pointCount: 0,
  };
  private statsTimer: number | null = null;

  constructor(
    config: ClientConfig,
    wasmProcessor: WasmProcessor,
    webrtcClient: WebRTCClient
  ) {
    super();
    this.config = config;
    this.wasmProcessor = wasmProcessor;
    this.webrtcClient = webrtcClient;
  }

  public start(): void {
    this.isProcessing = true;
    this.processLoop();
    this.startStatsReporting();
  }

  public stop(): void {
    this.isProcessing = false;
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
  }

  private async processLoop(): Promise<void> {
    while (this.isProcessing) {
      const compressedFrame = this.webrtcClient.getNextFrame();
      
      if (!compressedFrame) {
        await this.sleep(5);
        continue;
      }

      try {
        const result = await this.wasmProcessor.processFrame(compressedFrame, this.config);
        this.updateStats(result);
        this.emit('frameReady', result.frame, result.timings);
      } catch (err) {
        console.error('Error processing frame:', err);
      }
    }
  }

  private updateStats(result: ProcessResult): void {
    const now = performance.now();
    this.lastRenderTimes.push(now);
    
    while (this.lastRenderTimes.length > 60) {
      this.lastRenderTimes.shift();
    }

    if (this.lastRenderTimes.length >= 2) {
      const timespan = this.lastRenderTimes[this.lastRenderTimes.length - 1] - this.lastRenderTimes[0];
      this.stats.renderFps = (this.lastRenderTimes.length - 1) * 1000 / timespan;
    }

    this.stats.decompressTime = this.stats.decompressTime > 0
      ? this.stats.decompressTime * 0.9 + result.timings.decompressTime * 0.1
      : result.timings.decompressTime;
    
    this.stats.downsampleTime = this.stats.downsampleTime > 0
      ? this.stats.downsampleTime * 0.9 + result.timings.downsampleTime * 0.1
      : result.timings.downsampleTime;
    
    this.stats.totalProcessTime = this.stats.totalProcessTime > 0
      ? this.stats.totalProcessTime * 0.9 + result.timings.totalProcessTime * 0.1
      : result.timings.totalProcessTime;
    
    this.stats.pointCount = result.frame.pointCount;
  }

  private startStatsReporting(): void {
    this.statsTimer = window.setInterval(() => {
      const reportStats = {
        renderFps: this.stats.renderFps,
        receivedFps: this.webrtcClient.getReceivedFps(),
        averageLatency: this.webrtcClient.getAverageLatency(),
        bufferSize: this.webrtcClient.getFrameBufferSize(),
      };
      
      this.webrtcClient.sendStats(reportStats);
      this.emit('stats', this.getStats());
    }, this.config.statsReportInterval);
  }

  public getStats(): RenderStats & { bufferSize: number; latency: number; receivedFps: number } {
    return {
      ...this.stats,
      bufferSize: this.webrtcClient.getFrameBufferSize(),
      latency: this.webrtcClient.getAverageLatency(),
      receivedFps: this.webrtcClient.getReceivedFps(),
    };
  }

  public setConfig(config: Partial<ClientConfig>): void {
    this.config = { ...this.config, ...config };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  public close(): void {
    this.stop();
    this.removeAllListeners();
  }
}
