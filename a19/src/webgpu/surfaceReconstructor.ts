import type { SurfaceParams } from '@/store/fluidStore';
import scalarFieldCode from '@/shaders/scalar_field.wgsl?raw';
import marchingCubesCode from '@/shaders/marching_cubes.wgsl?raw';
import { EDGE_TABLE, TRI_TABLE } from './marchingCubesTables';

const VERTEX_SIZE = 32;

export class SurfaceReconstructor {
  device: GPUDevice;
  scalarFieldBuffer!: GPUBuffer;
  triangleBuffer!: GPUBuffer;
  edgeTableBuffer!: GPUBuffer;
  triTableBuffer!: GPUBuffer;
  indirectArgsBuffer!: GPUBuffer;

  scalarFieldPipeline!: GPUComputePipeline;
  marchingCubesPipeline!: GPUComputePipeline;

  scalarFieldLayout!: GPUBindGroupLayout;
  marchingCubesLayout!: GPUBindGroupLayout;

  scalarFieldBindGroup!: GPUBindGroup;
  marchingCubesBindGroup!: GPUBindGroup;

  vertexCount = 0;
  private gridResolution = 64;

  constructor(device: GPUDevice) {
    this.device = device;
    this.createLookupTableBuffers();
    this.createPipelines();
    this.createBuffers(this.gridResolution);
  }

  private createLookupTableBuffers(): void {
    const edgeData = new Uint32Array(EDGE_TABLE);
    this.edgeTableBuffer = this.device.createBuffer({
      size: edgeData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.edgeTableBuffer, 0, edgeData);

    const triData = new Int32Array(TRI_TABLE);
    this.triTableBuffer = this.device.createBuffer({
      size: triData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.triTableBuffer, 0, triData);
  }

  private createPipelines(): void {
    const scalarFieldModule = this.device.createShaderModule({ code: scalarFieldCode });
    const marchingCubesModule = this.device.createShaderModule({ code: marchingCubesCode });

    this.scalarFieldLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });

    this.marchingCubesLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });

    this.scalarFieldPipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.scalarFieldLayout] }),
      compute: { module: scalarFieldModule, entryPoint: 'main' },
    });

    this.marchingCubesPipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.marchingCubesLayout] }),
      compute: { module: marchingCubesModule, entryPoint: 'main' },
    });
  }

  private createBuffers(gridResolution: number): void {
    const voxelCount = gridResolution * gridResolution * gridResolution;

    if (this.scalarFieldBuffer) this.scalarFieldBuffer.destroy();
    this.scalarFieldBuffer = this.device.createBuffer({
      size: voxelCount * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const maxTriangles = 5 * voxelCount;
    const triBufferSize = maxTriangles * VERTEX_SIZE;

    if (this.triangleBuffer) this.triangleBuffer.destroy();
    this.triangleBuffer = this.device.createBuffer({
      size: triBufferSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    });

    if (this.indirectArgsBuffer) this.indirectArgsBuffer.destroy();
    this.indirectArgsBuffer = this.device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
    });

    const indirectInit = new Uint32Array([0, 1, 0, 0]);
    this.device.queue.writeBuffer(this.indirectArgsBuffer, 0, indirectInit);
  }

  update(
    encoder: GPUCommandEncoder,
    particleBuffer: GPUBuffer,
    simParamsBuffer: GPUBuffer,
    params: SurfaceParams
  ): void {
    if (params.gridResolution !== this.gridResolution) {
      this.gridResolution = params.gridResolution;
      this.createBuffers(this.gridResolution);
    }

    const voxelCount = this.gridResolution * this.gridResolution * this.gridResolution;

    const indirectReset = new Uint32Array([0, 1, 0, 0]);
    this.device.queue.writeBuffer(this.indirectArgsBuffer, 0, indirectReset);

    this.scalarFieldBindGroup = this.device.createBindGroup({
      layout: this.scalarFieldLayout,
      entries: [
        { binding: 0, resource: { buffer: particleBuffer } },
        { binding: 1, resource: { buffer: simParamsBuffer } },
        { binding: 2, resource: { buffer: this.scalarFieldBuffer } },
      ],
    });

    this.marchingCubesBindGroup = this.device.createBindGroup({
      layout: this.marchingCubesLayout,
      entries: [
        { binding: 0, resource: { buffer: this.scalarFieldBuffer } },
        { binding: 1, resource: { buffer: simParamsBuffer } },
        { binding: 2, resource: { buffer: this.triangleBuffer } },
        { binding: 3, resource: { buffer: this.edgeTableBuffer } },
        { binding: 4, resource: { buffer: this.triTableBuffer } },
        { binding: 5, resource: { buffer: this.indirectArgsBuffer } },
      ],
    });

    const workgroupSize = 64;
    const scalarDispatch = Math.ceil(voxelCount / workgroupSize);

    const scalarPass = encoder.beginComputePass();
    scalarPass.setPipeline(this.scalarFieldPipeline);
    scalarPass.setBindGroup(0, this.scalarFieldBindGroup);
    scalarPass.dispatchWorkgroups(scalarDispatch);
    scalarPass.end();

    const mcDispatch = Math.ceil(voxelCount / workgroupSize);
    const mcPass = encoder.beginComputePass();
    mcPass.setPipeline(this.marchingCubesPipeline);
    mcPass.setBindGroup(0, this.marchingCubesBindGroup);
    mcPass.dispatchWorkgroups(mcDispatch);
    mcPass.end();
  }
}
