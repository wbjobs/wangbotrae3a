export interface PointCloudFrame {
  frameIndex: number;
  timestamp: number;
  pointCount: number;
  data: Float32Array;
}

export interface CompressedFrame {
  frameIndex: number;
  timestamp: number;
  pointCount: number;
  originalSize: number;
  compressedSize: number;
  data: Buffer;
}

export interface ClientStats {
  clientId: string;
  renderFps: number;
  receivedFps: number;
  averageLatency: number;
  bufferSize: number;
}

export interface ServerConfig {
  dataDir: string;
  port: number;
  websocketPort: number;
  maxClients: number;
  targetFps: number;
  minFps: number;
  maxFps: number;
  compressionLevel: number;
}

export interface FrameHeader {
  frameIndex: number;
  timestamp: number;
  pointCount: number;
  originalSize: number;
  compressedSize: number;
}

export const POINT_STRIDE = 6;
export const POINT_SIZE = POINT_STRIDE * 4;

export const DEFAULT_CONFIG: ServerConfig = {
  dataDir: './data',
  port: 3000,
  websocketPort: 8081,
  maxClients: 10,
  targetFps: 30,
  minFps: 5,
  maxFps: 60,
  compressionLevel: 3,
};
