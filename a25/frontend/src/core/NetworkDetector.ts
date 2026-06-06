export type ConnectionType = 'gRPC-Web' | 'WebTransport' | 'Offline';
export type NetworkQuality = 'excellent' | 'good' | 'poor' | 'critical';

export interface NetworkMetrics {
  rtt: number;
  jitter: number;
  packetLoss: number;
  bandwidth: number;
  lastUpdate: number;
}

export interface NetworkStatus {
  isOnline: boolean;
  connectionType: ConnectionType;
  quality: NetworkQuality;
  metrics: NetworkMetrics;
}

type NetworkCallback = (status: NetworkStatus) => void;

export class NetworkDetector {
  private status: NetworkStatus;
  private callbacks: Set<NetworkCallback> = new Set();
  private grpcEndpoint: string;
  private webTransportEndpoint: string;
  private probeInterval: number | null = null;
  private lastProbeTimes: number[] = [];
  private rttMeasurements: number[] = [];
  private switchThreshold: number = 200;
  private consecutiveFailures: number = 0;
  private maxFailures: number = 3;

  constructor(grpcEndpoint: string, webTransportEndpoint: string) {
    this.grpcEndpoint = grpcEndpoint;
    this.webTransportEndpoint = webTransportEndpoint;
    this.status = {
      isOnline: navigator.onLine,
      connectionType: 'gRPC-Web',
      quality: 'good',
      metrics: {
        rtt: 50,
        jitter: 10,
        packetLoss: 0,
        bandwidth: 10000000,
        lastUpdate: Date.now()
      }
    };
  }

  start(): void {
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
    
    this.probeInterval = window.setInterval(() => {
      this.probeNetwork();
    }, 2000);

    this.probeNetwork();
  }

  stop(): void {
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    
    if (this.probeInterval !== null) {
      clearInterval(this.probeInterval);
      this.probeInterval = null;
    }
  }

  onStatusChange(callback: NetworkCallback): () => void {
    this.callbacks.add(callback);
    return () => this.callbacks.delete(callback);
  }

  getStatus(): NetworkStatus {
    return { ...this.status };
  }

  private handleOnline = () => {
    this.status.isOnline = true;
    this.consecutiveFailures = 0;
    this.notifyCallbacks();
  };

  private handleOffline = () => {
    this.status.isOnline = false;
    this.status.connectionType = 'Offline';
    this.notifyCallbacks();
  };

  private async probeNetwork(): Promise<void> {
    if (!navigator.onLine) {
      this.status.isOnline = false;
      this.status.connectionType = 'Offline';
      this.notifyCallbacks();
      return;
    }

    this.status.isOnline = true;

    try {
      const startTime = Date.now();
      const response = await fetch(`${this.grpcEndpoint}/health`, {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(3000)
      });

      if (!response.ok) {
        throw new Error('Health check failed');
      }

      const rtt = Date.now() - startTime;
      this.recordRTT(rtt);
      this.consecutiveFailures = 0;

      this.updateConnectionType();
      this.updateQuality();
      this.notifyCallbacks();

    } catch (error) {
      this.consecutiveFailures++;
      
      if (this.consecutiveFailures >= this.maxFailures) {
        this.status.isOnline = false;
        this.status.connectionType = 'Offline';
        this.notifyCallbacks();
      }
    }
  }

  private recordRTT(rtt: number): void {
    this.rttMeasurements.push(rtt);
    if (this.rttMeasurements.length > 10) {
      this.rttMeasurements.shift();
    }

    const avgRTT = this.rttMeasurements.reduce((a, b) => a + b, 0) / this.rttMeasurements.length;
    
    let jitter = 0;
    if (this.rttMeasurements.length > 1) {
      const diffs = this.rttMeasurements.slice(1).map((v, i) => 
        Math.abs(v - this.rttMeasurements[i])
      );
      jitter = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    }

    this.status.metrics.rtt = avgRTT;
    this.status.metrics.jitter = jitter;
    this.status.metrics.lastUpdate = Date.now();
  }

  private updateConnectionType(): void {
    const rtt = this.status.metrics.rtt;
    const currentType = this.status.connectionType;

    if (currentType === 'gRPC-Web' && rtt > this.switchThreshold) {
      if (this.supportsWebTransport()) {
        console.log(`[Network] RTT ${rtt}ms > ${this.switchThreshold}ms, switching to WebTransport`);
        this.status.connectionType = 'WebTransport';
      }
    } else if (currentType === 'WebTransport' && rtt < this.switchThreshold * 0.7) {
      console.log(`[Network] RTT ${rtt}ms improved, switching back to gRPC-Web`);
      this.status.connectionType = 'gRPC-Web';
    }
  }

  private updateQuality(): void {
    const rtt = this.status.metrics.rtt;
    
    if (rtt < 50) {
      this.status.quality = 'excellent';
    } else if (rtt < 100) {
      this.status.quality = 'good';
    } else if (rtt < 300) {
      this.status.quality = 'poor';
    } else {
      this.status.quality = 'critical';
    }
  }

  private supportsWebTransport(): boolean {
    return 'WebTransport' in window;
  }

  private notifyCallbacks(): void {
    const status = { ...this.status };
    this.callbacks.forEach(callback => callback(status));
  }

  setSwitchThreshold(ms: number): void {
    this.switchThreshold = ms;
  }
}

export default NetworkDetector;
