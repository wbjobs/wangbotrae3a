import { create } from 'zustand';
import { signalingService } from '../services/signaling';
import { webRTCClient } from '../services/webrtc';
import { pointCloudDecoder } from '../services/pointCloudDecoder';

export const useRobotStore = create((set, get) => ({
  robots: [],
  selectedRobot: null,
  isConnected: false,
  isStreaming: false,
  isSessionActive: false,
  sessionId: null,
  currentFrame: null,
  robotPosition: { x: 0, y: 0, z: 0 },
  robotRotation: 0,
  robotPose: null,
  trajectory: [],
  commandHistory: [],
  connectionState: 'disconnected',
  networkQuality: {
    score: 1.0,
    status: 'excellent',
    bitrate: 0,
    packetLoss: 0,
    rtt: 0,
  },
  isEmergencyStopped: false,
  stats: {
    pointCount: 0,
    fps: 0,
    latency: 0,
  },
  voxelStats: {
    totalVoxels: 0,
    resolution: 0.1,
    isFullUpdate: false,
    compressionRatio: 0,
  },

  _linearDeadzone: 0.05,
  _angularDeadzone: 0.05,
  _smoothingAlpha: 0.3,
  _smoothedLinear: 0,
  _smoothedAngular: 0,
  _maxCommandHistory: 10,
  _commandBuffer: [],

  _lastFrameTime: 0,
  _frameCount: 0,

  fetchRobots: async () => {
    try {
      const response = await fetch('/api/robots');
      const data = await response.json();
      set({ robots: data.robots || [] });
      return data.robots;
    } catch (err) {
      console.error('Failed to fetch robots:', err);
      return [];
    }
  },

  selectRobot: (robotId) => {
    set({ selectedRobot: robotId });
  },

  connectToSignaling: async () => {
    try {
      await signalingService.connect();
      set({ isConnected: true, connectionState: 'connected' });

      signalingService.on('robot_list_update', ({ robots }) => {
        set({ robots });
      });

      signalingService.on('robot_info_update', (robotInfo) => {
        set((state) => ({
          robots: state.robots.map((r) =>
            r.id === robotInfo.id ? { ...r, ...robotInfo } : r
          ),
        }));
      });

      signalingService.on('network_quality_update', (quality) => {
        let status = 'excellent';
        if (quality.score < 0.3) status = 'poor';
        else if (quality.score < 0.6) status = 'fair';
        else if (quality.score < 0.8) status = 'good';

        set({
          networkQuality: {
            score: quality.score,
            status,
            bitrate: quality.bitrate || 0,
            packetLoss: quality.packetLoss || 0,
            rtt: quality.rtt || 0,
          },
        });
      });

      signalingService.on('emergency_stop_update', (data) => {
        set({ isEmergencyStopped: data.is_stopped });
      });

      signalingService.on('connection_lost', () => {
        set({ connectionState: 'disconnected', isConnected: false });
      });

      return true;
    } catch (err) {
      console.error('Failed to connect to signaling:', err);
      set({ connectionState: 'error', isConnected: false });
      throw err;
    }
  },

  startSession: async (robotId) => {
    try {
      set({ connectionState: 'connecting' });

      const sessionId = await webRTCClient.startSession(robotId);

      webRTCClient.on('binary_message', (data) => {
        const frame = pointCloudDecoder.decode(data);
        if (frame) {
          const now = performance.now();
          const state = get();
          state._frameCount++;

          if (now - state._lastFrameTime >= 1000) {
            const fps = state._frameCount * 1000 / (now - state._lastFrameTime);
            const latency = now - frame.timestamp;
            set({
              stats: {
                pointCount: frame.pointCount,
                fps: Math.round(fps),
                latency: Math.round(latency),
              },
              _lastFrameTime: now,
              _frameCount: 0,
            });
          }

          let robotX, robotY, robotZ, robotYaw;
          if ((frame.version === 2 || frame.version === 3) && frame.pose) {
            robotX = frame.pose.position.x;
            robotY = frame.pose.position.y;
            robotZ = frame.pose.position.z;
            robotYaw = frame.pose.yaw;
          } else {
            robotX = frame.robotX || 0;
            robotY = frame.robotY || 0;
            robotZ = 0;
            robotYaw = 0;
          }

          let voxelStatsUpdate = {};
          if (frame.isVoxel && frame.voxelData) {
            const vd = frame.voxelData;
            const compressionRatio = vd.totalVoxels > 0
              ? (frame.pointCount / Math.max(1, vd.totalVoxels)).toFixed(2)
              : 0;
            voxelStatsUpdate = {
              voxelStats: {
                totalVoxels: vd.totalVoxels,
                resolution: vd.resolution,
                isFullUpdate: vd.isFullUpdate,
                compressionRatio: parseFloat(compressionRatio),
              },
            };
          }

          set({
            currentFrame: frame,
            robotPosition: { x: robotX, y: robotY, z: robotZ },
            robotRotation: robotYaw,
            robotPose: frame.pose || null,
            ...voxelStatsUpdate,
            trajectory: (prev) => {
              const newPoint = {
                x: robotX,
                y: robotY,
                yaw: robotYaw,
                timestamp: frame.timestamp,
              };
              const updated = [...prev, newPoint];
              return updated.slice(-1000);
            },
          });
        }
      });

      webRTCClient.on('network_quality', (quality) => {
        let status = 'excellent';
        if (quality.score < 0.3) status = 'poor';
        else if (quality.score < 0.6) status = 'fair';
        else if (quality.score < 0.8) status = 'good';

        set({
          networkQuality: {
            score: quality.score,
            status,
            bitrate: quality.bitrate || 0,
            packetLoss: quality.packetLoss || 0,
            rtt: quality.rtt || 0,
          },
        });
      });

      webRTCClient.on('connected', () => {
        set({ connectionState: 'streaming', isStreaming: true });
      });

      webRTCClient.on('disconnected', () => {
        set({ connectionState: 'disconnected', isStreaming: false });
      });

      set({
        isSessionActive: true,
        sessionId,
        selectedRobot: robotId,
      });

      return sessionId;
    } catch (err) {
      console.error('Failed to start session:', err);
      set({ connectionState: 'error' });
      throw err;
    }
  },

  endSession: async () => {
    try {
      await webRTCClient.endSession();
      set({
        isSessionActive: false,
        isStreaming: false,
        sessionId: null,
        currentFrame: null,
        connectionState: 'connected',
        trajectory: [],
      });
    } catch (err) {
      console.error('Failed to end session:', err);
    }
  },

  _applyDeadzone: (value, deadzone) => {
    if (Math.abs(value) < deadzone) {
      return 0;
    }
    const sign = value > 0 ? 1 : -1;
    return sign * (Math.abs(value) - deadzone) / (1 - deadzone);
  },

  _applySmoothing: (current, target, alpha) => {
    return current + alpha * (target - current);
  },

  sendTwistCommand: async (rawLinearX, rawAngularZ) => {
    const state = get();
    if (!state.isSessionActive) return;

    const deadzoneLinear = state._linearDeadzone;
    const deadzoneAngular = state._angularDeadzone;
    const alpha = state._smoothingAlpha;

    let linearX = state._applyDeadzone(rawLinearX, deadzoneLinear);
    let angularZ = state._applyDeadzone(rawAngularZ, deadzoneAngular);

    state._smoothedLinear = state._applySmoothing(state._smoothedLinear, linearX, alpha);
    state._smoothedAngular = state._applySmoothing(state._smoothedAngular, angularZ, alpha);

    if (Math.abs(state._smoothedLinear) < 0.001) state._smoothedLinear = 0;
    if (Math.abs(state._smoothedAngular) < 0.001) state._smoothedAngular = 0;

    try {
      await signalingService.sendTwistCommand(state._smoothedLinear, state._smoothedAngular);
      set((state) => ({
        commandHistory: [
          ...state.commandHistory,
          {
            rawLinearX,
            rawAngularZ,
            linearX: state._smoothedLinear,
            angularZ: state._smoothedAngular,
            timestamp: Date.now(),
          },
        ].slice(-100),
      }));
    } catch (err) {
      console.error('Failed to send twist command:', err);
    }
  },

  emergencyStop: async () => {
    const state = get();
    if (!state.selectedRobot) return;

    state._smoothedLinear = 0;
    state._smoothedAngular = 0;
    state._commandBuffer = [];

    try {
      await signalingService.sendEmergencyStop(state.selectedRobot);
      set({ isEmergencyStopped: true });
    } catch (err) {
      console.error('Failed to send emergency stop:', err);
    }

    for (let i = 0; i < 5; i++) {
      await signalingService.sendTwistCommand(0, 0);
    }
  },

  releaseEmergencyStop: async () => {
    const state = get();
    if (!state.selectedRobot) return;
    try {
      await signalingService.sendEmergencyStopRelease(state.selectedRobot);
      set({ isEmergencyStopped: false });
    } catch (err) {
      console.error('Failed to release emergency stop:', err);
    }
  },

  disconnect: async () => {
    await get().endSession();
    signalingService.close();
    webRTCClient.close();
    set({
      isConnected: false,
      isStreaming: false,
      isSessionActive: false,
      sessionId: null,
      selectedRobot: null,
      currentFrame: null,
      trajectory: [],
      connectionState: 'disconnected',
    });
  },

  getRobotInfo: async (robotId) => {
    const { robots } = get();
    return robots.find((r) => r.id === robotId);
  },
}));
