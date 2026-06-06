export class GpuContext {
  adapter!: GPUAdapter;
  device!: GPUDevice;
  context!: GPUCanvasContext;
  format!: GPUTextureFormat;
  canvas!: HTMLCanvasElement;

  async init(canvas: HTMLCanvasElement): Promise<void> {
    this.canvas = canvas;

    if (!navigator.gpu) {
      throw new Error('WebGPU is not supported in this browser.');
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error('Failed to request WebGPU adapter.');
    }
    this.adapter = adapter;

    const device = await adapter.requestDevice();
    if (!device) {
      throw new Error('Failed to request WebGPU device.');
    }
    this.device = device;

    device.lost.then((info) => {
      console.error('WebGPU device lost:', info.message);
      if (info.reason !== 'destroyed') {
        this.init(canvas);
      }
    });

    const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!context) {
      throw new Error('Failed to get WebGPU canvas context.');
    }
    this.context = context;

    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({
      device: this.device,
      format: 'bgra8unorm',
      alphaMode: 'premultiplied',
    });
  }

  static async create(canvas: HTMLCanvasElement): Promise<GpuContext> {
    const ctx = new GpuContext();
    await ctx.init(canvas);
    return ctx;
  }
}
