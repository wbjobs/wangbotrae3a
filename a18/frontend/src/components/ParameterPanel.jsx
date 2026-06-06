import React, { useState } from 'react';
import {
  Settings,
  Play,
  ChevronRight,
  Palette,
  Sun,
  Zap,
  Sliders,
  Download,
  AlertTriangle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store.js';

function ParameterPanel() {
  const navigate = useNavigate();
  const {
    jobId,
    taskId,
    taskStatus,
    isEstimating,
    error,
    startEstimation
  } = useAppStore();

  const [params, setParams] = useState({
    brdf_type: 'ggx',
    num_iterations: 500,
    learning_rate: 0.01,
    optimize_lights: true,
    export_formats: ['materialx', 'json'],
    use_multimaterial: false,
    num_materials: 3,
    use_clustering: true,
    use_multiscale: true,
    initial_params: {
      base_color: [0.5, 0.5, 0.5],
      roughness: [0.5],
      metallic: [0.0]
    }
  });

  const handleParamChange = (key, value) => {
    setParams(prev => ({ ...prev, [key]: value }));
  };

  const handleInitialParamChange = (key, value) => {
    setParams(prev => ({
      ...prev,
      initial_params: { ...prev.initial_params, [key]: value }
    }));
  };

  const handleExportFormatToggle = (format) => {
    setParams(prev => {
      const formats = prev.export_formats.includes(format)
        ? prev.export_formats.filter(f => f !== format)
        : [...prev.export_formats, format];
      return { ...prev, export_formats: formats };
    });
  };

  const handleStart = async () => {
    try {
      await startEstimation(params);
      navigate('/viewer');
    } catch (err) {
      console.error('Failed to start estimation:', err);
    }
  };

  if (!jobId) {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-8 text-center">
        <AlertTriangle className="w-12 h-12 text-yellow-500 mx-auto mb-4" />
        <h3 className="text-lg font-semibold text-slate-200 mb-2">请先上传图片</h3>
        <p className="text-slate-400 mb-4">在配置参数之前，请先上传至少8张多视角照片</p>
        <button
          onClick={() => navigate('/')}
          className="px-6 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg font-medium transition-colors"
        >
          前往上传
        </button>
      </div>
    );
  }

  const brdfOptions = [
    { value: 'lambertian', label: 'Lambertian', desc: '漫反射模型，适合粗糙无光泽表面' },
    { value: 'ggx', label: 'GGX', desc: '微表面模型，适合大多数材质，支持金属度和粗糙度' },
    { value: 'disney_principled', label: 'Disney Principled', desc: '迪士尼原则BRDF，最完整的PBR模型' }
  ];

  const exportFormats = [
    { value: 'materialx', label: 'MaterialX', desc: '工业标准材质交换格式' },
    { value: 'mdl', label: 'MDL', desc: 'NVIDIA材质定义语言' },
    { value: 'gltf', label: 'glTF', desc: 'WebGL友好的3D格式' },
    { value: 'json', label: 'JSON', desc: '结构化元数据' },
    { value: 'substance_painter', label: 'Substance Painter', desc: 'Adobe Substance Painter项目' },
    { value: 'unreal', label: 'Unreal Engine', desc: 'Unreal Engine 5材质' },
    { value: 'unity', label: 'Unity', desc: 'Unity材质' }
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-purple-500/20 rounded-lg">
              <Sliders className="w-5 h-5 text-purple-400" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-200">BRDF 模型选择</h3>
              <p className="text-sm text-slate-400">选择用于渲染的双向反射分布函数</p>
            </div>
          </div>

          <div className="space-y-3">
            {brdfOptions.map(option => (
              <label
                key={option.value}
                className={`flex items-start gap-3 p-4 rounded-lg border cursor-pointer transition-all ${
                  params.brdf_type === option.value
                    ? 'border-primary-500 bg-primary-500/10'
                    : 'border-slate-600 hover:border-slate-500'
                }`}
              >
                <input
                  type="radio"
                  name="brdf_type"
                  value={option.value}
                  checked={params.brdf_type === option.value}
                  onChange={(e) => handleParamChange('brdf_type', e.target.value)}
                  className="mt-1 accent-primary-500"
                />
                <div className="flex-1">
                  <div className="font-medium text-slate-200">{option.label}</div>
                  <div className="text-sm text-slate-400">{option.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-pink-500/20 rounded-lg">
              <Palette className="w-5 h-5 text-pink-400" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-200">多材质设置</h3>
              <p className="text-sm text-slate-400">支持多材质分割和用户约束</p>
            </div>
          </div>

          <div className="space-y-4">
            <label className="flex items-center gap-3 p-3 bg-slate-700/50 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={params.use_multimaterial}
                onChange={(e) => handleParamChange('use_multimaterial', e.target.checked)}
                className="w-5 h-5 accent-primary-500 rounded"
              />
              <div className="flex-1">
                <div className="font-medium text-slate-200">启用多材质估计</div>
                <div className="text-sm text-slate-400">自动分割和估计多种材质（最多5种）</div>
              </div>
            </label>

            {params.use_multimaterial && (
              <>
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-sm font-medium text-slate-300">材质数量</label>
                    <span className="text-sm font-mono text-primary-400">{params.num_materials}</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    step="1"
                    value={params.num_materials}
                    onChange={(e) => handleParamChange('num_materials', parseInt(e.target.value))}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-slate-500 mt-1">
                    <span>1种</span>
                    <span>5种</span>
                  </div>
                </div>

                <label className="flex items-center gap-3 p-3 bg-slate-700/50 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={params.use_clustering}
                    onChange={(e) => handleParamChange('use_clustering', e.target.checked)}
                    className="w-5 h-5 accent-primary-500 rounded"
                  />
                  <div className="flex-1">
                    <div className="font-medium text-slate-200">自动材质聚类</div>
                    <div className="text-sm text-slate-400">自动合并参数相似的材质</div>
                  </div>
                </label>
              </>
            )}

            <label className="flex items-center gap-3 p-3 bg-slate-700/50 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={params.use_multiscale}
                onChange={(e) => handleParamChange('use_multiscale', e.target.checked)}
                className="w-5 h-5 accent-primary-500 rounded"
              />
              <div className="flex-1">
                <div className="font-medium text-slate-200">多尺度优化</div>
                <div className="text-sm text-slate-400">先低分辨率后高分辨率，加速收敛</div>
              </div>
            </label>
          </div>
        </div>

        <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-blue-500/20 rounded-lg">
              <Settings className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-200">优化参数</h3>
              <p className="text-sm text-slate-400">配置逆向优化算法参数</p>
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-sm font-medium text-slate-300">迭代次数</label>
                <span className="text-sm font-mono text-primary-400">{params.num_iterations}</span>
              </div>
              <input
                type="range"
                min="100"
                max="2000"
                step="50"
                value={params.num_iterations}
                onChange={(e) => handleParamChange('num_iterations', parseInt(e.target.value))}
                className="w-full"
              />
              <div className="flex justify-between text-xs text-slate-500 mt-1">
                <span>100 (快)</span>
                <span>2000 (精确)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-sm font-medium text-slate-300">学习率</label>
                <span className="text-sm font-mono text-primary-400">{params.learning_rate}</span>
              </div>
              <input
                type="range"
                min="0.001"
                max="0.1"
                step="0.001"
                value={params.learning_rate}
                onChange={(e) => handleParamChange('learning_rate', parseFloat(e.target.value))}
                className="w-full"
              />
              <div className="flex justify-between text-xs text-slate-500 mt-1">
                <span>0.001 (稳定)</span>
                <span>0.1 (快速)</span>
              </div>
            </div>

            <label className="flex items-center gap-3 p-3 bg-slate-700/50 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={params.optimize_lights}
                onChange={(e) => handleParamChange('optimize_lights', e.target.checked)}
                className="w-5 h-5 accent-primary-500 rounded"
              />
              <div className="flex-1">
                <div className="font-medium text-slate-200 flex items-center gap-2">
                  <Sun className="w-4 h-4 text-yellow-400" />
                  未知光源估计
                </div>
                <div className="text-sm text-slate-400">自动估计场景中的光源位置和强度</div>
              </div>
            </label>
          </div>
        </div>

        <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-orange-500/20 rounded-lg">
              <Palette className="w-5 h-5 text-orange-400" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-200">初始材质参数</h3>
              <p className="text-sm text-slate-400">设置优化的初始猜测值</p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                基础颜色 (Base Color)
              </label>
              <div className="flex gap-2">
                {[0, 1, 2].map(channel => (
                  <div key={channel} className="flex-1">
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.01"
                      value={params.initial_params.base_color[channel]}
                      onChange={(e) => {
                        const newColor = [...params.initial_params.base_color];
                        newColor[channel] = parseFloat(e.target.value);
                        handleInitialParamChange('base_color', newColor);
                      }}
                      className="w-full"
                    />
                  </div>
                ))}
              </div>
              <div
                className="mt-2 h-8 rounded-lg border border-slate-600"
                style={{
                  backgroundColor: `rgb(${params.initial_params.base_color.map(c => Math.round(c * 255)).join(',')})`
                }}
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-sm font-medium text-slate-300">粗糙度 (Roughness)</label>
                <span className="text-sm font-mono text-primary-400">{params.initial_params.roughness[0].toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={params.initial_params.roughness[0]}
                onChange={(e) => handleInitialParamChange('roughness', [parseFloat(e.target.value)])}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-sm font-medium text-slate-300">金属度 (Metallic)</label>
                <span className="text-sm font-mono text-primary-400">{params.initial_params.metallic[0].toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={params.initial_params.metallic[0]}
                onChange={(e) => handleInitialParamChange('metallic', [parseFloat(e.target.value)])}
                className="w-full"
              />
            </div>
          </div>
        </div>

        <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-green-500/20 rounded-lg">
              <Download className="w-5 h-5 text-green-400" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-200">导出格式</h3>
              <p className="text-sm text-slate-400">选择需要导出的材质文件格式</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {exportFormats.map(format => (
              <label
                key={format.value}
                className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer transition-all ${
                  params.export_formats.includes(format.value)
                    ? 'border-primary-500 bg-primary-500/10'
                    : 'border-slate-600 hover:border-slate-500'
                }`}
              >
                <input
                  type="checkbox"
                  checked={params.export_formats.includes(format.value)}
                  onChange={() => handleExportFormatToggle(format.value)}
                  className="w-4 h-4 accent-primary-500 rounded"
                />
                <div>
                  <div className="font-medium text-slate-200 text-sm">{format.label}</div>
                  <div className="text-xs text-slate-400">{format.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-gradient-to-r from-slate-800 to-slate-800/50 rounded-xl border border-slate-700 p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-primary-500/20 rounded-xl">
              <Zap className="w-6 h-6 text-primary-400" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-200">准备开始材质估计</h3>
              <p className="text-sm text-slate-400">
                使用 {brdfOptions.find(o => o.value === params.brdf_type)?.label} 模型，
                {params.num_iterations} 次迭代
                {params.use_multimaterial && `，${params.num_materials} 种材质`}
                {params.use_multiscale && '，多尺度优化'}
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => navigate('/')}
              className="px-5 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-lg font-medium transition-colors"
            >
              返回上传
            </button>

            <button
              onClick={handleStart}
              disabled={isEstimating || taskId || params.export_formats.length === 0}
              className="px-6 py-2.5 bg-gradient-to-r from-primary-600 to-primary-500 hover:from-primary-500 hover:to-primary-400 disabled:from-slate-600 disabled:to-slate-600 disabled:cursor-not-allowed text-white rounded-lg font-medium transition-all flex items-center gap-2 shadow-lg shadow-primary-500/25"
            >
              {isEstimating ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  启动中...
                </>
              ) : taskId ? (
                <>
                  任务已启动
                  <ChevronRight className="w-4 h-4" />
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  开始估计
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ParameterPanel;
