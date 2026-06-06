import { useEffect, useState } from 'react';
import { useRobotStore } from '../store/useRobotStore';
import {
  Radio,
  Wifi,
  WifiOff,
  RefreshCw,
  Cpu,
} from 'lucide-react';

export function RobotList() {
  const {
    robots,
    selectedRobot,
    selectRobot,
    fetchRobots,
    isConnected,
    connectToSignaling,
  } = useRobotStore();

  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (isConnected) {
      fetchRobots();
      const interval = setInterval(fetchRobots, 5000);
      return () => clearInterval(interval);
    }
  }, [isConnected, fetchRobots]);

  const handleRefresh = async () => {
    setIsLoading(true);
    await fetchRobots();
    setIsLoading(false);
  };

  const handleConnect = async () => {
    setIsLoading(true);
    try {
      await connectToSignaling();
      await fetchRobots();
    } catch (err) {
      console.error('Connection failed:', err);
    }
    setIsLoading(false);
  };

  return (
    <div className="h-64 bg-gray-900 border-b border-gray-700 flex flex-col">
      <div className="p-3 border-b border-gray-700 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Radio className="w-5 h-5 text-cyan-400" />
          <h3 className="font-semibold text-white">机器人列表</h3>
        </div>
        <div className="flex items-center gap-2">
          {isConnected ? (
            <>
              <Wifi className="w-4 h-4 text-green-400" />
              <span className="text-xs text-green-400">已连接</span>
            </>
          ) : (
            <>
              <WifiOff className="w-4 h-4 text-gray-500" />
              <span className="text-xs text-gray-500">未连接</span>
            </>
          )}
          {isConnected ? (
            <button
              onClick={handleRefresh}
              disabled={isLoading}
              className="p-1.5 hover:bg-gray-700 rounded transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 text-gray-400 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          ) : (
            <button
              onClick={handleConnect}
              disabled={isLoading}
              className="px-3 py-1 bg-cyan-600 hover:bg-cyan-500 disabled:bg-gray-600 text-white text-xs rounded transition-colors"
            >
              连接
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {!isConnected ? (
          <div className="h-full flex items-center justify-center">
            <div className="text-center text-gray-500">
              <WifiOff className="w-8 h-8 mx-auto mb-2" />
              <p className="text-sm">请先连接到服务器</p>
            </div>
          </div>
        ) : robots.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <div className="text-center text-gray-500">
              <Cpu className="w-8 h-8 mx-auto mb-2" />
              <p className="text-sm">暂无在线机器人</p>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {robots.map((robot) => (
              <button
                key={robot.id}
                onClick={() => selectRobot(robot.id)}
                className={`w-full p-3 rounded-lg border transition-all text-left ${
                  selectedRobot === robot.id
                    ? 'bg-cyan-900/30 border-cyan-500'
                    : 'bg-gray-800 border-gray-700 hover:border-gray-600'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-white text-sm">{robot.id}</span>
                  <span
                    className={`text-xs px-2 py-0.5 rounded ${
                      robot.status === 'online'
                        ? 'bg-green-900/50 text-green-400'
                        : 'bg-gray-700 text-gray-400'
                    }`}
                  >
                    {robot.status === 'online' ? '在线' : '离线'}
                  </span>
                </div>
                <div className="text-xs text-gray-400">
                  {robot.capabilities?.lidar_stream && (
                    <span className="inline-block mr-2">📡 激光雷达</span>
                  )}
                  {robot.capabilities?.twist_control && (
                    <span className="inline-block">🎮 运动控制</span>
                  )}
                </div>
                {robot.producers && robot.producers.length > 0 && (
                  <div className="text-xs text-gray-500 mt-1">
                    {robot.producers.map((p) => (
                      <span key={p.id} className="inline-block mr-2">
                        {p.kind === 'video' ? '📹' : '🔊'} {p.kind}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
