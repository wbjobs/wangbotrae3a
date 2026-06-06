import { useRobotStore } from '../store/useRobotStore';
import {
  Radio,
  Activity,
  Database,
} from 'lucide-react';

export function Header() {
  const { sessionId, selectedRobot, stats } = useRobotStore();

  return (
    <header className="h-14 bg-gray-900 border-b border-gray-700 px-4 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-gradient-to-br from-cyan-500 to-blue-600 rounded-lg flex items-center justify-center">
          <Radio className="w-6 h-6 text-white" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-white">机器人遥操作控制台</h1>
          <p className="text-xs text-gray-400">SLAM 地图实时建图系统</p>
        </div>
      </div>

      <div className="flex items-center gap-6">
        {sessionId && (
          <>
            <div className="flex items-center gap-2 text-sm">
              <Activity className="w-4 h-4 text-green-400" />
              <span className="text-gray-400">会话:</span>
              <span className="text-cyan-400 font-mono">{sessionId.slice(0, 8)}...</span>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <Database className="w-4 h-4 text-yellow-400" />
              <span className="text-gray-400">点数:</span>
              <span className="text-yellow-400 font-mono">{stats.pointCount.toLocaleString()}</span>
            </div>
          </>
        )}

        {selectedRobot && (
          <div className="flex items-center gap-2 px-3 py-1 bg-gray-800 rounded-full">
            <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
            <span className="text-sm text-white">{selectedRobot}</span>
          </div>
        )}
      </div>
    </header>
  );
}
