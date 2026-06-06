export interface RegisterConfig {
  id: string;
  name: string;
  address: number;
  quantity: number;
  dataType: 'uint16' | 'int16' | 'uint32' | 'int32' | 'float32';
  unit: string;
}

export interface DeviceConfig {
  id: string;
  name: string;
  ip: string;
  port: number;
  slaveId: number;
  pollInterval: number;
  registers: RegisterConfig[];
  enabled: boolean;
  status: 'online' | 'offline' | 'error';
  lastUpdate?: number;
}

export interface DataPoint {
  deviceId: string;
  registerId: string;
  timestamp: number;
  value: number;
  rawValue: number[];
}

export interface MqttConfig {
  broker: string;
  port: number;
  clientId: string;
  username?: string;
  password?: string;
  topicPrefix: string;
  qos: 0 | 1 | 2;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
}

export interface WebSocketMessage {
  type: 'data' | 'status' | 'error' | 'replay_status';
  payload: DataPoint | DeviceConfig | ReplayStatus | string;
}

export interface ReplayStatus {
  mqttOnline: boolean;
  pendingCount: number;
  totalCached: number;
  replayedCount: number;
  replaying: boolean;
  replayProgress: number;
  lastReplayTime?: string;
  estimatedTimeSec: number;
}
