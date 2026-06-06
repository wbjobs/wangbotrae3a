import { useEffect, useState } from 'react';
import { Cpu, Play, Square, CheckCircle2, Settings } from 'lucide-react';
import type { ModelInfo } from '../types';
import { modelAPI } from '../ipc/renderer';
import { GPUStatusCard } from '../components/model/GPUStatusCard';
import { ModelWarmupCard } from '../components/model/ModelWarmupCard';

export function ModelPage() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loadingModel, setLoadingModel] = useState<string | null>(null);
  const [params, setParams] = useState({
    maxTokens: 2048,
    temperature: 0.7,
    topP: 0.9
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    await loadModels();
  };

  const loadModels = async () => {
    const modelList = await modelAPI.getList();
    setModels(modelList);
  };

  const handleLoadModel = async (modelId: string) => {
    setLoadingModel(modelId);
    await modelAPI.load(modelId);
    await loadModels();
    setLoadingModel(null);
  };

  const handleUnloadModel = async () => {
    await modelAPI.unload();
    await loadModels();
  };

  const handleWarmupComplete = () => {
    loadModels();
  };

  return (
    <div className="min-h-screen bg-gray-950 p-8">
      <div className="max-w-6xl mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white mb-2">模型配置</h1>
          <p className="text-gray-400">管理本地模型和推理参数</p>
        </div>

        {/* GPU 状态和模型预热卡片 */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <GPUStatusCard autoRefresh={true} />
          <ModelWarmupCard onWarmupComplete={handleWarmupComplete} />
        </div>

        {/* 推理参数 */}
        <div className="bg-gray-800 rounded-xl p-6 border border-gray-700 mb-8">
          <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
            <Settings size={20} />
            推理参数
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label className="block text-gray-400 text-sm mb-2">
                Max Tokens: {params.maxTokens}
              </label>
              <input
                type="range"
                min="256"
                max="4096"
                step="256"
                value={params.maxTokens}
                onChange={(e) => setParams({ ...params, maxTokens: parseInt(e.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>
            <div>
              <label className="block text-gray-400 text-sm mb-2">
                Temperature: {params.temperature}
              </label>
              <input
                type="range"
                min="0"
                max="2"
                step="0.1"
                value={params.temperature}
                onChange={(e) => setParams({ ...params, temperature: parseFloat(e.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>
            <div>
              <label className="block text-gray-400 text-sm mb-2">
                Top P: {params.topP}
              </label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={params.topP}
                onChange={(e) => setParams({ ...params, topP: parseFloat(e.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>
          </div>
        </div>

        {/* 可用模型列表 */}
        <div className="bg-gray-800 rounded-xl border border-gray-700 overflow-hidden">
          <div className="p-6 border-b border-gray-700">
            <h2 className="text-lg font-semibold text-white">可用模型</h2>
          </div>
          <div className="divide-y divide-gray-700">
            {models.map((model) => (
              <div key={model.id} className="p-4 flex items-center justify-between hover:bg-gray-700/30 transition-colors">
                <div className="flex items-center gap-4">
                  <div className="p-2 bg-gray-700 rounded-lg">
                    <Cpu size={24} className={model.loaded ? 'text-green-400' : 'text-gray-500'} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-white font-medium">{model.name}</h3>
                      {model.loaded && (
                        <span className="flex items-center gap-1 text-xs text-green-400">
                          <CheckCircle2 size={14} />
                          已加载
                        </span>
                      )}
                    </div>
                    <div className="flex gap-4 text-sm text-gray-500 mt-1">
                      <span>{model.size}</span>
                      <span>{model.quant}</span>
                    </div>
                  </div>
                </div>
                <div>
                  {model.loaded ? (
                    <button
                      onClick={handleUnloadModel}
                      className="flex items-center gap-2 px-4 py-2 bg-red-600/20 text-red-400 hover:bg-red-600/30 rounded-lg transition-colors"
                    >
                      <Square size={16} />
                      卸载
                    </button>
                  ) : (
                    <button
                      onClick={() => handleLoadModel(model.id)}
                      disabled={loadingModel !== null}
                      className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg transition-colors"
                    >
                      {loadingModel === model.id ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          加载中...
                        </>
                      ) : (
                        <>
                          <Play size={16} />
                          加载
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
