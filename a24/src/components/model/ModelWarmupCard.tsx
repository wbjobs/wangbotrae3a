import { useEffect, useState } from 'react';
import { Zap, Play, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';
import type { WarmupStatus, WarmupConfig } from '../../types/electron';
import { modelAPI } from '../../ipc/renderer';

interface ModelWarmupCardProps {
  modelId?: string;
  onWarmupComplete?: () => void;
}

export function ModelWarmupCard({ modelId, onWarmupComplete }: ModelWarmupCardProps) {
  const [warmupStatus, setWarmupStatus] = useState<WarmupStatus | null>(null);
  const [config, setConfig] = useState<WarmupConfig>({
    autoWarmup: true,
    defaultModelId: null
  });
  const [inProgress, setInProgress] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const init = async () => {
      try {
        const status = await modelAPI.getWarmupStatus();
        setConfig(status.config);
        setInProgress(status.inProgress);
        setLoading(false);
      } catch (err) {
        console.error('Failed to get warmup status:', err);
        setLoading(false);
      }
    };

    init();

    modelAPI.onWarmupStatus((status) => {
      setWarmupStatus(status);
      setInProgress(status.status === 'starting' || status.status === 'loading' || status.status === 'verifying');
      
      if (status.status === 'completed' && onWarmupComplete) {
        onWarmupComplete();
      }
    });

    return () => {
      // Cleanup
    };
  }, [onWarmupComplete]);

  const handleStartWarmup = async () => {
    if (inProgress) return;
    
    setInProgress(true);
    try {
      await modelAPI.warmup(modelId);
    } catch (err) {
      console.error('Failed to start warmup:', err);
      setInProgress(false);
    }
  };

  const handleToggleAutoWarmup = async (enabled: boolean) => {
    try {
      const newConfig = await modelAPI.setWarmupConfig({ autoWarmup: enabled });
      setConfig(newConfig);
    } catch (err) {
      console.error('Failed to update warmup config:', err);
    }
  };

  const getStatusColor = () => {
    if (!warmupStatus) return 'text-gray-400';
    switch (warmupStatus.status) {
      case 'completed': return 'text-green-400';
      case 'error': return 'text-red-400';
      case 'loading':
      case 'verifying':
      case 'starting': return 'text-blue-400';
      default: return 'text-gray-400';
    }
  };

  const getStatusIcon = () => {
    if (!warmupStatus) return null;
    switch (warmupStatus.status) {
      case 'completed': return <CheckCircle size={20} className="text-green-400" />;
      case 'error': return <AlertCircle size={20} className="text-red-400" />;
      case 'loading':
      case 'verifying':
      case 'starting': return <Loader2 size={20} className="text-blue-400 animate-spin" />;
      default: return null;
    }
  };

  if (loading) {
    return (
      <div className="bg-gray-800 rounded-xl p-5 border border-gray-700">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-gray-700 rounded w-1/3"></div>
          <div className="h-20 bg-gray-700 rounded-lg"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gray-800 rounded-xl p-5 border border-gray-700">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Zap className="text-yellow-400" size={24} />
          <h3 className="text-lg font-semibold text-white">模型预热</h3>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <span className="text-sm text-gray-400">启动时自动预热</span>
          <div
            className={`relative w-11 h-6 rounded-full transition-colors ${
              config.autoWarmup ? 'bg-blue-600' : 'bg-gray-600'
            }`}
            onClick={() => handleToggleAutoWarmup(!config.autoWarmup)}
          >
            <div
              className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${
                config.autoWarmup ? 'translate-x-5' : 'translate-x-0'
              }`}
            ></div>
          </div>
        </label>
      </div>

      {/* 预热状态 */}
      {warmupStatus && (
        <div className="mb-4">
          <div className={`flex items-center gap-2 mb-3 ${getStatusColor()}`}>
            {getStatusIcon()}
            <span className="font-medium">{warmupStatus.message}</span>
          </div>

          {/* 进度条 */}
          {(warmupStatus.status === 'loading' || warmupStatus.status === 'verifying' || warmupStatus.status === 'starting') && (
            <div className="mb-3">
              <div className="h-3 bg-gray-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-purple-500 transition-all duration-300 ease-out rounded-full"
                  style={{ width: `${warmupStatus.progress}%` }}
                ></div>
              </div>
              <div className="text-right text-xs text-gray-500 mt-1">
                {warmupStatus.progress}%
              </div>
            </div>
          )}

          {/* 完成信息 */}
          {warmupStatus.status === 'completed' && warmupStatus.gpuStatus && (
            <div className="bg-green-500/10 border border-green-500/30 rounded-lg p-3">
              <div className="text-green-400 text-sm font-medium mb-1">
                ✓ 模型预热完成
              </div>
              {warmupStatus.modelName && (
                <div className="text-gray-400 text-xs">
                  模型: {warmupStatus.modelName}
                </div>
              )}
              <div className="text-gray-400 text-xs">
                显存占用: {Math.round(warmupStatus.gpuStatus.memoryUsed / 1024 * 10) / 10} GB / 
                {Math.round(warmupStatus.gpuStatus.memoryTotal / 1024 * 10) / 10} GB
              </div>
            </div>
          )}

          {/* 错误信息 */}
          {warmupStatus.status === 'error' && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3">
              <div className="text-red-400 text-sm font-medium mb-1">
                ✗ 预热失败
              </div>
              <div className="text-gray-400 text-xs">
                {warmupStatus.message}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 操作按钮 */}
      {!inProgress && !warmupStatus && (
        <button
          onClick={handleStartWarmup}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white rounded-lg font-medium transition-all duration-200 transform hover:scale-[1.02] active:scale-[0.98]"
        >
          <Play size={18} />
          立即预热模型
        </button>
      )}

      {inProgress && (
        <button
          disabled
          className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gray-700 text-gray-400 rounded-lg font-medium cursor-not-allowed"
        >
          <Loader2 size={18} className="animate-spin" />
          预热中...
        </button>
      )}

      {!inProgress && warmupStatus?.status === 'completed' && (
        <button
          onClick={handleStartWarmup}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg font-medium transition-colors"
        >
          <Play size={18} />
          重新预热
        </button>
      )}

      {/* 提示信息 */}
      {!inProgress && !warmupStatus && (
        <p className="mt-3 text-xs text-gray-500 text-center">
          提前将模型权重加载到显存中，加快首次响应速度
        </p>
      )}
    </div>
  );
}
