import type { RenderParams as StoreRenderParams } from '@/store/fluidStore';
import surfaceVertCode from '@/shaders/surface_vert.wgsl?raw';
import surfaceFragCode from '@/shaders/surface_frag.wgsl?raw';
import particleVertCode from '@/shaders/particle_vert.wgsl?raw';
import particleFragCode from '@/shaders/particle_frag.wgsl?raw';
import postprocessVertCode from '@/shaders/postprocess_vert.wgsl?raw';
import postprocessFragCode from '@/shaders/postprocess_frag.wgsl?raw';
import { Camera } from './camera';

const RENDER_PARAMS_SIZE = 128;

export class Renderer {
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;

  surfacePipeline!: GPURenderPipeline;
  wireframePipeline!: GPURenderPipeline;
  particlePipeline!: GPURenderPipeline;
  postprocessPipeline!: GPURenderPipeline;

  renderParamsBuffer!: GPUBuffer;
  sceneTexture!: GPUTexture;
  sceneTextureView!: GPUTextureView;
  depthTexture!: GPUTexture;
  depthTextureView!: GPUTextureView;
  sampler!: GPUSampler;

  surfaceLayout!: GPUBindGroupLayout;
  particleLayout!: GPUBindGroupLayout;
  postprocessLayout!: GPUBindGroupLayout;

  private width = 0;
  private height = 0;

  constructor(device: GPUDevice, context: GPUCanvasContext, format: GPUTextureFormat) {
    this.device = device;
    this.context = context;
    this.format = format;
    this.createPipelines();
    this.createBuffers();
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
  }

