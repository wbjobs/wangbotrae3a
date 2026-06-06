import { useCallback } from 'react';
import { useFluidStore } from '@/store/fluidStore';
import type { RenderMode, ColliderType } from '@/store/fluidStore';

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const progress = ((value - min) / (max - min)) * 100;
  return (
    <div className="mb-3">
      <div className="flex justify-between items-center mb-1.5">
        <span className="param-label">{label}</span>
        <span className="param-value">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--progress': `${progress}%` } as React.CSSProperties}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex justify-between items-center mb-3">
      <span className="param-label">{label}</span>
      <button
        className={`relative w-10 h-5 rounded-full transition-colors duration-300 ${
          value ? 'bg-fluid-primary' : 'bg-background-tertiary'
        }`}
        onClick={() => onChange(!value)}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-300 ${
            value ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

function PhysicsTab() {
  const simulation = useFluidStore((s) => s.simulation);
  const setSimulation = useFluidStore((s) => s.setSimulation);
  const resetSimulation = useFluidStore((s) => s.resetSimulation);

  return (
    <div className="space-y-1">
      <Slider label="Particle Count" value={simulation.particleCount} min={1000} max={50000} step={1000} onChange={(v) => setSimulation({ particleCount: v })} />
      <p className="text-[10px] text-gray-600 -mt-2 mb-2">Changes require reset</p>
      <Slider label="Gravity" value={simulation.gravity} min={-20} max={0} step={0.1} onChange={(v) => setSimulation({ gravity: v })} />
      <Slider label="Smoothing Radius" value={simulation.smoothingRadius} min={0.01} max={0.2} step={0.01} onChange={(v) => setSimulation({ smoothingRadius: v })} />
      <Slider label="Rest Density" value={simulation.restDensity} min={100} max={3000} step={50} onChange={(v) => setSimulation({ restDensity: v })} />
      <Slider label="Stiffness" value={simulation.stiffness} min={100} max={5000} step={100} onChange={(v) => setSimulation({ stiffness: v })} />
      <Slider label="Viscosity" value={simulation.viscosity} min={0} max={1} step={0.01} onChange={(v) => setSimulation({ viscosity: v })} />
      <Slider label="Surface Tension" value={simulation.surfaceTension} min={0} max={1} step={0.01} onChange={(v) => setSimulation({ surfaceTension: v })} />
      <div className="pt-3">
        <button className="btn-primary w-full text-sm" onClick={resetSimulation}>Reset</button>
      </div>
    </div>
  );
}

function SurfaceTab() {
  const surface = useFluidStore((s) => s.surface);
  const setSurface = useFluidStore((s) => s.setSurface);

  return (
    <div className="space-y-1">
      <Slider label="Surface Threshold" value={surface.surfaceThreshold} min={0.1} max={2.0} step={0.05} onChange={(v) => setSurface({ surfaceThreshold: v })} />
      <Slider label="Grid Resolution" value={surface.gridResolution} min={16} max={128} step={8} onChange={(v) => setSurface({ gridResolution: v })} />
      <Slider label="Simplify Level" value={surface.simplifyLevel} min={0} max={1} step={0.05} onChange={(v) => setSurface({ simplifyLevel: v })} />
    </div>
  );
}

function RenderTab() {
  const render = useFluidStore((s) => s.render);
  const setRender = useFluidStore((s) => s.setRender);

  const modes: { value: RenderMode; label: string }[] = [
    { value: 'particles', label: 'Particles' },
    { value: 'surface', label: 'Surface' },
    { value: 'wireframe', label: 'Wireframe' },
    { value: 'both', label: 'Both' },
  ];

  return (
    <div className="space-y-1">
      <div className="mb-3">
        <span className="param-label">Render Mode</span>
        <div className="flex gap-1 mt-1.5">
          {modes.map((m) => (
            <button
              key={m.value}
              className={`flex-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                render.renderMode === m.value ? 'btn-active' : 'bg-background-tertiary text-gray-400 hover:text-white'
              }`}
              onClick={() => setRender({ renderMode: m.value })}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <Toggle label="Show Bloom" value={render.showBloom} onChange={(v) => setRender({ showBloom: v })} />
      <Slider label="Particle Size" value={render.particleSize} min={0.005} max={0.05} step={0.005} onChange={(v) => setRender({ particleSize: v })} />
      <div className="mb-3">
        <div className="flex justify-between items-center mb-1.5">
          <span className="param-label">Fluid Color</span>
          <span className="param-value">{render.fluidColor}</span>
        </div>
        <input
          type="color"
          value={render.fluidColor}
          onChange={(e) => setRender({ fluidColor: e.target.value })}
          className="w-full h-8 rounded-lg cursor-pointer bg-background-tertiary border border-accent-border"
        />
      </div>
    </div>
  );
}

function BoundaryTab() {
  const collider = useFluidStore((s) => s.collider);
  const setCollider = useFluidStore((s) => s.setCollider);

  const colliderTypes: { value: ColliderType; label: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'sphere', label: 'Sphere' },
    { value: 'box', label: 'Box' },
  ];

  return (
    <div className="space-y-1">
      <div className="mb-3">
        <span className="param-label">Collider Type</span>
        <select
          value={collider.type}
          onChange={(e) => setCollider({ type: e.target.value as ColliderType })}
          className="w-full mt-1.5"
        >
          {colliderTypes.map((ct) => (
            <option key={ct.value} value={ct.value}>{ct.label}</option>
          ))}
        </select>
      </div>
      <Slider label="Collider Size" value={collider.size} min={0.1} max={2.0} step={0.1} onChange={(v) => setCollider({ size: v })} />
      <Slider label="Restitution" value={collider.restitution} min={0} max={1} step={0.05} onChange={(v) => setCollider({ restitution: v })} />
    </div>
  );
}

const tabs = [
  { key: 'physics' as const, label: 'Physics' },
  { key: 'surface' as const, label: 'Surface' },
  { key: 'render' as const, label: 'Render' },
  { key: 'boundary' as const, label: 'Boundary' },
];

export default function ParamPanel() {
  const panelOpen = useFluidStore((s) => s.ui.panelOpen);
  const activeTab = useFluidStore((s) => s.ui.activeTab);
  const setUI = useFluidStore((s) => s.setUI);
  const togglePanel = useFluidStore((s) => s.togglePanel);

  const handleTabChange = useCallback(
    (tab: 'physics' | 'surface' | 'render' | 'boundary') => {
      setUI({ activeTab: tab });
    },
    [setUI],
  );

  if (!panelOpen) {
    return (
      <button
        onClick={togglePanel}
        className="absolute right-0 top-1/2 -translate-y-1/2 glass-panel glow-border w-8 h-20 flex items-center justify-center rounded-l-xl transition-all duration-300 hover:w-10"
      >
        <svg className="w-4 h-4 text-fluid-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
      </button>
    );
  }

  return (
    <div className="absolute right-0 top-0 h-full w-80 glass-panel glow-border rounded-l-xl flex flex-col transition-all duration-300">
      <div className="flex items-center justify-between p-4 border-b border-accent-border">
        <h2 className="font-display font-bold text-sm glow-text">Fluid Simulation</h2>
        <button
          onClick={togglePanel}
          className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-background-tertiary transition-colors"
        >
          <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      <div className="flex border-b border-accent-border">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            className={`flex-1 py-2 text-xs font-display font-medium transition-all duration-200 ${
              activeTab === tab.key
                ? 'text-fluid-primary border-b-2 border-fluid-primary'
                : 'text-gray-500 hover:text-gray-300'
            }`}
            onClick={() => handleTabChange(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 scrollbar-thin">
        {activeTab === 'physics' && <PhysicsTab />}
        {activeTab === 'surface' && <SurfaceTab />}
        {activeTab === 'render' && <RenderTab />}
        {activeTab === 'boundary' && <BoundaryTab />}
      </div>
    </div>
  );
}
