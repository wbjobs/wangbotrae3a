import React from 'react';
import { Layers, Eye, EyeOff, Info, RotateCcw, Play } from 'lucide-react';
import { usePCBStore } from '../store/usePCBStore';
import type { LayerType } from '../types';

const layerTypeColors: Record<LayerType, string> = {
  copper: 'bg-yellow-500',
  solder_mask: 'bg-green-600',
  silkscreen: 'bg-white',
  drill: 'bg-gray-800',
  outline: 'bg-blue-500',
  unknown: 'bg-gray-500',
};

const layerTypeNames: Record<LayerType, string> = {
  copper: '铜层',
  solder_mask: '阻焊层',
  silkscreen: '丝印层',
  drill: '钻孔',
  outline: '轮廓',
  unknown: '未知',
};

const ControlPanel: React.FC = () => {
  const { pcbData, toggleLayerVisibility, setLayerOpacity, reset, loadSample, isLoading, error } = usePCBStore();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <Layers className="w-5 h-5 text-cyan-400" />
          图层控制
        </h2>
        <button
          onClick={reset}
          className="p-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-300 hover:text-white transition-colors"
          title="重置"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {!pcbData && (
        <div className="p-4 rounded-xl bg-gradient-to-br from-cyan-500/10 to-blue-500/10 border border-cyan-500/30">
          <p className="text-sm text-gray-300 mb-3">没有加载 PCB 数据</p>
          <button
            onClick={loadSample}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-white font-medium transition-colors"
          >
            <Play className="w-4 h-4" />
            加载示例 PCB
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
          {error}
        </div>
      )}

      {isLoading && (
        <div className="flex items-center justify-center py-8">
          <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          <span className="ml-3 text-gray-400">处理中...</span>
        </div>
      )}

      {pcbData && (
        <>
          <div className="space-y-3">
            {pcbData.layers.map((layer) => (
              <div
                key={layer.id}
                className="p-3 rounded-xl bg-gray-800/50 border border-gray-700 hover:border-gray-600 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-4 h-4 rounded-full ${layerTypeColors[layer.type]}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{layer.name}</p>
                    <p className="text-xs text-gray-500">{layerTypeNames[layer.type]}</p>
                  </div>
                  <button
                    onClick={() => toggleLayerVisibility(layer.id)}
                    className="p-2 rounded-lg hover:bg-gray-700 transition-colors"
                  >
                    {layer.visible ? (
                      <Eye className="w-4 h-4 text-cyan-400" />
                    ) : (
                      <EyeOff className="w-4 h-4 text-gray-500" />
                    )}
                  </button>
                </div>
                {layer.visible && (
                  <div className="mt-3">
                    <label className="text-xs text-gray-500 mb-1 block">不透明度</label>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.1"
                      value={layer.opacity}
                      onChange={(e) => setLayerOpacity(layer.id, parseFloat(e.target.value))}
                      className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl bg-gray-800/50 border border-gray-700">
            <h3 className="text-sm font-medium text-white flex items-center gap-2 mb-3">
              <Info className="w-4 h-4 text-cyan-400" />
              PCB 信息
            </h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-gray-500">宽度</p>
                <p className="text-white font-mono">{pcbData.width.toFixed(2)} {pcbData.units}</p>
              </div>
              <div>
                <p className="text-gray-500">高度</p>
                <p className="text-white font-mono">{pcbData.height.toFixed(2)} {pcbData.units}</p>
              </div>
              <div>
                <p className="text-gray-500">图层数</p>
                <p className="text-white font-mono">{pcbData.layers.length}</p>
              </div>
              <div>
                <p className="text-gray-500">钻孔数</p>
                <p className="text-white font-mono">{pcbData.holes.length}</p>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="p-4 rounded-xl bg-gray-800/30 border border-gray-700/50">
        <h3 className="text-sm font-medium text-gray-400 mb-2">操作提示</h3>
        <ul className="text-xs text-gray-500 space-y-1">
          <li>• 左键拖动：旋转视角</li>
          <li>• 右键拖动：平移视角</li>
          <li>• 滚轮：缩放</li>
        </ul>
      </div>
    </div>
  );
};

export default ControlPanel;
