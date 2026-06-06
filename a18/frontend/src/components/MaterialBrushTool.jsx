import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Paintbrush,
  Eraser,
  Palette,
  RotateCcw,
  Download,
  Trash2,
  ZoomIn,
  ZoomOut,
  Move
} from 'lucide-react';
import { useAppStore } from '../store.js';

const MATERIAL_COLORS = [
  { id: 0, color: '#ef4444', name: '材质 1', rgb: [239, 68, 68] },
  { id: 1, color: '#3b82f6', name: '材质 2', rgb: [59, 130, 246] },
  { id: 2, color: '#22c55e', name: '材质 3', rgb: [34, 197, 94] },
  { id: 3, color: '#f59e0b', name: '材质 4', rgb: [245, 158, 11] },
  { id: 4, color: '#8b5cf6', name: '材质 5', rgb: [139, 92, 246] },
];

const TOOLS = [
  { id: 'brush', icon: Paintbrush, name: '笔刷' },
  { id: 'eraser', icon: Eraser, name: '橡皮擦' },
  { id: 'move', icon: Move, name: '移动' },
];

export default function MaterialBrushTool() {
  const {
    jobId,
    uploadedImages,
    currentViewIndex,
    brushConstraints,
    addBrushConstraint,
    clearBrushConstraints,
    submitConstraints,
  } = useAppStore();

  const canvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [selectedTool, setSelectedTool] = useState('brush');
  const [selectedMaterial, setSelectedMaterial] = useState(0);
  const [brushSize, setBrushSize] = useState(15);
  const [zoom, setZoom] = useState(100);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [imageLoaded, setImageLoaded] = useState(false);
  const [constraintCount, setConstraintCount] = useState(0);

  const [localConstraints, setLocalConstraints] = useState(
    Array.from({ length: 5 }, () => [])
  );

  const loadImage = useCallback(() => {
    if (!uploadedImages || uploadedImages.length === 0) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const img = new Image();
    img.onload = () => {
      const ctx = canvas.getContext('2d');
      const maxSize = 512;
      let width = img.width;
      let height = img.height;

      if (width > height && width > maxSize) {
        height = (height / width) * maxSize;
        width = maxSize;
      } else if (height > maxSize) {
        width = (width / height) * maxSize;
        height = maxSize;
      }

      canvas.width = width;
      canvas.height = height;

      if (overlayCanvasRef.current) {
        overlayCanvasRef.current.width = width;
        overlayCanvasRef.current.height = height;
      }

      ctx.drawImage(img, 0, 0, width, height);
      setImageLoaded(true);
      redrawOverlays();
    };
    img.src = uploadedImages[currentViewIndex];
  }, [uploadedImages, currentViewIndex]);

  useEffect(() => {
    loadImage();
  }, [loadImage]);

  const redrawOverlays = useCallback(() => {
    const overlayCanvas = overlayCanvasRef.current;
    if (!overlayCanvas) return;

    const ctx = overlayCanvas.getContext('2d');
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    localConstraints.forEach((coords, matId) => {
      if (coords.length === 0) return;

      ctx.fillStyle = MATERIAL_COLORS[matId].color + '60';
      ctx.strokeStyle = MATERIAL_COLORS[matId].color;
      ctx.lineWidth = 2;

      coords.forEach(([x, y]) => {
        ctx.beginPath();
        ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    });
  }, [localConstraints, brushSize]);

  useEffect(() => {
    if (imageLoaded) {
      redrawOverlays();
    }
  }, [localConstraints, imageLoaded, redrawOverlays]);

  const getCanvasCoords = (e) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    return { x: Math.round(x), y: Math.round(y) };
  };

  const handleMouseDown = (e) => {
    if (selectedTool === 'move') {
      setIsPanning(true);
      setPanStart({ x: e.clientX - panOffset.x, y: e.clientY - panOffset.y });
      return;
    }

    setIsDrawing(true);
    addPoint(e);
  };

  const handleMouseMove = (e) => {
    if (isPanning) {
      setPanOffset({
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
      return;
    }

    if (isDrawing) {
      addPoint(e);
    }
  };

  const handleMouseUp = () => {
    setIsDrawing(false);
    setIsPanning(false);
  };

  const addPoint = (e) => {
    const { x, y } = getCanvasCoords(e);
    const canvas = overlayCanvasRef.current;
    if (!canvas || x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) return;

    if (selectedTool === 'eraser') {
      setLocalConstraints(prev => {
        const newConstraints = [...prev];
        newConstraints[selectedMaterial] = newConstraints[selectedMaterial].filter(
          ([px, py]) => Math.hypot(px - x, py - y) > brushSize
        );
        return newConstraints;
      });
    } else {
      setLocalConstraints(prev => {
        const newConstraints = [...prev];
        newConstraints[selectedMaterial] = [...newConstraints[selectedMaterial], [x, y]];
        return newConstraints;
      });
    }

    setConstraintCount(prev => prev + 1);
  };

  const clearAll = () => {
    setLocalConstraints(Array.from({ length: 5 }, () => []));
    clearBrushConstraints();
    setConstraintCount(0);
  };

  const handleSubmit = async () => {
    const constraints = localConstraints
      .map((coords, materialId) => ({
        material_id: materialId,
        pixel_coordinates: coords,
        brush_radius: brushSize,
      }))
      .filter(c => c.pixel_coordinates.length > 0);

    await submitConstraints(jobId, constraints);
  };

  const handleZoomIn = () => setZoom(z => Math.min(z + 25, 300));
  const handleZoomOut = () => setZoom(z => Math.max(z - 25, 50));

  const totalConstraints = localConstraints.reduce((sum, c) => sum + c.length, 0);

  if (!uploadedImages || uploadedImages.length === 0) {
    return (
      <div className="bg-slate-800 rounded-xl p-8 text-center">
        <Palette className="w-12 h-12 text-slate-500 mx-auto mb-4" />
        <h3 className="text-lg font-medium text-slate-400 mb-2">没有可标注的图片</h3>
        <p className="text-sm text-slate-500">请先在"上传"页面上传图片序列</p>
      </div>
    );
  }

  return (
    <div className="bg-slate-800 rounded-xl overflow-hidden">
      <div className="p-4 border-b border-slate-700 flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <Paintbrush className="w-5 h-5 text-primary-400" />
            材质笔刷工具
          </h3>
          <p className="text-sm text-slate-400 mt-1">
            手动标记区域为指定材质，约束优化过程
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-slate-400">
            已标记 {totalConstraints} 个点
          </span>
        </div>
      </div>

      <div className="flex">
        <div className="w-56 bg-slate-900 p-4 border-r border-slate-700 space-y-6">
          <div>
            <h4 className="text-sm font-medium text-slate-300 mb-3">工具</h4>
            <div className="flex gap-1">
              {TOOLS.map(tool => (
                <button
                  key={tool.id}
                  onClick={() => setSelectedTool(tool.id)}
                  className={`flex-1 p-2 rounded-lg flex flex-col items-center gap-1 transition-colors ${
                    selectedTool === tool.id
                      ? 'bg-primary-600 text-white'
                      : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                  }`}
                  title={tool.name}
                >
                  <tool.icon className="w-4 h-4" />
                  <span className="text-xs">{tool.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <h4 className="text-sm font-medium text-slate-300 mb-3">笔刷大小</h4>
            <input
              type="range"
              min="5"
              max="50"
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-full accent-primary-500"
            />
            <div className="text-center text-sm text-slate-400 mt-1">
              {brushSize}px
            </div>
          </div>

          <div>
            <h4 className="text-sm font-medium text-slate-300 mb-3">材质选择</h4>
            <div className="space-y-2">
              {MATERIAL_COLORS.map(mat => (
                <button
                  key={mat.id}
                  onClick={() => setSelectedMaterial(mat.id)}
                  className={`w-full p-2 rounded-lg flex items-center gap-3 transition-colors ${
                    selectedMaterial === mat.id
                      ? 'bg-slate-600 ring-2 ring-offset-2 ring-offset-slate-900'
                      : 'bg-slate-700 hover:bg-slate-600'
                  }`}
                  style={{
                    boxShadow: selectedMaterial === mat.id ? `0 0 0 2px ${mat.color}` : 'none'
                  }}
                >
                  <div
                    className="w-6 h-6 rounded-full border-2 border-white/20"
                    style={{ backgroundColor: mat.color }}
                  />
                  <span className="text-sm">{mat.name}</span>
                  <span className="ml-auto text-xs text-slate-400">
                    {localConstraints[mat.id].length}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <h4 className="text-sm font-medium text-slate-300 mb-3">缩放</h4>
            <div className="flex gap-2">
              <button
                onClick={handleZoomOut}
                className="flex-1 p-2 bg-slate-700 hover:bg-slate-600 rounded-lg transition-colors"
              >
                <ZoomOut className="w-4 h-4 mx-auto" />
              </button>
              <span className="flex-1 flex items-center justify-center text-sm text-slate-400">
                {zoom}%
              </span>
              <button
                onClick={handleZoomIn}
                className="flex-1 p-2 bg-slate-700 hover:bg-slate-600 rounded-lg transition-colors"
              >
                <ZoomIn className="w-4 h-4 mx-auto" />
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-4 border-t border-slate-700">
            <button
              onClick={clearAll}
              className="w-full p-2 bg-red-900/50 hover:bg-red-900 text-red-300 rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              清除全部
            </button>
            <button
              onClick={handleSubmit}
              disabled={totalConstraints === 0}
              className="w-full p-2 bg-primary-600 hover:bg-primary-500 disabled:bg-slate-600 disabled:text-slate-400 text-white rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              提交约束
            </button>
          </div>
        </div>

        <div className="flex-1 p-4 bg-slate-850">
          <div className="mb-4 flex items-center gap-2">
            <span className="text-sm text-slate-400">视角:</span>
            <select
              value={currentViewIndex}
              onChange={(e) => useAppStore.getState().setCurrentViewIndex(Number(e.target.value))}
              className="bg-slate-700 rounded px-3 py-1 text-sm border-none outline-none"
            >
              {uploadedImages.map((_, i) => (
                <option key={i} value={i}>视角 {i + 1}</option>
              ))}
            </select>
          </div>

          <div
            className="relative bg-slate-900 rounded-lg overflow-hidden cursor-crosshair"
            style={{
              transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom / 100})`,
              transformOrigin: 'center center',
            }}
          >
            <canvas
              ref={canvasRef}
              className="block max-w-full"
              style={{ cursor: selectedTool === 'move' ? 'grab' : 'crosshair' }}
            />
            <canvas
              ref={overlayCanvasRef}
              className="absolute top-0 left-0"
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              style={{ pointerEvents: 'all' }}
            />
          </div>

          <div className="mt-4 p-3 bg-slate-900/50 rounded-lg">
            <h4 className="text-sm font-medium text-slate-300 mb-2">使用说明</h4>
            <ul className="text-xs text-slate-400 space-y-1">
              <li>• 选择笔刷工具，在图片上点击或拖动标记材质区域</li>
              <li>• 每种材质使用不同颜色区分，最多支持5种材质</li>
              <li>• 使用橡皮擦工具可以清除已标记的点</li>
              <li>• 标记完成后点击"提交约束"保存标记</li>
              <li>• 标记的约束将在优化过程中强制对应区域为指定材质</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
