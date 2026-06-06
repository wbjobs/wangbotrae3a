import { create } from 'zustand';
import type { DeviceConfig, DataPoint, MqttConfig, ReplayStatus } from '../types';
import { deviceApi, dataApi, configApi, replayApi } from '../services/api';
import { websocketService } from '../services/websocket';

interface DeviceState {
  devices: DeviceConfig[];
  dataPoints: Record<string, DataPoint[]>;
  latestData: Record<string, DataPoint>;
  mqttConfig: MqttConfig | null;
  replayStatus: ReplayStatus | null;
  loading: boolean;
  error: string | null;
  wsStatus: 'connecting' | 'connected' | 'disconnected' | 'error';
}

interface DeviceActions {
  fetchDevices: () => Promise<void>;
  fetchDevice: (id: string) => Promise<DeviceConfig | undefined>;
  createDevice: (device: Omit<DeviceConfig, 'id' | 'status' | 'lastUpdate'>) => Promise<void>;
  updateDevice: (id: string, device: Partial<DeviceConfig>) => Promise<void>;
  deleteDevice: (id: string) => Promise<void>;
  startDevice: (id: string) => Promise<void>;
  stopDevice: (id: string) => Promise<void>;
  fetchLatestData: (deviceId?: string) => Promise<void>;
  fetchHistoryData: (deviceId: string, start: number, end: number) => Promise<void>;
  fetchMqttConfig: () => Promise<void>;
  updateMqttConfig: (config: MqttConfig) => Promise<void>;
  fetchReplayStatus: () => Promise<void>;
  triggerReplay: () => Promise<void>;
  connectWebSocket: () => void;
  disconnectWebSocket: () => void;
  addDataPoint: (data: DataPoint) => void;
  setError: (error: string | null) => void;
}

