import { useFluidStore } from '@/store/fluidStore';

export default function HUD() {
  const showHUD = useFluidStore((s) => s.ui.showHUD);
  const perf = useFluidStore((s) => s.perf);

  if (!showHUD) return null;

  return (
    <div className="absolute top-4 left-4 glass-panel glow-border p-3 min-w-[180px]">
      <div className="space-y-1.5">
        <div className="flex justify-between gap-4">
          <span className="hud-text opacity-70">FPS</span>
          <span className="hud-text">{Math.round(perf.fps)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="hud-text opacity-70">Frame</span>
          <span className="hud-text">{perf.frameTime.toFixed(1)} ms</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="hud-text opacity-70">Compute</span>
          <span className="hud-text">{perf.computeTime.toFixed(1)} ms</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="hud-text opacity-70">Render</span>
          <span className="hud-text">{perf.renderTime.toFixed(1)} ms</span>
        </div>
        <div className="w-full h-px bg-accent-border my-1" />
        <div className="flex justify-between gap-4">
          <span className="hud-text opacity-70">Particles</span>
          <span className="hud-text">{Math.round(perf.particleCount).toLocaleString()}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="hud-text opacity-70">Triangles</span>
          <span className="hud-text">{Math.round(perf.triangleCount).toLocaleString()}</span>
        </div>
      </div>
    </div>
  );
}
