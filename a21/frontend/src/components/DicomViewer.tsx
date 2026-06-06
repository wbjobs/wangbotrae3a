import React, { useRef, useEffect, useState, useCallback } from 'react';
import { DicomImageData, createGrayscaleLUT, applyLUT } from '../dicomParser';
import { FramePrefetchManager } from '../prefetchManager';
import type { CacheStats } from '../frameCache';

interface DicomViewerProps {
  imageData: DicomImageData;
  onSliceChange?: (index: number) => void;
  currentSlice?: number;
  totalSlices?: number;
  prefetchManager?: FramePrefetchManager | null;
}

export const DicomViewer: React.FC<DicomViewerProps> = ({
  imageData,
  onSliceChange,
  currentSlice = 0,
  totalSlices = 1,
  prefetchManager,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [windowCenter, setWindowCenter] = useState(2048);
  const [windowWidth, setWindowWidth] = useState(4095);
  const [isDragging, setIsDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const lastPos = useRef({ x: 0, y: 0 });
  const renderTimeoutRef = useRef<number | null>(null);
  const wheelThrottleRef = useRef<number | null>(null);
  const isUnmountedRef = useRef(false);
  const [cacheStats, setCacheStats] = useState<CacheStats & { prefetched: number }>({ hits: 0, misses: 0, size: 0, prefetched: 0 });

  useEffect(() => {
    if (prefetchManager) {
      prefetchManager.setWindowLevel(windowCenter, windowWidth);
    }
  }, [windowCenter, windowWidth, prefetchManager]);

  useEffect(() => {
    if (prefetchManager) {
      prefetchManager.setTotalFrames(totalSlices);
      prefetchManager.requestPrefetch(currentSlice);
    }
  }, [currentSlice, totalSlices, prefetchManager]);

  const renderImage = useCallback(() => {
    if (isUnmountedRef.current) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const { width, height, pixelData, bitsStored } = imageData;

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    ctx.clearRect(0, 0, width, height);

    if (prefetchManager) {
      prefetchManager.renderFrame(currentSlice).then((result) => {
        if (isUnmountedRef.current || !result) return;
        const imageBitmap = new ImageData(result.rgbaData, result.width, result.height);
        ctx.putImageData(imageBitmap, 0, 0);
        setCacheStats(prefetchManager.getStats());
      });
    } else {
      const lut = createGrayscaleLUT(windowCenter, windowWidth, bitsStored);
      const rgbaData = applyLUT(pixelData, lut);
      const imageBitmap = new ImageData(rgbaData, width, height);
      ctx.putImageData(imageBitmap, 0, 0);
    }
  }, [imageData, windowCenter, windowWidth, currentSlice, prefetchManager]);

  const scheduleRender = useCallback(() => {
    if (renderTimeoutRef.current) {
      cancelAnimationFrame(renderTimeoutRef.current);
    }
    renderTimeoutRef.current = requestAnimationFrame(renderImage);
  }, [renderImage]);

  useEffect(() => {
    scheduleRender();
    return () => {
      if (renderTimeoutRef.current) {
        cancelAnimationFrame(renderTimeoutRef.current);
        renderTimeoutRef.current = null;
      }
    };
  }, [scheduleRender]);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, []);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.ctrlKey || e.metaKey) {
        const delta = e.deltaY > 0 ? 0.9 : 1.1;
        setZoom((z) => Math.max(0.1, Math.min(10, z * delta)));
      } else {
        if (wheelThrottleRef.current) {
          clearTimeout(wheelThrottleRef.current);
        }

        const direction = e.deltaY > 0 ? 1 : -1;
        const newSlice = currentSlice + direction;

        wheelThrottleRef.current = window.setTimeout(() => {
          if (onSliceChange && newSlice >= 0 && newSlice < totalSlices) {
            onSliceChange(newSlice);
          }
          wheelThrottleRef.current = null;
        }, 30);
      }
    },
    [currentSlice, totalSlices, onSliceChange]
  );

  useEffect(() => {
    return () => {
      if (wheelThrottleRef.current) {
        clearTimeout(wheelThrottleRef.current);
        wheelThrottleRef.current = null;
      }
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 0) {
      setIsDragging(true);
      lastPos.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      const dx = e.clientX - lastPos.current.x;
      const dy = e.clientY - lastPos.current.y;

      if (e.shiftKey) {
        setWindowCenter((c) => Math.max(0, Math.min(4095, c + dx)));
        setWindowWidth((w) => Math.max(1, Math.min(4095, w - dy)));
      } else {
        setOffset((o) => ({
          x: o.x + dx,
          y: o.y + dy,
        }));
      }

      lastPos.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleDoubleClick = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  return (
    <div
      ref={containerRef}
      className="dicom-viewer"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        backgroundColor: '#000',
        overflow: 'hidden',
        cursor: isDragging ? 'grabbing' : 'grab',
      }}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onDoubleClick={handleDoubleClick}
    >
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) scale(${zoom})`,
          maxWidth: '100%',
          maxHeight: '100%',
          imageRendering: 'pixelated',
        }}
      />

      <div
        style={{
          position: 'absolute',
          top: '16px',
          left: '16px',
          color: '#fff',
          fontSize: '14px',
          fontFamily: 'monospace',
          textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
          pointerEvents: 'none',
        }}
      >
        <div>Slice: {currentSlice + 1} / {totalSlices}</div>
        <div>Window: {Math.round(windowCenter)} / {Math.round(windowWidth)}</div>
        <div>Zoom: {(zoom * 100).toFixed(0)}%</div>
        {prefetchManager && (
          <div style={{ fontSize: '11px', color: '#aaa', marginTop: '4px' }}>
            Cache: {cacheStats.hits}H/{cacheStats.misses}M | {cacheStats.size}帧 | 预取{cacheStats.prefetched}
          </div>
        )}
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: '16px',
          left: '16px',
          color: '#888',
          fontSize: '12px',
          fontFamily: 'monospace',
          textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
          pointerEvents: 'none',
        }}
      >
        <div>Scroll: Change slice</div>
        <div>Ctrl+Scroll: Zoom</div>
        <div>Drag: Pan | Shift+Drag: Window/Level</div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: '1px',
          height: '20px',
          backgroundColor: 'rgba(255,255,255,0.3)',
          transform: 'translate(-50%, -50%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: '20px',
          height: '1px',
          backgroundColor: 'rgba(255,255,255,0.3)',
          transform: 'translate(-50%, -50%)',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
};
