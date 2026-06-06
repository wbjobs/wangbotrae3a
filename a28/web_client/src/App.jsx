import { useEffect } from 'react';
import { useRobotStore } from './store/useRobotStore';
import { Header } from './components/Header';
import { RobotList } from './components/RobotList';
import { MapView } from './components/MapView';
import { ControlPanel } from './components/ControlPanel';

function App() {
  const { disconnect } = useRobotStore();

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      disconnect();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [disconnect]);

  return (
    <div className="w-full h-full flex flex-col bg-gray-950">
      <Header />
      <div className="flex-1 flex overflow-hidden">
        <div className="w-72 flex flex-col bg-gray-800">
          <RobotList />
          <div className="flex-1 p-3 overflow-y-auto">
            <div className="text-sm text-gray-400 mb-2">操作说明</div>
            <div className="space-y-2 text-xs text-gray-500">
              <div className="flex items-start gap-2">
                <span className="text-cyan-400 font-mono">W / ↑</span>
                <span>前进</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-cyan-400 font-mono">S / ↓</span>
                <span>后退</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-cyan-400 font-mono">A / ←</span>
                <span>左转</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-cyan-400 font-mono">D / →</span>
                <span>右转</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-red-400 font-mono">Space</span>
                <span>紧急停止</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-cyan-400 font-mono">鼠标拖拽</span>
                <span>旋转视角</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-cyan-400 font-mono">滚轮</span>
                <span>缩放</span>
              </div>
            </div>

            <div className="mt-6">
              <div className="text-sm text-gray-400 mb-2">图例</div>
              <div className="space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-gradient-to-r from-cyan-500 to-blue-500" />
                  <span className="text-gray-400">近距离点 (0-7.5m)</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-gradient-to-r from-cyan-500 to-green-500" />
                  <span className="text-gray-400">中距离点 (7.5-15m)</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-gradient-to-r from-yellow-500 to-red-500" />
                  <span className="text-gray-400">远距离点 (15-30m)</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-1 bg-cyan-400" />
                  <span className="text-gray-400">轨迹</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 bg-blue-500 rounded-sm" />
                  <span className="text-gray-400">机器人</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex-1 relative">
          <MapView />
        </div>

        <ControlPanel />
      </div>
    </div>
  );
}

export default App;
