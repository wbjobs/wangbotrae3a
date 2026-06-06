import React from 'react';
import { CircuitBoard } from 'lucide-react';
import FileUpload from '@/components/FileUpload';
import ControlPanel from '@/components/ControlPanel';
import Viewer3D from '@/components/Viewer3D';
import { usePCBStore } from '@/store/usePCBStore';

const Home: React.FC = () => {
  const { pcbData } = usePCBStore();

  return (
    <div className="min-h-screen bg-[#0a0a12] text-white">
      <header className="border-b border-gray-800/50 bg-gray-900/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-screen-2xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600">
                <CircuitBoard className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
                  PCB 3D Previewer
                </h1>
                <p className="text-xs text-gray-500">基于 WebGL 的电路板 3D 预览器</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-xs text-gray-500">
                支持 Gerber (.gbr) / Excellon (.drl) 格式
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-screen-2xl mx-auto px-6 py-8">
        <div className="flex gap-8">
          <div className="w-80 flex-shrink-0 space-y-6">
            <div className="p-5 rounded-2xl bg-gray-900/50 border border-gray-800/50 backdrop-blur-sm">
              <h2 className="text-lg font-semibold mb-4 text-white">上传文件</h2>
              <FileUpload />
            </div>
            <div className="p-5 rounded-2xl bg-gray-900/50 border border-gray-800/50 backdrop-blur-sm">
              <ControlPanel />
            </div>
          </div>

          <div className="flex-1">
            <div className="rounded-2xl overflow-hidden bg-gray-900/50 border border-gray-800/50 backdrop-blur-sm">
              <div className="relative">
                <Viewer3D pcbData={pcbData} />
                {!pcbData && (
                  <div className="absolute inset-0 flex items-center justify-center bg-gray-900/80">
                    <div className="text-center">
                      <CircuitBoard className="w-16 h-16 text-gray-700 mx-auto mb-4" />
                      <p className="text-gray-500 mb-2">上传 PCB 文件或加载示例</p>
                      <p className="text-xs text-gray-600">在左侧控制面板点击"加载示例 PCB"</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 grid grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800/50">
                <h3 className="text-xs font-medium text-gray-500 mb-1">铜层</h3>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-yellow-500" />
                  <span className="text-lg font-semibold text-white">
                    {pcbData?.layers.filter((l) => l.type === 'copper').length || 0}
                  </span>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800/50">
                <h3 className="text-xs font-medium text-gray-500 mb-1">丝印层</h3>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-white" />
                  <span className="text-lg font-semibold text-white">
                    {pcbData?.layers.filter((l) => l.type === 'silkscreen').length || 0}
                  </span>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800/50">
                <h3 className="text-xs font-medium text-gray-500 mb-1">阻焊层</h3>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-green-600" />
                  <span className="text-lg font-semibold text-white">
                    {pcbData?.layers.filter((l) => l.type === 'solder_mask').length || 0}
                  </span>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800/50">
                <h3 className="text-xs font-medium text-gray-500 mb-1">钻孔</h3>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-gray-800 border border-gray-600" />
                  <span className="text-lg font-semibold text-white">
                    {pcbData?.holes.length || 0}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-gray-800/50 mt-12">
        <div className="max-w-screen-2xl mx-auto px-6 py-6">
          <div className="flex items-center justify-between text-xs text-gray-600">
            <span>PCB 3D Previewer - 使用 Three.js 构建</span>
            <span>支持 Gerber RS-274X 格式</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Home;
