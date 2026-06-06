import './style.css';
import { EventEmitter } from 'events';
import { WebRTCClient } from './WebRTCClient';
import { WasmProcessor } from './WasmProcessor';
import { FrameProcessor } from './FrameProcessor';
import { PointCloudRenderer } from './PointCloudRenderer';
import { ClientConfig, DEFAULT_CLIENT_CONFIG, PointCloudFrame } from './types';
import { ProcessTimings } from './WasmProcessor';

class PointCloudStreamingApp extends EventEmitter {
  private config: ClientConfig;
  private webrtcClient: WebRTCClient | null = null;
  private wasmProcessor: WasmProcessor | null = null;
  private frameProcessor: FrameProcessor | null = null;
  private renderer: PointCloudRenderer | null = null;
  private isInitialized: boolean = false;
  private isStreaming: boolean = false;
  private statsPanel: HTMLElement | null = null;
  private statusElement: HTMLElement | null = null;
  private firstFrame: boolean = true;

  constructor(config: Partial<ClientConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CLIENT_CONFIG, ...config };
  }

  public async init(): Promise<void> {
    if (this.isInitialized) return;

    console.log('Initializing Point Cloud Streaming App...');
    
    this.setupUI();
    
    this.updateStatus('Initializing WASM processor...');
    this.wasmProcessor = new WasmProcessor();
    await this.wasmProcessor.init();
    
    this.updateStatus('Initializing renderer...');
    this.renderer = new PointCloudRenderer({
      containerId: 'canvas-container',
      pointSize: 0.008,
      showAxes: true,
    });
    
    this.updateStatus('Connecting to server...');
    this.webrtcClient = new WebRTCClient(this.config);
    
    this.webrtcClient.on('connected', () => {
      this.updateStatus('Connected! Waiting for data...');
      this.updateConnectionStatus(true);
    });
    
    this.webrtcClient.on('disconnected', () => {
      this.updateStatus('Disconnected');
      this.updateConnectionStatus(false);
      this.isStreaming = false;
    });
    
    this.webrtcClient.on('error', (err: Error) => {
      this.updateStatus(`Error: ${err.message}`);
      console.error('WebRTC error:', err);
    });
    
    this.frameProcessor = new FrameProcessor(
      this.config,
      this.wasmProcessor,
      this.webrtcClient
    );
    
    this.frameProcessor.on('frameReady', (frame: PointCloudFrame, timings: ProcessTimings) => {
      this.handleFrame(frame, timings);
    });
    
    this.frameProcessor.on('stats', (stats: any) => {
      this.updateStatsPanel(stats);
    });
    
    try {
      await this.webrtcClient.connect();
      this.isStreaming = true;
      this.frameProcessor.start();
    } catch (err) {
      console.error('Failed to connect:', err);
      this.updateStatus('Failed to connect. Retrying...');
    }
    
    this.isInitialized = true;
    console.log('Point Cloud Streaming App initialized');
  }

  private setupUI(): void {
    this.statsPanel = document.getElementById('stats-panel');
    this.statusElement = document.getElementById('connection-status');
    
    const connectBtn = document.getElementById('connect-btn');
    const disconnectBtn = document.getElementById('disconnect-btn');
    const resetCameraBtn = document.getElementById('reset-camera-btn');
    const autoRotateCheckbox = document.getElementById('auto-rotate') as HTMLInputElement;
    const pointSizeSlider = document.getElementById('point-size') as HTMLInputElement;
    const targetPointsSlider = document.getElementById('target-points') as HTMLInputElement;
    const downsampleSelect = document.getElementById('downsample-method') as HTMLSelectElement;
    
    if (connectBtn) {
      connectBtn.addEventListener('click', () => this.connect());
    }
    
    if (disconnectBtn) {
      disconnectBtn.addEventListener('click', () => this.disconnect());
    }
    
    if (resetCameraBtn) {
      resetCameraBtn.addEventListener('click', () => this.renderer?.resetCamera());
    }
    
    if (autoRotateCheckbox) {
      autoRotateCheckbox.addEventListener('change', (e) => {
        this.renderer?.setAutoRotate((e.target as HTMLInputElement).checked);
      });
    }
    
    if (pointSizeSlider) {
      pointSizeSlider.addEventListener('input', (e) => {
        const value = parseFloat((e.target as HTMLInputElement).value);
        this.renderer?.setPointSize(value / 1000);
        const label = document.getElementById('point-size-value');
        if (label) label.textContent = (value / 1000).toFixed(3);
      });
    }
    
    if (targetPointsSlider) {
      targetPointsSlider.addEventListener('input', (e) => {
        const value = parseInt((e.target as HTMLInputElement).value, 10);
        this.config.targetPointCount = value;
        this.frameProcessor?.setConfig({ targetPointCount: value });
        const label = document.getElementById('target-points-value');
        if (label) label.textContent = value.toLocaleString();
      });
    }
    
    if (downsampleSelect) {
      downsampleSelect.addEventListener('change', (e) => {
        const method = (e.target as HTMLSelectElement).value as any;
        this.config.downsampleMethod = method;
        this.frameProcessor?.setConfig({ downsampleMethod: method });
      });
    }
  }

  private updateStatus(status: string): void {
    if (this.statusElement) {
      this.statusElement.textContent = status;
    }
  }

  private updateConnectionStatus(connected: boolean): void {
    const statusDot = document.getElementById('status-dot');
    if (statusDot) {
      statusDot.className = `status-dot ${connected ? 'connected' : 'disconnected'}`;
    }
  }

  private handleFrame(frame: PointCloudFrame, timings: ProcessTimings): void {
    if (!this.renderer) return;
    
    this.renderer.updateFrame(frame);
    
    if (this.firstFrame && this.wasmProcessor) {
      this.firstFrame = false;
      const bbox = this.wasmProcessor.calculateBoundingBox(frame.data, frame.pointCount);
      this.renderer.updateBoundingBox(bbox.min, bbox.max);
      this.renderer.fitCameraToPointCloud();
      this.updateStatus('Streaming...');
    }
  }

  private updateStatsPanel(stats: any): void {
    if (!this.statsPanel) return;
    
    document.getElementById('stat-render-fps')!.textContent = stats.renderFps.toFixed(1);
    document.getElementById('stat-received-fps')!.textContent = stats.receivedFps.toFixed(1);
    document.getElementById('stat-points')!.textContent = stats.pointCount.toLocaleString();
    document.getElementById('stat-latency')!.textContent = stats.latency.toFixed(0) + ' ms';
    document.getElementById('stat-buffer')!.textContent = stats.bufferSize.toString();
    document.getElementById('stat-decompress')!.textContent = stats.decompressTime.toFixed(1) + ' ms';
    document.getElementById('stat-downsample')!.textContent = stats.downsampleTime.toFixed(1) + ' ms';
    document.getElementById('stat-total')!.textContent = stats.totalProcessTime.toFixed(1) + ' ms';
  }

  public async connect(): Promise<void> {
    if (this.isStreaming) return;
    
    if (this.webrtcClient) {
      try {
        this.updateStatus('Connecting...');
        await this.webrtcClient.connect();
        this.isStreaming = true;
        this.frameProcessor?.start();
      } catch (err) {
        console.error('Failed to connect:', err);
      }
    }
  }

  public disconnect(): void {
    if (!this.isStreaming) return;
    
    this.isStreaming = false;
    this.frameProcessor?.stop();
    this.webrtcClient?.close();
    this.updateStatus('Disconnected');
    this.updateConnectionStatus(false);
  }

  public destroy(): void {
    this.disconnect();
    
    if (this.frameProcessor) {
      this.frameProcessor.close();
    }
    
    if (this.wasmProcessor) {
      this.wasmProcessor.close();
    }
    
    if (this.renderer) {
      this.renderer.dispose();
    }
    
    this.isInitialized = false;
    this.removeAllListeners();
  }
}

const app = new PointCloudStreamingApp();

window.addEventListener('DOMContentLoaded', async () => {
  try {
    await app.init();
  } catch (err) {
    console.error('Failed to initialize app:', err);
    const statusElement = document.getElementById('connection-status');
    if (statusElement) {
      statusElement.textContent = `Initialization failed: ${err}`;
    }
  }
});

window.addEventListener('beforeunload', () => {
  app.destroy();
});

export default app;