export const useDeviceStore = create<DeviceState & DeviceActions>((set, get) => ({
  devices: [],
  dataPoints: {},
  latestData: {},
  mqttConfig: null,
  replayStatus: null,
  loading: false,
  error: null,
  wsStatus: 'disconnected',

  fetchDevices: async () => {
    set({ loading: true, error: null });
    try {
      const devices = await deviceApi.getDevices();
      set({ devices });
    } catch (error) {
      set({ error: 'Failed to fetch devices' });
      console.error('Failed to fetch devices:', error);
    } finally {
      set({ loading: false });
    }
  },

  fetchDevice: async (id: string) => {
    set({ loading: true, error: null });
    try {
      const device = await deviceApi.getDevice(id);
      set((state) => ({
        devices: state.devices.map((d) => (d.id === id ? device : d)),
      }));
      return device;
    } catch (error) {
      set({ error: 'Failed to fetch device' });
      console.error('Failed to fetch device:', error);
    } finally {
      set({ loading: false });
    }
  },

  createDevice: async (device) => {
    set({ loading: true, error: null });
    try {
      const newDevice = await deviceApi.createDevice(device);
      set((state) => ({
        devices: [...state.devices, newDevice],
      }));
    } catch (error) {
      set({ error: 'Failed to create device' });
      console.error('Failed to create device:', error);
    } finally {
      set({ loading: false });
    }
  },

  updateDevice: async (id, device) => {
    set({ loading: true, error: null });
    try {
      const updatedDevice = await deviceApi.updateDevice(id, device);
      set((state) => ({
        devices: state.devices.map((d) => (d.id === id ? updatedDevice : d)),
      }));
    } catch (error) {
      set({ error: 'Failed to update device' });
      console.error('Failed to update device:', error);
    } finally {
      set({ loading: false });
    }
  },

  deleteDevice: async (id) => {
    set({ loading: true, error: null });
    try {
      await deviceApi.deleteDevice(id);
      set((state) => ({
        devices: state.devices.filter((d) => d.id !== id),
      }));
    } catch (error) {
      set({ error: 'Failed to delete device' });
      console.error('Failed to delete device:', error);
    } finally {
      set({ loading: false });
    }
  },

  startDevice: async (id) => {
    set({ loading: true, error: null });
    try {
      await deviceApi.startDevice(id);
      set((state) => ({
        devices: state.devices.map((d) =>
          d.id === id ? { ...d, status: 'online' as const } : d
        ),
      }));
    } catch (error) {
      set({ error: 'Failed to start device' });
      console.error('Failed to start device:', error);
    } finally {
      set({ loading: false });
    }
  },

  stopDevice: async (id) => {
    set({ loading: true, error: null });
    try {
      await deviceApi.stopDevice(id);
      set((state) => ({
        devices: state.devices.map((d) =>
          d.id === id ? { ...d, status: 'offline' as const } : d
        ),
      }));
    } catch (error) {
      set({ error: 'Failed to stop device' });
      console.error('Failed to stop device:', error);
    } finally {
      set({ loading: false });
    }
  },

  fetchLatestData: async (deviceId) => {
    set({ loading: true, error: null });
    try {
      const data = await dataApi.getLatestData(deviceId);
      const latestData: Record<string, DataPoint> = {};
      data.forEach((point) => {
        const key = `${point.deviceId}-${point.registerId}`;
        latestData[key] = point;
      });
      set({ latestData });
    } catch (error) {
      set({ error: 'Failed to fetch latest data' });
      console.error('Failed to fetch latest data:', error);
    } finally {
      set({ loading: false });
    }
  },

  fetchHistoryData: async (deviceId, start, end) => {
    set({ loading: true, error: null });
    try {
      const data = await dataApi.getHistoryData(deviceId, start, end);
      set((state) => ({
        dataPoints: {
          ...state.dataPoints,
          [deviceId]: data,
        },
      }));
    } catch (error) {
      set({ error: 'Failed to fetch history data' });
      console.error('Failed to fetch history data:', error);
    } finally {
      set({ loading: false });
    }
  },

  fetchMqttConfig: async () => {
    set({ loading: true, error: null });
    try {
      const config = await configApi.getMqttConfig();
      set({ mqttConfig: config });
    } catch (error) {
      set({ error: 'Failed to fetch MQTT config' });
      console.error('Failed to fetch MQTT config:', error);
    } finally {
      set({ loading: false });
    }
  },

  updateMqttConfig: async (config) => {
    set({ loading: true, error: null });
    try {
      const updatedConfig = await configApi.updateMqttConfig(config);
      set({ mqttConfig: updatedConfig });
    } catch (error) {
      set({ error: 'Failed to update MQTT config' });
      console.error('Failed to update MQTT config:', error);
    } finally {
      set({ loading: false });
    }
  },

  fetchReplayStatus: async () => {
    try {
      const status = await replayApi.getStatus();
      set({ replayStatus: status });
    } catch (error) {
      console.error('Failed to fetch replay status:', error);
    }
  },

  triggerReplay: async () => {
    try {
      await replayApi.triggerReplay();
      const status = await replayApi.getStatus();
      set({ replayStatus: status });
    } catch (error) {
      console.error('Failed to trigger replay:', error);
    }
  },

  connectWebSocket: () => {
    const { addDataPoint } = get();
    websocketService.connect();
    websocketService.onData(addDataPoint);
    websocketService.onStatusChange((status) => {
      set({ wsStatus: status });
    });
  },

  disconnectWebSocket: () => {
    websocketService.disconnect();
    set({ wsStatus: 'disconnected' });
  },

  addDataPoint: (data) => {
    const key = `${data.deviceId}-${data.registerId}`;
    set((state) => {
      const deviceHistory = state.dataPoints[data.deviceId] || [];
      const maxHistoryPoints = 100;
      const updatedHistory = [...deviceHistory, data].slice(-maxHistoryPoints);
      
      return {
        latestData: {
          ...state.latestData,
          [key]: data,
        },
        dataPoints: {
          ...state.dataPoints,
          [data.deviceId]: updatedHistory,
        },
        devices: state.devices.map((d) =>
          d.id === data.deviceId
            ? { ...d, lastUpdate: data.timestamp }
            : d
        ),
      };
    });
  },

  setError: (error) => {
    set({ error });
  },
}));

export default useDeviceStore;
