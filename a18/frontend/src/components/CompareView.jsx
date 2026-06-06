import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  GitCompare,
  MoveHorizontal,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  AlertCircle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store.js';

function ComparisonSlider({ original, rendered, sliderPosition, onSliderChange }) {
  const containerRef = useRef();
  const [isDragging, setIsDragging] = useState(false);

  const handleMouseDown = () => setIsDragging(true);
  const handleMouseUp = () => setIsDragging(false);

  const handleMouseMove = (e) => {
    if (!isDragging || !containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
    onSliderChange(percentage);
  };

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  return (
    <div
      ref={containerRef}
      className="relative w-full aspect-square bg-slate-900 rounded-lg overflow-hidden select-none"
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <img
        src={rendered}
        alt="Rendered"
        className="absolute inset-0 w-full h-full object-cover"
        draggable={false}
      />

      <div
        className="absolute inset-y-0 left-0 overflow-hidden"
        style={{ width: `${sliderPosition}%` }}
      >
        <img
          src={original}
          alt="Original"
          className="absolute inset-0 w-full h-full object-cover"
          style={{ width: `${100 * 100 / sliderPosition}%`, maxWidth: 'none' }}
          draggable={false}
        />
      </div>

      <div
        className="absolute inset-y-0 w-1 bg-white cursor-ew-resize shadow-lg"
        style={{ left: `${sliderPosition}%`, transform: 'translateX(-50%)' }}
        onMouseDown={handleMouseDown}
      >
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 bg-white rounded-full shadow-lg flex items-center justify-center">
          <MoveHorizontal className="w-5 h-5 text-slate-700" />
        </div>
      </div>

      <div className="absolute bottom-3 left-3 px-3 py-1.5 bg-black/60 rounded-full text-sm text-white font-medium">
        原始照片
      </div>
      <div className="absolute bottom-3 right-3 px-3 py-1.5 bg-primary-500/80 rounded-full text-sm text-white font-medium">
        可微分渲染
      </div>
    </div>
  );
}

function PixelDifference({ original, rendered, threshold = 0.1 }) {
  const canvasRef = useRef();

  useEffect(() => {
    if (!canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');

    const img1 = new Image();
    const img2 = new Image();

    img1.crossOrigin = 'anonymous';
    img2.crossOrigin = 'anonymous';

    img1.onload = () => {
      img2.src = rendered;
    };

    img2.onload = () => {
      canvas.width = img1.width;
      canvas.height = img1.height;

      ctx.drawImage(img1, 0, 0);
      const originalData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      ctx.drawImage(img2, 0, 0);
      const renderedData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const diffData = ctx.createImageData(canvas.width, canvas.height);

      for (let i = 0; i < originalData.data.length; i += 4) {
        const r1 = originalData.data[i] / 255;
        const g1 = originalData.data[i + 1] / 255;
        const b1 = originalData.data[i + 2] / 255;

        const r2 = renderedData.data[i] / 255;
        const g2 = renderedData.data[i + 1] / 255;
        const b2 = renderedData.data[i + 2] / 255;

        const diff = Math.sqrt(
          Math.pow(r1 - r2, 2) +
          Math.pow(g1 - g2, 2) +
          Math.pow(b1 - b2, 2)
        );

        const intensity = Math.min(1, diff / threshold);

        diffData.data[i] = Math.floor(intensity * 255);
        diffData.data[i + 1] = Math.floor((1 - intensity) * 100);
        diffData.data[i + 2] = Math.floor((1 - intensity) * 200);
        diffData.data[i + 3] = 200;
      }

      ctx.putImageData(diffData, 0, 0);
    };

    img1.src = original;
  }, [original, rendered, threshold]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full object-cover rounded-lg"
    />
  );
}

function CompareView() {
  const navigate = useNavigate();
  const { taskId, taskStatus, comparisonData, fetchComparisonData } = useAppStore();

  const [currentView, setCurrentView] = useState(0);
  const [sliderPosition, setSliderPosition] = useState(50);
  const [diffThreshold, setDiffThreshold] = useState(0.1);
  const [viewMode, setViewMode] = useState('slider');

  useEffect(() => {
    if (taskId && !comparisonData) {
      fetchComparisonData(taskId);
    }
  }, [taskId, comparisonData, fetchComparisonData]);

  const currentPair = useMemo(() => {
    if (!comparisonData?.comparison_pairs) return null;
    return comparisonData.comparison_pairs[currentView];
  }, [comparisonData, currentView]);

  const API_BASE = '/api';

  if (!taskId) {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-12 text-center">
        <AlertCircle className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
        <h3 className="text-xl font-semibold text-slate-200 mb-2">暂无任务</h3>
        <p className="text-slate-400 mb-6">请先上传图片并启动材质估计任务</p>
        <button
          onClick={() => navigate('/')}
          className="px-6 py-2.5 bg-primary-600 hover:bg-primary-500 text-white rounded-lg font-medium transition-colors"
        >
          开始新任务
        </button>
      </div>
    );
  }

  if (taskStatus !== 'completed') {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-12 text-center">
        <div className="w-16 h-16 border-4 border-slate-600 border-t-primary-500 rounded-full animate-spin mx-auto mb-4" />
        <h3 className="text-xl font-semibold text-slate-200 mb-2">
          {taskStatus === 'processing' ? '优化进行中...' : '任务准备中...'}
        </h3>
        <p className="text-slate-400">请等待任务完成后查看对比结果</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-500/20 rounded-lg">
              <GitCompare className="w-5 h-5 text-purple-400" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-200">原始照片 vs 渲染结果对比</h3>
              <p className="text-sm text-slate-400">
                视角 {currentView + 1} / {comparisonData?.comparison_pairs?.length || 0}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setViewMode('slider')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                viewMode === 'slider'
                  ? 'bg-primary-500/20 text-primary-400'
                  : 'bg-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              滑动对比
            </button>
            <button
              onClick={() => setViewMode('side')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                viewMode === 'side'
                  ? 'bg-primary-500/20 text-primary-400'
                  : 'bg-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              并排对比
            </button>
            <button
              onClick={() => setViewMode('diff')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                viewMode === 'diff'
                  ? 'bg-primary-500/20 text-primary-400'
                  : 'bg-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              差异可视化
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="lg:col-span-3">
            {currentPair && (
              <>
                {viewMode === 'slider' && (
                  <ComparisonSlider
                    original={API_BASE + currentPair.original}
                    rendered={API_BASE + currentPair.rendered}
                    sliderPosition={sliderPosition}
                    onSliderChange={setSliderPosition}
                  />
                )}

                {viewMode === 'side' && (
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <div className="text-sm text-slate-400 text-center">原始照片</div>
                      <img
                        src={API_BASE + currentPair.original}
                        alt="Original"
                        className="w-full aspect-square object-cover rounded-lg"
                      />
                    </div>
                    <div className="space-y-2">
                      <div className="text-sm text-primary-400 text-center">可微分渲染</div>
                      <img
                        src={API_BASE + currentPair.rendered}
                        alt="Rendered"
                        className="w-full aspect-square object-cover rounded-lg"
                      />
                    </div>
                  </div>
                )}

                {viewMode === 'diff' && (
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-sm text-slate-400">差异阈值</label>
                        <span className="text-sm font-mono text-primary-400">{diffThreshold.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.01"
                        max="0.5"
                        step="0.01"
                        value={diffThreshold}
                        onChange={(e) => setDiffThreshold(parseFloat(e.target.value))}
                        className="w-full"
                      />
                    </div>
                    <div className="aspect-square bg-slate-900 rounded-lg overflow-hidden">
                      <PixelDifference
                        original={API_BASE + currentPair.original}
                        rendered={API_BASE + currentPair.rendered}
                        threshold={diffThreshold}
                      />
                    </div>
                    <div className="flex items-center justify-center gap-4 text-sm">
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-4 rounded" style={{ backgroundColor: 'rgb(0, 100, 200)' }} />
                        <span className="text-slate-400">小差异</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-4 rounded" style={{ backgroundColor: 'rgb(255, 0, 0)' }} />
                        <span className="text-slate-400">大差异</span>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="space-y-4">
            <div className="bg-slate-700/50 rounded-lg p-3">
              <h4 className="text-sm font-medium text-slate-300 mb-3">选择视角</h4>
              <div className="grid grid-cols-4 gap-2">
                {comparisonData?.comparison_pairs?.map((_, index) => (
                  <button
                    key={index}
                    onClick={() => setCurrentView(index)}
                    className={`aspect-square rounded-lg overflow-hidden border-2 transition-all ${
                      currentView === index
                        ? 'border-primary-500'
                        : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={API_BASE + comparisonData.comparison_pairs[index].thumbnail || comparisonData.comparison_pairs[index].original}
                      alt={`View ${index + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>

              <div className="flex justify-between mt-4">
                <button
                  onClick={() => setCurrentView(Math.max(0, currentView - 1))}
                  disabled={currentView === 0}
                  className="p-2 bg-slate-600 hover:bg-slate-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setCurrentView(Math.min((comparisonData?.comparison_pairs?.length || 1) - 1, currentView + 1))}
                  disabled={currentView === (comparisonData?.comparison_pairs?.length || 1) - 1}
                  className="p-2 bg-slate-600 hover:bg-slate-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {comparisonData?.textures && (
              <div className="bg-slate-700/50 rounded-lg p-3">
                <h4 className="text-sm font-medium text-slate-300 mb-3 flex items-center gap-2">
                  <Eye className="w-4 h-4 text-primary-400" />
                  材质贴图预览
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  {['base_color', 'roughness', 'metallic', 'normal'].map(name => {
                    const url = comparisonData.textures[name];
                    if (!url) return null;
                    return (
                      <div key={name} className="space-y-1">
                        <div className="aspect-square rounded overflow-hidden">
                          <img
                            src={API_BASE + url}
                            alt={name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="text-xs text-slate-400 text-center">{name}</div>
                      </div>
                    );
                  })}
                </div>
                <button
                  onClick={() => navigate('/viewer')}
                  className="w-full mt-3 px-3 py-2 bg-primary-500/20 hover:bg-primary-500/30 text-primary-400 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <Eye className="w-4 h-4" />
                  查看3D预览
                </button>
              </div>
            )}

            <div className="bg-slate-700/50 rounded-lg p-3">
              <h4 className="text-sm font-medium text-slate-300 mb-3 flex items-center gap-2">
                <Download className="w-4 h-4 text-green-400" />
                下载对比图
              </h4>
              <div className="space-y-2">
                <a
                  href={currentPair ? API_BASE + currentPair.original : '#'}
                  download
                  className="flex items-center justify-between p-2 bg-slate-600/50 hover:bg-slate-600 rounded-lg transition-colors text-sm"
                >
                  <span className="text-slate-300">原始照片</span>
                  <Download className="w-4 h-4 text-slate-400" />
                </a>
                <a
                  href={currentPair ? API_BASE + currentPair.rendered : '#'}
                  download
                  className="flex items-center justify-between p-2 bg-slate-600/50 hover:bg-slate-600 rounded-lg transition-colors text-sm"
                >
                  <span className="text-slate-300">渲染结果</span>
                  <Download className="w-4 h-4 text-slate-400" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CompareView;
