import axios from 'axios';

const API_BASE_URL = 'http://localhost:3000';
const OFFLINE_TOKEN_KEY = 'drm_offline_token';
const OFFLINE_EXPIRES_KEY = 'drm_offline_expires';

export interface DeviceInfo {
  fingerprint: string;
  deviceName: string;
  os: string;
}

export interface KeyResponse {
  success: boolean;
  data?: {
    key: string;
    iv: string;
    token: string;
    offlineValid: boolean;
    remainingHours: number;
    serverTime: number;
    offlineExpiresAt: number;
    offlineToken: string;
  };
  message?: string;
}

export interface VideoInfo {
  videoId: string;
  title: string;
  createdAt: string;
}

export const authService = {
  async registerDevice(deviceInfo: DeviceInfo) {
    const response = await axios.post(`${API_BASE_URL}/devices/register`, deviceInfo);
    return response.data;
  },

  async requestVideoKey(videoId: string, deviceFingerprint: string): Promise<KeyResponse> {
    const response = await axios.post(`${API_BASE_URL}/videos/request-key`, {
      videoId,
      deviceFingerprint,
    });
    
    if (response.data.success && response.data.data) {
      this.saveOfflineToken(
        response.data.data.offlineToken,
        response.data.data.offlineExpiresAt
      );
    }
    
    return response.data;
  },

  async getVideoList(): Promise<{ success: boolean; data: VideoInfo[] }> {
    const response = await axios.get(`${API_BASE_URL}/videos`);
    return response.data;
  },

  async checkOfflineStatus(fingerprint: string) {
    try {
      const response = await axios.get(`${API_BASE_URL}/devices/offline-check/${fingerprint}`);
      if (response.data.success && response.data.data) {
        this.saveOfflineToken(
          response.data.data.offlineToken,
          response.data.data.offlineExpiresAt
        );
      }
      return response.data;
    } catch {
      const localCheck = this.checkOfflineTokenLocally();
      return {
        success: true,
        data: {
          valid: localCheck.valid,
          remainingHours: localCheck.remainingHours,
          isOfflineMode: true,
        },
      };
    }
  },

  saveOfflineToken(token: string, expiresAt: number): void {
    localStorage.setItem(OFFLINE_TOKEN_KEY, token);
    localStorage.setItem(OFFLINE_EXPIRES_KEY, expiresAt.toString());
  },

  getOfflineToken(): string | null {
    return localStorage.getItem(OFFLINE_TOKEN_KEY);
  },

  checkOfflineTokenLocally(): { valid: boolean; remainingHours: number } {
    const token = this.getOfflineToken();
    if (!token) {
      return { valid: false, remainingHours: 0 };
    }

    try {
      const decoded = JSON.parse(atob(token));
      const { signature, ...payload } = decoded;
      
      const now = Date.now();
      const clockSkewTolerance = 2 * 60 * 60 * 1000;
      const serverTime = payload.serverTime;
      
      if (Math.abs(now - serverTime) > clockSkewTolerance) {
        console.warn('时钟偏移过大，可能影响离线验证');
      }
      
      const remainingMs = payload.offlineExpiresAt - now;
      const remainingHours = remainingMs / (1000 * 60 * 60);
      
      return {
        valid: remainingHours > 0,
        remainingHours: Math.max(0, Math.round(remainingHours)),
      };
    } catch (error) {
      console.error('离线令牌验证失败:', error);
      return { valid: false, remainingHours: 0 };
    }
  },

  clearOfflineToken(): void {
    localStorage.removeItem(OFFLINE_TOKEN_KEY);
    localStorage.removeItem(OFFLINE_EXPIRES_KEY);
  },

  isOnline(): boolean {
    return navigator.onLine;
  },

  async canPlayOffline(): Promise<boolean> {
    if (this.isOnline()) {
      return true;
    }
    const localCheck = this.checkOfflineTokenLocally();
    return localCheck.valid;
  },

  async requestMigrationCode(
    oldDeviceFingerprint: string,
    newDeviceFingerprint: string,
    phoneNumber: string,
  ): Promise<{ success: boolean; message: string }> {
    try {
      const response = await axios.post(`${API_BASE_URL}/devices/migration/request-code`, {
        oldDeviceFingerprint,
        newDeviceFingerprint,
        phoneNumber,
      });
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || '验证码请求失败',
      };
    }
  },

  async verifyMigrationCode(
    oldDeviceFingerprint: string,
    newDeviceFingerprint: string,
    phoneNumber: string,
    code: string,
  ): Promise<{ success: boolean; message: string; newDeviceId?: string }> {
    try {
      const response = await axios.post(`${API_BASE_URL}/devices/migration/verify`, {
        oldDeviceFingerprint,
        newDeviceFingerprint,
        phoneNumber,
        code,
      });
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || '验证码验证失败',
      };
    }
  },

  async forceResetBinding(
    oldDeviceFingerprint: string,
    adminSecret: string,
  ): Promise<{ success: boolean; message: string }> {
    try {
      const response = await axios.post(`${API_BASE_URL}/devices/migration/force-reset`, {
        oldDeviceFingerprint,
        adminSecret,
      });
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || '强制重置失败',
      };
    }
  },
};
