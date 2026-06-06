import { useRef, useEffect, useCallback } from 'react';
import { useFluidStore } from '@/store/fluidStore';
import { SimulationEngine } from '@/webgpu/simulationEngine';

export default function FluidCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<SimulationEngine | null>(null);

  const webgpuError = useFluidStore((s) => s.webgpuError);
  const setWebgpuReady = useFluidStore((s) => s.setWebgpuReady);
  const isPaused = useFluidStore((s) => s.ui.isPaused);
  const resetTrigger = useFluidStore((s) => s.simulation.particleCount);

  const simulation = useFluidStore((s) => s.simulation);
  const surface = useFluidStore((s) => s.surface);
  const render = useFluidStore((s) => s.render);
  const collider = useFluidStore((s) => s.collider);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let engine: SimulationEngine | null = null;

    SimulationEngine.create(canvas)
      .then((eng) => {
        engine = eng;
        engineRef.current = eng;
        setWebgpuReady(true);
        eng.start();
      })
      .catch((err) => {
        setWebgpuReady(false, err instanceof Error ? err.message : 'WebGPU not supported');
      });

    return () => {
      engine?.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          engineRef.current?.resize(width, height);
        }
      }
    });

    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (isPaused) {
      engine.stop();
    } else {
      engine.start();
    }
  }, [isPaused]);

  useEffect(() => {
    engineRef.current?.syncFromStore();
  }, [simulation, surface, render, collider]);

  useEffect(() => {
    engineRef.current?.reset();
  }, [resetTrigger]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!engineRef.current) return;
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!engineRef.current) return;
  }, []);

  const handleMouseUp = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!engineRef.current) return;
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!engineRef.current) return;
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!engineRef.current) return;
  }, []);

  if (webgpuError) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-background-primary">
        <div className="glass-panel glow-border p-8 text-center max-w-md">
          <h2 className="font-display text-xl font-bold text-red-400 mb-4">
            WebGPU Not Available
          </h2>
          <p className="text-gray-400 text-sm">{webgpuError}</p>
          <p className="text-gray-500 text-xs mt-4">
            Please use a browser that supports WebGPU (Chrome 113+, Edge 113+)
          </p>
        </div>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full"
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
      tabIndex={0}
    />
  );
}