  private createPipelines(): void {
    const surfaceVertModule = this.device.createShaderModule({ code: surfaceVertCode });
    const surfaceFragModule = this.device.createShaderModule({ code: surfaceFragCode });
    const particleVertModule = this.device.createShaderModule({ code: particleVertCode });
    const particleFragModule = this.device.createShaderModule({ code: particleFragCode });
    const postprocessVertModule = this.device.createShaderModule({ code: postprocessVertCode });
    const postprocessFragModule = this.device.createShaderModule({ code: postprocessFragCode });

    this.surfaceLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });

    this.particleLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });

    this.postprocessLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });

    const samplerLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });

    const surfacePipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.surfaceLayout],
    });

    const particlePipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.particleLayout],
    });

    const postprocessPipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.postprocessLayout, samplerLayout],
    });

    const surfaceVertexState: GPUVertexState = {
      module: surfaceVertModule,
      entryPoint: 'main',
      buffers: [],
    };

    this.surfacePipeline = this.device.createRenderPipeline({
      layout: surfacePipelineLayout,
      vertex: surfaceVertexState,
      fragment: {
        module: surfaceFragModule,
        entryPoint: 'main',
        targets: [{ format: this.format }],
      },
      primitive: {
        topology: 'triangle-list',
        cullMode: 'back',
        frontFace: 'ccw',
      },
      depthStencil: {
        depthWriteEnabled: true,
        depthCompare: 'less',
        format: 'depth24plus',
      },
    });

    this.wireframePipeline = this.device.createRenderPipeline({
      layout: surfacePipelineLayout,
      vertex: surfaceVertexState,
      fragment: {
        module: surfaceFragModule,
        entryPoint: 'main',
        targets: [{ format: this.format }],
      },
      primitive: {
        topology: 'line-list',
      },
      depthStencil: {
        depthWriteEnabled: true,
        depthCompare: 'less',
        format: 'depth24plus',
      },
    });

    this.particlePipeline = this.device.createRenderPipeline({
      layout: particlePipelineLayout,
      vertex: {
        module: particleVertModule,
        entryPoint: 'main',
        buffers: [],
      },
      fragment: {
        module: particleFragModule,
        entryPoint: 'main',
        targets: [{ format: this.format, blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
        }}],
      },
      primitive: {
        topology: 'point-list',
      },
      depthStencil: {
        depthWriteEnabled: true,
        depthCompare: 'less',
        format: 'depth24plus',
      },
    });

    this.postprocessPipeline = this.device.createRenderPipeline({
      layout: postprocessPipelineLayout,
      vertex: {
        module: postprocessVertModule,
        entryPoint: 'main',
        buffers: [],
      },
      fragment: {
        module: postprocessFragModule,
        entryPoint: 'main',
        targets: [{ format: this.format }],
      },
      primitive: {
        topology: 'triangle-list',
      },
    });
  }

  private createBuffers(): void {
    this.renderParamsBuffer = this.device.createBuffer({
      size: RENDER_PARAMS_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;

    if (this.sceneTexture) this.sceneTexture.destroy();
    if (this.depthTexture) this.depthTexture.destroy();

    this.sceneTexture = this.device.createTexture({
      size: [width, height],
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sceneTextureView = this.sceneTexture.createView();

    this.depthTexture = this.device.createTexture({
      size: [width, height],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.depthTextureView = this.depthTexture.createView();
  }

  private updateRenderParams(camera: Camera, params: StoreRenderParams, time: number): void {
    const aspect = this.width / this.height;
    const vp = camera.getViewProjectionMatrix(aspect);
    const [eyeX, eyeY, eyeZ] = camera.getEyePosition();

    const data = new ArrayBuffer(RENDER_PARAMS_SIZE);
    const view = new DataView(data);

    for (let i = 0; i < 16; i++) {
      view.setFloat32(i * 4, vp[i], true);
    }

    view.setFloat32(64, eyeX, true);
    view.setFloat32(68, eyeY, true);
    view.setFloat32(72, eyeZ, true);
    view.setFloat32(76, 0, true);

    const lightLen = Math.sqrt(0.5 * 0.5 + 0.8 * 0.8 + 0.3 * 0.3);
    view.setFloat32(80, 0.5 / lightLen, true);
    view.setFloat32(84, 0.8 / lightLen, true);
    view.setFloat32(88, 0.3 / lightLen, true);
    view.setFloat32(92, 1.0, true);

    const hex = params.fluidColor;
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    view.setFloat32(96, r, true);
    view.setFloat32(100, g, true);
    view.setFloat32(104, b, true);
    view.setFloat32(108, params.particleSize, true);

    let renderMode = 0;
    if (params.renderMode === 'particles') renderMode = 0;
    else if (params.renderMode === 'surface') renderMode = 1;
    else if (params.renderMode === 'wireframe') renderMode = 2;
    else if (params.renderMode === 'both') renderMode = 3;

    view.setFloat32(112, this.width, true);
    view.setFloat32(116, this.height, true);
    view.setFloat32(120, time, true);
    view.setFloat32(124, renderMode, true);

    this.device.queue.writeBuffer(this.renderParamsBuffer, 0, data);
  }

  render(
    encoder: GPUCommandEncoder,
    surfaceVertexData: GPUBuffer,
    particleData: GPUBuffer,
    indirectArgs: GPUBuffer,
    camera: Camera,
    renderParams: StoreRenderParams,
    time: number,
  ): void {
    this.updateRenderParams(camera, renderParams, time);

    const renderMode = renderParams.renderMode;
    const showSurface = renderMode === 'surface' || renderMode === 'wireframe' || renderMode === 'both';
    const showParticles = renderMode === 'particles' || renderMode === 'both';
    const showWireframe = renderMode === 'wireframe' || renderParams.showWireframe;

    const scenePass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.sceneTextureView,
        clearValue: { r: 0.02, g: 0.02, b: 0.05, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: this.depthTextureView,
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });

    if (showSurface) {
      const surfaceBindGroup = this.device.createBindGroup({
        layout: this.surfaceLayout,
        entries: [
          { binding: 0, resource: { buffer: this.renderParamsBuffer } },
          { binding: 1, resource: { buffer: surfaceVertexData } },
        ],
      });

      if (showWireframe) {
        scenePass.setPipeline(this.wireframePipeline);
      } else {
        scenePass.setPipeline(this.surfacePipeline);
      }
      scenePass.setBindGroup(0, surfaceBindGroup);
      scenePass.drawIndirect(indirectArgs, 0);
    }

    if (showParticles) {
      const particleBindGroup = this.device.createBindGroup({
        layout: this.particleLayout,
        entries: [
          { binding: 0, resource: { buffer: this.renderParamsBuffer } },
          { binding: 1, resource: { buffer: particleData } },
        ],
      });

      scenePass.setPipeline(this.particlePipeline);
      scenePass.setBindGroup(0, particleBindGroup);
      scenePass.draw(renderParams.particleSize > 0 ? undefined : 0);
    }

    scenePass.end();

    const samplerBindGroup = this.device.createBindGroup({
      layout: this.device.createBindGroupLayout({
        entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }],
      }),
      entries: [{ binding: 0, resource: this.sampler }],
    });

    const postprocessBindGroup = this.device.createBindGroup({
      layout: this.postprocessLayout,
      entries: [
        { binding: 0, resource: this.sceneTextureView },
        { binding: 1, resource: { buffer: this.renderParamsBuffer } },
      ],
    });

    const outputTexture = this.context.getCurrentTexture();

    const postPass = encoder.beginRenderPass({
      colorAttachments: [{
        view: outputTexture.createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });

    postPass.setPipeline(this.postprocessPipeline);
    postPass.setBindGroup(0, postprocessBindGroup);
    postPass.setBindGroup(1, samplerBindGroup);
    postPass.draw(3);
    postPass.end();
  }
}
