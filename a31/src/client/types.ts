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
  data: Uint8Array;
}

export interface FrameHeader {
  frameIndex: number;
  timestamp: number;
  pointCount: number;
  originalSize: number;
  compressedSize: number;
}

export interface ClientStats {
  clientId: string;
  renderFps: number;
  receivedFps: number;
  averageLatency: number;
  bufferSize: number;
}

export interface ClientConfig {
  signalingUrl: string;
  autoReconnect: boolean;
  maxReconnectAttempts: number;
  reconnectInterval: number;
  targetPointCount: number;
  enableDownsampling: boolean;
  downsampleMethod: 'voxel' | 'uniform' | 'random' | 'adaptive';
  voxelSize: number;
  downsampleStride: number;
  maxBufferSize: number;
  statsReportInterval: number;
}

export interface RenderStats {
  renderFps: number;
  decodeTime: number;
  decompressTime: number;
  downsampleTime: number;
  totalProcessTime: number;
  pointCount: number;
}

export const POINT_STRIDE = 6;
export const POINT_SIZE = POINT_STRIDE * 4;

export const DEFAULT_CLIENT_CONFIG: ClientConfig = {
  signalingUrl: `ws://${window.location.hostname}:8081`,
  autoReconnect: true,
  maxReconnectAttempts: 5,
  reconnectInterval: 3000,
  targetPointCount: 50000,
  enableDownsampling: true,
  downsampleMethod: 'adaptive',
  voxelSize: 0.05,
  downsampleStride: 2,
  maxBufferSize: 3,
  statsReportInterval: 1000,
};
