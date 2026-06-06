import { useFluidStore } from '@/store/fluidStore';
import { GpuContext } from './gpuContext';
import { SphSolver } from './sphSolver';
import { SurfaceReconstructor } from './surfaceReconstructor';
import { Renderer } from './renderer';
import { Camera } from './camera';

export class SimulationEngine {
  gpuContext!: GpuContext;
  sphSolver!: SphSolver;
  surfaceReconstructor!: SurfaceReconstructor;
  renderer!: Renderer;
  camera!: Camera;
  animationFrameId = 0;
  private running = false;
  private lastTime = 0;
  private frameCount = 0;
  private fpsAccum = 0;
  private time = 0;

  static async create(canvas: HTMLCanvasElement): Promise<SimulationEngine> {
    const engine = new SimulationEngine();

    try {
      engine.gpuContext = await GpuContext.create(canvas);
      useFluidStore.getState().setWebgpuReady(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      useFluidStore.getState().setWebgpuReady(false, message);
      throw err;
    }

    const device = engine.gpuContext.device;

    engine.sphSolver = new SphSolver(device);
    engine.surfaceReconstructor = new SurfaceReconstructor(device);
    engine.renderer = new Renderer(device, engine.gpuContext.context, engine.gpuContext.format);

    const store = useFluidStore.getState();
    engine.camera = new Camera(store.camera);

    engine.syncFromStore();

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = width;
    canvas.height = height;
    engine.renderer.resize(width, height);

    return engine;
  }

  resize(width: number, height: number): void {
    this.gpuContext.canvas.width = width;
    this.gpuContext.canvas.height = height;
    this.renderer.resize(width, height);
  }

  syncFromStore(): void {
    const store = useFluidStore.getState();
    this.sphSolver.updateParams(store.simulation, store.surface, store.collider);
    this.camera.mode = store.camera.mode;
    this.camera.fov = store.camera.fov;
    this.camera.near = store.camera.near;
    this.camera.far = store.camera.far;
  }

  updatePerfToStore(): void {
    const store = useFluidStore.getState();
    useFluidStore.getState().setPerf({
      particleCount: this.sphSolver.particleCount,
    });
  }

  update(): void {
    const store = useFluidStore.getState();
    if (store.ui.isPaused) return;

    this.syncFromStore();
    this.camera.update();

    const encoder = this.gpuContext.device.createCommandEncoder();

    this.sphSolver.encode(encoder);
    this.surfaceReconstructor.update(
      encoder,
      this.sphSolver.particleBuffer,
      this.sphSolver.simParamsBuffer,
      store.surface,
    );

    this.renderer.render(
      encoder,
      this.surfaceReconstructor.triangleBuffer,
      this.sphSolver.particleBuffer,
      this.surfaceReconstructor.indirectArgsBuffer,
      this.camera,
      store.render,
      this.time,
    );

    this.gpuContext.device.queue.submit([encoder.finish()]);

    this.time += store.simulation.deltaTime;
  }

  private loop = (): void => {
    if (!this.running) return;

    const now = performance.now();
    const dt = now - this.lastTime;
    this.lastTime = now;

    this.frameCount++;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 1000) {
      useFluidStore.getState().setPerf({
        fps: Math.round((this.frameCount * 1000) / this.fpsAccum),
        frameTime: this.fpsAccum / this.frameCount,
      });
      this.frameCount = 0;
      this.fpsAccum = 0;
    }

    this.update();
    this.animationFrameId = requestAnimationFrame(this.loop);
  };

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    const store = useFluidStore.getState();

    this.sphSolver.initParticles(store.simulation.particleCount);
    this.syncFromStore();

    this.loop();
  }

  stop(): void {
    this.running = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = 0;
    }
  }

  reset(): void {
    const store = useFluidStore.getState();
    this.sphSolver.initParticles(store.simulation.particleCount);
    this.syncFromStore();
    this.time = 0;
  }

  handleMouseDown = (e: MouseEvent): void => {
    this.lastMouseEvent = e;
  };

  handleMouseMove = (e: MouseEvent): void => {
    if (this.lastMouseEvent) {
      const dx = e.clientX - this.lastMouseEvent.clientX;
      const dy = e.clientY - this.lastMouseEvent.clientY;
      this.camera.handleMouseMove(dx, dy, e.buttons);
    }
    this.lastMouseEvent = e;
  };

  handleMouseUp = (): void => {
    this.lastMouseEvent = null;
  };

  handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.camera.handleWheel(e.deltaY);
  };

  handleKeyDown = (e: KeyboardEvent): void => {
    this.camera.handleKeyDown(e.key);
    this.camera.handleKeyDown(e.code);
  };

  handleKeyUp = (e: KeyboardEvent): void => {
    this.camera.handleKeyUp(e.key);
    this.camera.handleKeyUp(e.code);
  };

  private lastMouseEvent: MouseEvent | null = null;

  bindEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('mousedown', this.handleMouseDown);
    canvas.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('mouseleave', this.handleMouseUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  unbindEvents(canvas: HTMLCanvasElement): void {
    canvas.removeEventListener('mousedown', this.handleMouseDown);
    canvas.removeEventListener('mousemove', this.handleMouseMove);
    canvas.removeEventListener('mouseup', this.handleMouseUp);
    canvas.removeEventListener('mouseleave', this.handleMouseUp);
    canvas.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
  }

  destroy(): void {
    this.stop();
    if (this.gpuContext?.canvas) {
      this.unbindEvents(this.gpuContext.canvas);
    }
    this.sphSolver?.particleBuffer?.destroy();
    this.sphSolver?.simParamsBuffer?.destroy();
    this.sphSolver?.cellCountsBuffer?.destroy();
    this.sphSolver?.cellParticlesBuffer?.destroy();
    this.surfaceReconstructor?.scalarFieldBuffer?.destroy();
    this.surfaceReconstructor?.triangleBuffer?.destroy();
    this.surfaceReconstructor?.edgeTableBuffer?.destroy();
    this.surfaceReconstructor?.triTableBuffer?.destroy();
    this.surfaceReconstructor?.indirectArgsBuffer?.destroy();
    this.renderer?.renderParamsBuffer?.destroy();
    this.renderer?.sceneTexture?.destroy();
    this.renderer?.depthTexture?.destroy();
    this.gpuContext?.device?.destroy();
  }
}
