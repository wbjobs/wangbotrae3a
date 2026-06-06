import axios from 'axios';
import type { DeviceConfig, DataPoint, MqttConfig, ApiResponse, ReplayStatus } from '../types';

const API_BASE_URL = 'http://localhost:8080/api/v1';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.response.use(
  (response) => response.data,
  (error) => {
    console.error('API Error:', error);
    return Promise.reject(error);
  }
);

export const deviceApi = {
  getDevices: (): Promise<DeviceConfig[]> => {
    return apiClient.get('/devices');
  },

  getDevice: (id: string): Promise<DeviceConfig> => {
    return apiClient.get(`/devices/${id}`);
  },

  createDevice: (device: Omit<DeviceConfig, 'id' | 'status' | 'lastUpdate'>): Promise<DeviceConfig> => {
    return apiClient.post('/devices', device);
  },

  updateDevice: (id: string, device: Partial<DeviceConfig>): Promise<DeviceConfig> => {
    return apiClient.put(`/devices/${id}`, device);
  },

  deleteDevice: (id: string): Promise<ApiResponse<null>> => {
    return apiClient.delete(`/devices/${id}`);
  },

  startDevice: (id: string): Promise<ApiResponse<null>> => {
    return apiClient.post(`/devices/${id}/start`);
  },

  stopDevice: (id: string): Promise<ApiResponse<null>> => {
    return apiClient.post(`/devices/${id}/stop`);
  },
};

export const dataApi = {
  getLatestData: (deviceId?: string): Promise<DataPoint[]> => {
    const params = deviceId ? { deviceId } : {};
    return apiClient.get('/data/latest', { params });
  },

  getHistoryData: (deviceId: string, start: number, end: number): Promise<DataPoint[]> => {
    return apiClient.get('/data/history', {
      params: { deviceId, start, end },
    });
  },
};

export const configApi = {
  getMqttConfig: (): Promise<MqttConfig> => {
    return apiClient.get('/config/mqtt');
  },

  updateMqttConfig: (config: MqttConfig): Promise<MqttConfig> => {
    return apiClient.put('/config/mqtt', config);
  },
};

export const replayApi = {
  getStatus: (): Promise<ReplayStatus> => {
    return apiClient.get('/replay/status');
  },

  triggerReplay: (): Promise<ApiResponse<null>> => {
    return apiClient.post('/replay/trigger');
  },
};

export default apiClient;
