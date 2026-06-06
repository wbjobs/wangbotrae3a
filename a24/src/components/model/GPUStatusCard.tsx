import { useEffect, useState } from 'react';
import { Cpu, Thermometer, HardDrive, Gauge } from 'lucide-react';
import type { GPUStatus } from '../../types/electron';
import { modelAPI } from '../../ipc/renderer';

interface GPUStatusCardProps {
  autoRefresh?: boolean;
  refreshInterval?: number;
}

export function GPUStatusCard({ autoRefresh = true, refreshInterval = 2000 }: GPUStatusCardProps) {
  const [status, setStatus] = useState<GPUStatus>({
    memoryUsed: 0,
    memoryTotal: 24576,
    temperature: 0
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const gpuStatus = await modelAPI.getDetailedGPUStatus();
        setStatus(gpuStatus);
        setLoading(false);
      } catch (err) {
        console.error('Failed to fetch GPU status:', err);
        setLoading(false);
      }
    };

    fetchStatus();

    if (autoRefresh) {
      modelAPI.onGPUStatus((newStatus) => {
        setStatus(newStatus);
        setLoading(false);
      });
    }

    return () => {
      // Cleanup handled by electronAPI
    };
  }, [autoRefresh]);

  const memoryPercent = status.memoryTotal > 0 
    ? (status.memoryUsed / status.memoryTotal) * 100 
    : 0;

  const getMemoryColor = () => {
    if (memoryPercent > 90) return 'bg-red-500';
    if (memoryPercent > 70) return 'bg-yellow-500';
    return 'bg-green-500';
  };

  const getTemperatureColor = () => {
    if (status.temperature > 85) return 'text-red-400';
    if (status.temperature > 70) return 'text-yellow-400';
    return 'text-green-400';
  };

  const formatMB = (mb: number) => {
    if (mb >= 1024) {
      return `${(mb / 1024).toFixed(1)} GB`;
    }
    return `${mb} MB`;
  };

  if (loading) {
    return (
      <div className="bg-gray-800 rounded-xl p-5 border border-gray-700">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-gray-700 rounded w-1/3"></div>
          <div className="h-4 bg-gray-700 rounded w-full"></div>
          <div className="grid grid-cols-3 gap-4">
            <div className="h-20 bg-gray-700 rounded-lg"></div>
            <div className="h-20 bg-gray-700 rounded-lg"></div>
            <div className="h-20 bg-gray-700 rounded-lg"></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gray-800 rounded-xl p-5 border border-gray-700">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Cpu className="text-blue-400" size={24} />
          <h3 className="text-lg font-semibold text-white">GPU 状态</h3>
        </div>
        {status.modelLoaded !== undefined && (
          <span className={`px-2 py-1 rounded-full text-xs font-medium ${
            status.modelLoaded 
              ? 'bg-green-500/20 text-green-400' 
              : 'bg-gray-600/50 text-gray-400'
          }`}>
            {status.modelLoaded ? '模型已加载' : '模型未加载'}
          </span>
        )}
      </div>

      {/* VRAM 进度条 */}
      <div className="mb-5">
        <div className="flex justify-between items-center mb-2">
          <span className="text-gray-400 text-sm flex items-center gap-1">
            <HardDrive size={14} />
            显存占用
          </span>
          <span className="text-white font-medium">
            {formatMB(status.memoryUsed)} / {formatMB(status.memoryTotal)}
          </span>
        </div>
        <div className="h-4 bg-gray-700 rounded-full overflow-hidden">
          <div
            className={`h-full ${getMemoryColor()} transition-all duration-500 ease-out rounded-full`}
            style={{ width: `${memoryPercent}%` }}
          ></div>
        </div>
        <div className="flex justify-between mt-1">
          <span className="text-xs text-gray-500">{memoryPercent.toFixed(1)}%</span>
          {status.gpuCount !== undefined && (
            <span className="text-xs text-gray-500">
              <Gauge size={12} className="inline mr-1" />
              {status.gpuCount} 个 GPU
            </span>
          )}
        </div>
      </div>

      {/* 详细指标 */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-gray-900/50 rounded-lg p-3">
          <div className="text-gray-500 text-xs mb-1">已用显存</div>
          <div className="text-white font-bold text-lg">
            {formatMB(status.memoryUsed)}
          </div>
        </div>
        <div className="bg-gray-900/50 rounded-lg p-3">
          <div className="text-gray-500 text-xs mb-1">总显存</div>
          <div className="text-white font-bold text-lg">
            {formatMB(status.memoryTotal)}
          </div>
        </div>
        <div className="bg-gray-900/50 rounded-lg p-3">
          <div className="text-gray-500 text-xs mb-1 flex items-center gap-1">
            <Thermometer size={12} />
            温度
          </div>
          <div className={`font-bold text-lg ${getTemperatureColor()}`}>
            {status.temperature}°C
          </div>
        </div>
      </div>

      {/* 时间戳 */}
      {status.timestamp && (
        <div className="mt-3 text-right">
          <span className="text-xs text-gray-600">
            更新于 {new Date(status.timestamp).toLocaleTimeString()}
          </span>
        </div>
      )}
    </div>
  );
}
