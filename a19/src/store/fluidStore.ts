import { create } from 'zustand';

export type RenderMode = 'particles' | 'surface' | 'wireframe' | 'both';
export type ColliderType = 'sphere' | 'box' | 'none';
export type CameraMode = 'orbit' | 'firstPerson';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SimulationParams {
  particleCount: number;
  gravity: number;
  smoothingRadius: number;
  restDensity: number;
  stiffness: number;
  viscosity: number;
  surfaceTension: number;
  deltaTime: number;
}

export interface SurfaceParams {
  surfaceThreshold: number;
  gridResolution: number;
  simplifyLevel: number;
}

export interface RenderParams {
  renderMode: RenderMode;
  showBloom: boolean;
  showWireframe: boolean;
  particleSize: number;
  fluidColor: string;
}

export interface ColliderParams {
  type: ColliderType;
  position: Vec3;
  size: number;
  restitution: number;
}

export interface CameraParams {
  mode: CameraMode;
  fov: number;
  near: number;
  far: number;
}

export interface UIState {
  panelOpen: boolean;
  activeTab: 'physics' | 'surface' | 'render' | 'boundary';
  showHUD: boolean;
  isPaused: boolean;
}

export interface PerfStats {
  fps: number;
  frameTime: number;
  computeTime: number;
  renderTime: number;
  particleCount: number;
  triangleCount: number;
}

interface FluidStore {
  simulation: SimulationParams;
  surface: SurfaceParams;
  render: RenderParams;
  collider: ColliderParams;
  camera: CameraParams;
  ui: UIState;
  perf: PerfStats;
  webgpuReady: boolean;
  webgpuError: string | null;
  
  setSimulation: (params: Partial<SimulationParams>) => void;
  setSurface: (params: Partial<SurfaceParams>) => void;
  setRender: (params: Partial<RenderParams>) => void;
  setCollider: (params: Partial<ColliderParams>) => void;
  setCamera: (params: Partial<CameraParams>) => void;
  setUI: (params: Partial<UIState>) => void;
  setPerf: (stats: Partial<PerfStats>) => void;
  setWebgpuReady: (ready: boolean, error?: string) => void;
  
  resetSimulation: () => void;
  togglePause: () => void;
  togglePanel: () => void;
}

const defaultSimulation: SimulationParams = {
  particleCount: 20000,
  gravity: -9.81,
  smoothingRadius: 0.05,
  restDensity: 1000,
  stiffness: 2000,
  viscosity: 0.1,
  surfaceTension: 0.01,
  deltaTime: 0.0016,
};

const defaultSurface: SurfaceParams = {
  surfaceThreshold: 0.5,
  gridResolution: 64,
  simplifyLevel: 0.5,
};

const defaultRender: RenderParams = {
  renderMode: 'both',
  showBloom: true,
  showWireframe: false,
  particleSize: 0.015,
  fluidColor: '#00d4ff',
};

const defaultCollider: ColliderParams = {
  type: 'box',
  position: { x: 0, y: 0, z: 0 },
  size: 1.0,
  restitution: 0.3,
};

const defaultCamera: CameraParams = {
  mode: 'orbit',
  fov: 60,
  near: 0.1,
  far: 100,
};

const defaultUI: UIState = {
  panelOpen: true,
  activeTab: 'physics',
  showHUD: true,
  isPaused: false,
};

const defaultPerf: PerfStats = {
  fps: 0,
  frameTime: 0,
  computeTime: 0,
  renderTime: 0,
  particleCount: 0,
  triangleCount: 0,
};

export const useFluidStore = create<FluidStore>((set) => ({
  simulation: defaultSimulation,
  surface: defaultSurface,
  render: defaultRender,
  collider: defaultCollider,
  camera: defaultCamera,
  ui: defaultUI,
  perf: defaultPerf,
  webgpuReady: false,
  webgpuError: null,

  setSimulation: (params) =>
    set((state) => ({
      simulation: { ...state.simulation, ...params },
    })),

  setSurface: (params) =>
    set((state) => ({
      surface: { ...state.surface, ...params },
    })),

  setRender: (params) =>
    set((state) => ({
      render: { ...state.render, ...params },
    })),

  setCollider: (params) =>
    set((state) => ({
      collider: { ...state.collider, ...params },
    })),

  setCamera: (params) =>
    set((state) => ({
      camera: { ...state.camera, ...params },
    })),

  setUI: (params) =>
    set((state) => ({
      ui: { ...state.ui, ...params },
    })),

  setPerf: (stats) =>
    set((state) => ({
      perf: { ...state.perf, ...stats },
    })),

  setWebgpuReady: (ready, error) =>
    set({
      webgpuReady: ready,
      webgpuError: error ?? null,
    }),

  resetSimulation: () =>
    set({
      simulation: { ...defaultSimulation },
      surface: { ...defaultSurface },
    }),

  togglePause: () =>
    set((state) => ({
      ui: { ...state.ui, isPaused: !state.ui.isPaused },
    })),

  togglePanel: () =>
    set((state) => ({
      ui: { ...state.ui, panelOpen: !state.ui.panelOpen },
    })),
}));
