import { useState, useEffect, useCallback, useRef } from 'react';
import { useRobotStore } from '../store/useRobotStore';
import {
  Play,
  Pause,
  Square,
  AlertTriangle,
  CheckCircle,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Wifi,
  WifiOff,
  Activity,
  Navigation,
} from 'lucide-react';

export function ControlPanel() {
  const {
    isSessionActive,
    selectedRobot,
    startSession,
    endSession,
    sendTwistCommand,
    emergencyStop,
    releaseEmergencyStop,
    stats,
    connectionState,
    networkQuality,
    robotPose,
    robotRotation,
    isEmergencyStopped,
    voxelStats,
    currentFrame,
  } = useRobotStore();

  const [isJoystickActive, setIsJoystickActive] = useState(false);
  const [, setIsEmergencyStoppedLocal] = useState(false);
  const [commandRate, setCommandRate] = useState(50);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const commandIntervalRef = useRef(null);
  const lastCommandRef = useRef({ linearX: 0, angularZ: 0 });
  const joystickRef = useRef(null);
  const joystickKnobRef = useRef(null);
  const isDragging = useRef(false);

  const sendCommand = useCallback(() => {
    const { linearX, angularZ } = lastCommandRef.current;
    if (Math.abs(linearX) > 0.01 || Math.abs(angularZ) > 0.01) {
      sendTwistCommand(linearX, angularZ);
    }
  }, [sendTwistCommand]);

  useEffect(() => {
    if (isSessionActive && (isJoystickActive || isDragging.current)) {
      commandIntervalRef.current = setInterval(sendCommand, 1000 / commandRate);
    } else {
      if (commandIntervalRef.current) {
        clearInterval(commandIntervalRef.current);
        commandIntervalRef.current = null;
      }
    }

    return () => {
      if (commandIntervalRef.current) {
        clearInterval(commandIntervalRef.current);
      }
    };
  }, [isSessionActive, isJoystickActive, commandRate, sendCommand]);

  const handleDirectionPress = (linearX, angularZ) => {
    if (!isSessionActive || isEmergencyStopped) return;
    lastCommandRef.current = { linearX, angularZ };
    setIsJoystickActive(true);
  };

  const handleDirectionRelease = () => {
    lastCommandRef.current = { linearX: 0, angularZ: 0 };
    sendTwistCommand(0, 0);
    setIsJoystickActive(false);
  };

  const handleJoystickStart = (clientX, clientY) => {
    if (!isSessionActive || isEmergencyStopped || !joystickRef.current) return;
    isDragging.current = true;
    handleJoystickMove(clientX, clientY);
  };

  const handleJoystickMove = (clientX, clientY) => {
    if (!isDragging.current || !joystickRef.current) return;

    const rect = joystickRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    let dx = clientX - centerX;
    let dy = clientY - centerY;

    const maxRadius = rect.width / 2 - 15;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance > maxRadius) {
      dx = (dx / distance) * maxRadius;
      dy = (dy / distance) * maxRadius;
    }

    if (joystickKnobRef.current) {
      joystickKnobRef.current.style.transform = `translate(${dx}px, ${dy}px)`;
    }

    const linearX = -dy / maxRadius;
    const angularZ = -dx / maxRadius;

    lastCommandRef.current = {
      linearX: Math.abs(linearX) < 0.05 ? 0 : linearX,
      angularZ: Math.abs(angularZ) < 0.05 ? 0 : angularZ,
    };
  };

  const handleJoystickEnd = () => {
    if (joystickKnobRef.current) {
      joystickKnobRef.current.style.transform = 'translate(0, 0)';
    }
    isDragging.current = false;
    lastCommandRef.current = { linearX: 0, angularZ: 0 };
    sendTwistCommand(0, 0);
  };

  const handleKeyDown = useCallback((e) => {
    if (!isSessionActive) return;

    switch (e.key) {
      case 'w':
      case 'W':
      case 'ArrowUp':
        e.preventDefault();
        handleDirectionPress(0.5, 0);
        break;
      case 's':
      case 'S':
      case 'ArrowDown':
        e.preventDefault();
        handleDirectionPress(-0.3, 0);
        break;
      case 'a':
      case 'A':
      case 'ArrowLeft':
        e.preventDefault();
        handleDirectionPress(0, 0.8);
        break;
      case 'd':
      case 'D':
      case 'ArrowRight':
        e.preventDefault();
        handleDirectionPress(0, -0.8);
        break;
      case ' ':
        e.preventDefault();
        if (!isEmergencyStopped) {
          emergencyStop();
        }
        break;
      case 'r':
      case 'R':
        if (isEmergencyStopped) {
          releaseEmergencyStop();
        }
        break;
    }
  }, [isSessionActive, emergencyStop, releaseEmergencyStop, isEmergencyStopped]);

  const handleKeyUp = useCallback((e) => {
    if (['w', 'W', 's', 'S', 'a', 'A', 'd', 'D',
         'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      handleDirectionRelease();
    }
  }, []);

  useEffect(() => {
    const handleMouseMove = (e) => handleJoystickMove(e.clientX, e.clientY);
    const handleMouseUp = () => handleJoystickEnd();
    const handleTouchMove = (e) => {
      if (e.touches[0]) {
        handleJoystickMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const handleTouchEnd = () => handleJoystickEnd();

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [handleKeyDown, handleKeyUp]);

  const getConnectionStatusColor = () => {
    switch (connectionState) {
      case 'streaming': return 'text-green-400';
      case 'connecting': return 'text-yellow-400';
      case 'connected': return 'text-blue-400';
      case 'error': return 'text-red-400';
      default: return 'text-gray-400';
    }
  };

  const getConnectionStatusText = () => {
    switch (connectionState) {
      case 'streaming': return '正在传输';
      case 'connecting': return '连接中...';
      case 'connected': return '已连接';
      case 'error': return '连接错误';
      default: return '未连接';
    }
  };

  const getNetworkQualityColor = () => {
    switch (networkQuality.status) {
      case 'excellent': return 'text-green-400';
      case 'good': return 'text-blue-400';
      case 'fair': return 'text-yellow-400';
      case 'poor': return 'text-red-400';
      default: return 'text-gray-400';
    }
  };

  const getNetworkQualityBgColor = () => {
    switch (networkQuality.status) {
      case 'excellent': return 'bg-green-400';
      case 'good': return 'bg-blue-400';
      case 'fair': return 'bg-yellow-400';
      case 'poor': return 'bg-red-400';
      default: return 'bg-gray-400';
    }
  };

  const getNetworkQualityText = () => {
    switch (networkQuality.status) {
      case 'excellent': return '优秀';
      case 'good': return '良好';
      case 'fair': return '一般';
      case 'poor': return '较差';
      default: return '未知';
    }
  };

  const formatAngle = (rad) => {
    return `${(rad * 180 / Math.PI).toFixed(1)}°`;
  };

  return (
    <div className="w-80 h-full bg-gray-900 border-l border-gray-700 flex flex-col">
      <div className="p-4 border-b border-gray-700">
        <h2 className="text-lg font-semibold text-white mb-2">控制面板</h2>
        <div className={`flex items-center gap-2 text-sm ${getConnectionStatusColor()}`}>
          <div className={`w-2 h-2 rounded-full ${
            connectionState === 'streaming' ? 'bg-green-400 animate-pulse' :
            connectionState === 'connecting' ? 'bg-yellow-400 animate-pulse' :
            connectionState === 'error' ? 'bg-red-400' : 'bg-gray-400'
          }`} />
          <span>{getConnectionStatusText()}</span>
        </div>
      </div>

      {isSessionActive ? (
        <div className="flex-1 overflow-y-auto">
          <div className="p-4 border-b border-gray-700">
            <div className="text-sm text-gray-400 mb-2 flex items-center gap-2">
              <Activity className="w-4 h-4" />
              实时统计
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-gray-800 rounded-lg p-3 text-center">
                <div className="text-xl font-bold text-cyan-400">{stats.pointCount}</div>
                <div className="text-xs text-gray-400">点数量</div>
              </div>
              <div className="bg-gray-800 rounded-lg p-3 text-center">
                <div className="text-xl font-bold text-green-400">{stats.fps}</div>
                <div className="text-xs text-gray-400">FPS</div>
              </div>
              <div className="bg-gray-800 rounded-lg p-3 text-center">
                <div className="text-xl font-bold text-yellow-400">{stats.latency}ms</div>
                <div className="text-xs text-gray-400">延迟</div>
              </div>
            </div>
          </div>

          <div className="p-4 border-b border-gray-700">
            <div className="text-sm text-gray-400 mb-2 flex items-center gap-2">
              {networkQuality.score >= 0.6 ? (
                <Wifi className={`w-4 h-4 ${getNetworkQualityColor()}`} />
              ) : (
                <WifiOff className={`w-4 h-4 ${getNetworkQualityColor()}`} />
              )}
              网络质量
            </div>
            <div className="flex items-center gap-3 mb-2">
              <div className={`w-3 h-3 rounded-full ${getNetworkQualityBgColor()}`} />
              <span className={`font-semibold ${getNetworkQualityColor()}`}>
                {getNetworkQualityText()}
              </span>
              <span className="text-xs text-gray-500 ml-auto">
                {Math.round(networkQuality.score * 100)}%
              </span>
            </div>
            <div className="w-full bg-gray-700 rounded-full h-1.5">
              <div
                className={`h-1.5 rounded-full transition-all ${getNetworkQualityBgColor()}`}
                style={{ width: `${networkQuality.score * 100}%` }}
              />
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-center text-xs">
              <div>
                <div className="text-gray-400">RTT</div>
                <div className="text-white font-mono">{networkQuality.rtt}ms</div>
              </div>
              <div>
                <div className="text-gray-400">丢包</div>
                <div className="text-white font-mono">{(networkQuality.packetLoss || 0).toFixed(1)}%</div>
              </div>
              <div>
                <div className="text-gray-400">码率</div>
                <div className="text-white font-mono">{Math.round((networkQuality.bitrate || 0) / 1000)}k</div>
              </div>
            </div>
          </div>

          {currentFrame && currentFrame.isVoxel && (
            <div className="p-4 border-b border-gray-700">
              <div className="text-sm text-gray-400 mb-2 flex items-center gap-2">
                <Activity className="w-4 h-4" />
                体素压缩
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-gray-800 rounded-lg p-2 text-center">
                  <div className="text-xs text-gray-400">体素数</div>
                  <div className="text-sm font-mono text-purple-400">{voxelStats.totalVoxels}</div>
                </div>
                <div className="bg-gray-800 rounded-lg p-2 text-center">
                  <div className="text-xs text-gray-400">分辨率</div>
                  <div className="text-sm font-mono text-purple-400">{voxelStats.resolution.toFixed(2)}m</div>
                </div>
                <div className="bg-gray-800 rounded-lg p-2 text-center">
                  <div className="text-xs text-gray-400">压缩率</div>
                  <div className="text-sm font-mono text-green-400">{voxelStats.compressionRatio}x</div>
                </div>
                <div className="bg-gray-800 rounded-lg p-2 text-center">
                  <div className="text-xs text-gray-400">更新类型</div>
                  <div className="text-sm font-mono text-yellow-400">
                    {voxelStats.isFullUpdate ? '全量' : '增量'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {robotPose && (
            <div className="p-4 border-b border-gray-700">
              <div className="text-sm text-gray-400 mb-2 flex items-center gap-2">
                <Navigation className="w-4 h-4" />
                机器人姿态
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-gray-800 rounded-lg p-2">
                  <div className="text-xs text-gray-400">X</div>
                  <div className="text-sm font-mono text-cyan-400">{robotPose.position.x.toFixed(2)}m</div>
                </div>
                <div className="bg-gray-800 rounded-lg p-2">
                  <div className="text-xs text-gray-400">Y</div>
                  <div className="text-sm font-mono text-cyan-400">{robotPose.position.y.toFixed(2)}m</div>
                </div>
                <div className="bg-gray-800 rounded-lg p-2">
                  <div className="text-xs text-gray-400">Yaw</div>
                  <div className="text-sm font-mono text-green-400">{formatAngle(robotRotation)}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2 text-center">
                <div className="bg-gray-800 rounded-lg p-2">
                  <div className="text-xs text-gray-400">Roll</div>
                  <div className="text-sm font-mono text-yellow-400">{formatAngle(robotPose.roll)}</div>
                </div>
                <div className="bg-gray-800 rounded-lg p-2">
                  <div className="text-xs text-gray-400">Pitch</div>
                  <div className="text-sm font-mono text-yellow-400">{formatAngle(robotPose.pitch)}</div>
                </div>
              </div>
            </div>
          )}

          <div className="p-4 border-b border-gray-700">
            <div className="text-sm text-gray-400 mb-3">虚拟摇杆</div>
            <div
              ref={joystickRef}
              className="w-40 h-40 mx-auto bg-gray-800 rounded-full relative cursor-pointer select-none"
              onMouseDown={(e) => handleJoystickStart(e.clientX, e.clientY)}
              onTouchStart={(e) => {
                e.preventDefault();
                if (e.touches[0]) {
                  handleJoystickStart(e.touches[0].clientX, e.touches[0].clientY);
                }
              }}
            >
              <div className="absolute inset-2 border-2 border-gray-600 rounded-full" />
              <div className="absolute inset-6 border border-gray-700 rounded-full" />
              <div className="absolute inset-10 border border-gray-700 rounded-full" />
              <div className="absolute top-1/2 left-1/2 w-0.5 h-full bg-gray-700 -translate-x-1/2" />
              <div className="absolute top-1/2 left-0 w-full h-0.5 bg-gray-700 -translate-y-1/2" />
              <div
                ref={joystickKnobRef}
                className="absolute top-1/2 left-1/2 w-12 h-12 -ml-6 -mt-6 bg-cyan-500 rounded-full shadow-lg cursor-grab active:cursor-grabbing transition-transform"
              />
            </div>
            <div className="mt-3 text-xs text-gray-500 text-center">
              拖拽摇杆控制，支持鼠标和触摸
            </div>
          </div>

          <div className="p-4 border-b border-gray-700">
            <div className="text-sm text-gray-400 mb-3">方向键</div>
            <div className="flex flex-col items-center gap-2">
              <button
                className="w-16 h-12 bg-gray-700 hover:bg-gray-600 active:bg-cyan-600 rounded-lg flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                disabled={isEmergencyStopped}
                onMouseDown={() => handleDirectionPress(0.5, 0)}
                onMouseUp={handleDirectionRelease}
                onMouseLeave={handleDirectionRelease}
                onTouchStart={() => handleDirectionPress(0.5, 0)}
                onTouchEnd={handleDirectionRelease}
              >
                <ChevronUp className="w-8 h-8 text-white" />
              </button>
              <div className="flex gap-2">
                <button
                  className="w-12 h-12 bg-gray-700 hover:bg-gray-600 active:bg-cyan-600 rounded-lg flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={isEmergencyStopped}
                  onMouseDown={() => handleDirectionPress(0, 0.8)}
                  onMouseUp={handleDirectionRelease}
                  onMouseLeave={handleDirectionRelease}
                  onTouchStart={() => handleDirectionPress(0, 0.8)}
                  onTouchEnd={handleDirectionRelease}
                >
                  <ChevronLeft className="w-6 h-6 text-white" />
                </button>
                <button
                  className="w-12 h-12 bg-gray-700 hover:bg-gray-600 active:bg-cyan-600 rounded-lg flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={isEmergencyStopped}
                  onMouseDown={() => handleDirectionPress(-0.3, 0)}
                  onMouseUp={handleDirectionRelease}
                  onMouseLeave={handleDirectionRelease}
                  onTouchStart={() => handleDirectionPress(-0.3, 0)}
                  onTouchEnd={handleDirectionRelease}
                >
                  <ChevronDown className="w-6 h-6 text-white" />
                </button>
                <button
                  className="w-12 h-12 bg-gray-700 hover:bg-gray-600 active:bg-cyan-600 rounded-lg flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={isEmergencyStopped}
                  onMouseDown={() => handleDirectionPress(0, -0.8)}
                  onMouseUp={handleDirectionRelease}
                  onMouseLeave={handleDirectionRelease}
                  onTouchStart={() => handleDirectionPress(0, -0.8)}
                  onTouchEnd={handleDirectionRelease}
                >
                  <ChevronRight className="w-6 h-6 text-white" />
                </button>
              </div>
            </div>

            <div className="mt-4 text-xs text-gray-500 text-center">
              WASD / 方向键 移动 · 空格 紧急停止 · R 释放
            </div>
          </div>

          <div className="p-4 border-b border-gray-700">
            <button
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full text-sm text-gray-400 hover:text-gray-300 flex items-center justify-between"
            >
              <span>高级设置</span>
              <span>{showAdvanced ? '▲' : '▼'}</span>
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-3">
                <div>
                  <div className="text-sm text-gray-400 mb-2">命令频率</div>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    value={commandRate}
                    onChange={(e) => setCommandRate(Number(e.target.value))}
                    className="w-full accent-cyan-500"
                  />
                  <div className="text-center text-cyan-400 font-mono mt-1 text-sm">
                    {commandRate} Hz
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="p-4">
            {isEmergencyStopped ? (
              <button
                onClick={() => {
                  releaseEmergencyStop();
                }}
                className="w-full py-3 bg-green-600 hover:bg-green-500 active:bg-green-700 text-white rounded-lg font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <CheckCircle className="w-5 h-5" />
                释放急停 (R)
              </button>
            ) : (
              <button
                onClick={() => {
                  emergencyStop();
                }}
                className="w-full py-3 bg-red-600 hover:bg-red-500 active:bg-red-700 text-white rounded-lg font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <AlertTriangle className="w-5 h-5" />
                紧急停止 (空格)
              </button>
            )}

            <button
              onClick={endSession}
              className="w-full mt-3 py-3 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Square className="w-5 h-5" />
              结束会话
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="text-center">
            <div className="text-gray-400 mb-4">选择一个机器人开始遥操作</div>
            {selectedRobot && (
              <button
                onClick={() => startSession(selectedRobot)}
                disabled={connectionState === 'connecting'}
                className="px-6 py-3 bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-600 disabled:cursor-not-allowed text-white rounded-lg font-semibold flex items-center justify-center gap-2 transition-colors mx-auto"
              >
                {connectionState === 'connecting' ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    连接中...
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5" />
                    开始控制
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
