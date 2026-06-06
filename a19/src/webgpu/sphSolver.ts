import type { SimulationParams, ColliderParams, SurfaceParams } from '@/store/fluidStore';
import sphGridCode from '@/shaders/sph_grid.wgsl?raw';
import sphDensityCode from '@/shaders/sph_density.wgsl?raw';
import sphPressureCode from '@/shaders/sph_pressure.wgsl?raw';
import sphForceCode from '@/shaders/sph_force.wgsl?raw';
import sphIntegrateCode from '@/shaders/sph_integrate.wgsl?raw';

const MAX_PARTICLES_PER_CELL = 64;
const PARTICLE_SIZE = 48;
const SIM_PARAMS_SIZE = 128;

const DEFAULT_BOUNDS_MIN: [number, number, number] = [-0.5, -0.5, -0.5];
const DEFAULT_BOUNDS_MAX: [number, number, number] = [0.5, 0.5, 0.5];

export class SphSolver {
  device: GPUDevice;
  particleBuffer!: GPUBuffer;
  particleCount = 0;
  simParamsBuffer!: GPUBuffer;
  cellCountsBuffer!: GPUBuffer;
  cellParticlesBuffer!: GPUBuffer;

  gridDimX = 1;
  gridDimY = 1;
  gridDimZ = 1;

  gridClearPipeline!: GPUComputePipeline;
  gridAssignPipeline!: GPUComputePipeline;
  densityPipeline!: GPUComputePipeline;
  pressurePipeline!: GPUComputePipeline;
  forcePipeline!: GPUComputePipeline;
  integratePipeline!: GPUComputePipeline;

  gridClearBindGroup!: GPUBindGroup;
  gridAssignBindGroup!: GPUBindGroup;
  densityBindGroup!: GPUBindGroup;
  pressureBindGroup!: GPUBindGroup;
  forceBindGroup!: GPUBindGroup;
  integrateBindGroup!: GPUBindGroup;

  gridClearLayout!: GPUBindGroupLayout;
  sphLayout!: GPUBindGroupLayout;

  private boundsMin = DEFAULT_BOUNDS_MIN;
  private boundsMax = DEFAULT_BOUNDS_MAX;

  constructor(device: GPUDevice) {
    this.device = device;
    this.createPipelines();
  }

  private createPipelines(): void {
    const gridModule = this.device.createShaderModule({ code: sphGridCode });
    const densityModule = this.device.createShaderModule({ code: sphDensityCode });
    const pressureModule = this.device.createShaderModule({ code: sphPressureCode });
    const forceModule = this.device.createShaderModule({ code: sphForceCode });
    const integrateModule = this.device.createShaderModule({ code: sphIntegrateCode });

    this.sphLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });

    const pipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.sphLayout],
    });

    this.gridClearPipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: gridModule, entryPoint: 'main' },
    });

    this.gridAssignPipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: gridModule, entryPoint: 'assignMain' },
    });

    this.densityPipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: densityModule, entryPoint: 'main' },
    });

    this.pressurePipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: pressureModule, entryPoint: 'main' },
    });

    this.forcePipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: forceModule, entryPoint: 'main' },
    });

    this.integratePipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: integrateModule, entryPoint: 'main' },
    });
  }

  private computeGridDimensions(smoothingRadius: number): void {
    const sx = this.boundsMax[0] - this.boundsMin[0];
    const sy = this.boundsMax[1] - this.boundsMin[1];
    const sz = this.boundsMax[2] - this.boundsMin[2];
    this.gridDimX = Math.max(1, Math.ceil(sx / smoothingRadius));
    this.gridDimY = Math.max(1, Math.ceil(sy / smoothingRadius));
    this.gridDimZ = Math.max(1, Math.ceil(sz / smoothingRadius));
  }

  private createGridBuffers(): void {
    const cellCount = this.gridDimX * this.gridDimY * this.gridDimZ;

    if (this.cellCountsBuffer) this.cellCountsBuffer.destroy();
    if (this.cellParticlesBuffer) this.cellParticlesBuffer.destroy();

    this.cellCountsBuffer = this.device.createBuffer({
      size: cellCount * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    this.cellParticlesBuffer = this.device.createBuffer({
      size: cellCount * MAX_PARTICLES_PER_CELL * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  private createBindGroups(): void {
    const entries: GPUBindGroupEntry[] = [
      { binding: 0, resource: { buffer: this.particleBuffer } },
      { binding: 1, resource: { buffer: this.simParamsBuffer } },
      { binding: 2, resource: { buffer: this.cellCountsBuffer } },
      { binding: 3, resource: { buffer: this.cellParticlesBuffer } },
    ];

    this.gridClearBindGroup = this.device.createBindGroup({
      layout: this.sphLayout,
      entries,
    });
    this.gridAssignBindGroup = this.device.createBindGroup({
      layout: this.sphLayout,
      entries,
    });
    this.densityBindGroup = this.device.createBindGroup({
      layout: this.sphLayout,
      entries,
    });
    this.pressureBindGroup = this.device.createBindGroup({
      layout: this.sphLayout,
      entries,
    });
    this.forceBindGroup = this.device.createBindGroup({
      layout: this.sphLayout,
      entries,
    });
    this.integrateBindGroup = this.device.createBindGroup({
      layout: this.sphLayout,
      entries,
    });
  }

  initParticles(count: number, boundsMin?: [number, number, number], boundsMax?: [number, number, number]): void {
    this.particleCount = count;
    if (boundsMin) this.boundsMin = boundsMin;
    if (boundsMax) this.boundsMax = boundsMax;

    if (this.particleBuffer) this.particleBuffer.destroy();

    this.particleBuffer = this.device.createBuffer({
      size: count * PARTICLE_SIZE,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const data = new Float32Array(count * 12);
    const side = Math.ceil(Math.cbrt(count));
    const spacing = 0.02;

    const damWidth = this.boundsMin[0] + (this.boundsMax[0] - this.boundsMin[0]) * 0.5;
    const damDepth = this.boundsMin[2] + (this.boundsMax[2] - this.boundsMin[2]) * 0.5;

    const offsetX = this.boundsMin[0] + 0.05;
    const offsetY = this.boundsMin[1] + 0.05;
    const offsetZ = this.boundsMin[2] + 0.05;

    let idx = 0;
    for (let i = 0; i < count; i++) {
      const ix = i % side;
      const iy = Math.floor(i / side) % side;
      const iz = Math.floor(i / (side * side));

      const x = offsetX + ix * spacing;
      const y = offsetY + iy * spacing;
      const z = offsetZ + iz * spacing;

      const base = i * 12;
      data[base + 0] = x < damWidth ? x : x;
      data[base + 1] = y;
      data[base + 2] = z < damDepth ? z : z;
      data[base + 3] = 0;
      data[base + 4] = 0;
      data[base + 5] = 0;
      data[base + 6] = 0;
      data[base + 7] = 0;
      data[base + 8] = 0;
      data[base + 9] = 0;
      data[base + 10] = 0;
      data[base + 11] = 0;

      idx++;
      if (idx >= count) break;
    }

    this.device.queue.writeBuffer(this.particleBuffer, 0, data);

    if (this.simParamsBuffer) this.simParamsBuffer.destroy();
    this.simParamsBuffer = this.device.createBuffer({
      size: SIM_PARAMS_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.computeGridDimensions(0.05);
    this.createGridBuffers();
    this.createBindGroups();
  }

  updateParams(sim: SimulationParams, surface: SurfaceParams, collider: ColliderParams): void {
    this.computeGridDimensions(sim.smoothingRadius);

    const data = new ArrayBuffer(SIM_PARAMS_SIZE);
    const view = new DataView(data);

    view.setUint32(0, this.particleCount, true);
    view.setFloat32(4, sim.deltaTime, true);
    view.setFloat32(8, sim.smoothingRadius, true);
    view.setFloat32(12, sim.restDensity, true);
    view.setFloat32(16, sim.stiffness, true);
    view.setFloat32(20, sim.viscosity, true);
    view.setFloat32(24, sim.surfaceTension, true);
    view.setFloat32(28, surface.surfaceThreshold, true);
    view.setFloat32(32, 0, true);
    view.setFloat32(36, sim.gravity, true);
    view.setFloat32(40, 0, true);
    view.setUint32(44, surface.gridResolution, true);
    view.setUint32(48, this.gridDimX, true);
    view.setUint32(52, this.gridDimY, true);
    view.setUint32(56, this.gridDimZ, true);
    view.setUint32(60, MAX_PARTICLES_PER_CELL, true);
    view.setFloat32(64, this.boundsMin[0], true);
    view.setFloat32(68, this.boundsMin[1], true);
    view.setFloat32(72, this.boundsMin[2], true);
    view.setFloat32(76, 0, true);
    view.setFloat32(80, this.boundsMax[0], true);
    view.setFloat32(84, this.boundsMax[1], true);
    view.setFloat32(88, this.boundsMax[2], true);
    view.setFloat32(92, 0, true);
    view.setFloat32(96, collider.position.x, true);
    view.setFloat32(100, collider.position.y, true);
    view.setFloat32(104, collider.position.z, true);
    view.setFloat32(108, collider.size, true);

    let colliderType = 0;
    if (collider.type === 'sphere') colliderType = 1;
    else if (collider.type === 'box') colliderType = 2;
    view.setUint32(112, colliderType, true);
    view.setFloat32(116, collider.restitution, true);
    view.setUint32(120, 0, true);
    view.setUint32(124, 0, true);

    this.device.queue.writeBuffer(this.simParamsBuffer, 0, data);
  }

  encode(encoder: GPUCommandEncoder): void {
    const workgroupSize = 64;
    const dispatchCount = Math.ceil(this.particleCount / workgroupSize);
    const cellCount = this.gridDimX * this.gridDimY * this.gridDimZ;
    const cellDispatch = Math.ceil(cellCount / workgroupSize);

    const gridClearPass = encoder.beginComputePass();
    gridClearPass.setPipeline(this.gridClearPipeline);
    gridClearPass.setBindGroup(0, this.gridClearBindGroup);
    gridClearPass.dispatchWorkgroups(cellDispatch);
    gridClearPass.end();

    const gridAssignPass = encoder.beginComputePass();
    gridAssignPass.setPipeline(this.gridAssignPipeline);
    gridAssignPass.setBindGroup(0, this.gridAssignBindGroup);
    gridAssignPass.dispatchWorkgroups(dispatchCount);
    gridAssignPass.end();

    const densityPass = encoder.beginComputePass();
    densityPass.setPipeline(this.densityPipeline);
    densityPass.setBindGroup(0, this.densityBindGroup);
    densityPass.dispatchWorkgroups(dispatchCount);
    densityPass.end();

    const pressurePass = encoder.beginComputePass();
    pressurePass.setPipeline(this.pressurePipeline);
    pressurePass.setBindGroup(0, this.pressureBindGroup);
    pressurePass.dispatchWorkgroups(dispatchCount);
    pressurePass.end();

    const forcePass = encoder.beginComputePass();
    forcePass.setPipeline(this.forcePipeline);
    forcePass.setBindGroup(0, this.forceBindGroup);
    forcePass.dispatchWorkgroups(dispatchCount);
    forcePass.end();

    const integratePass = encoder.beginComputePass();
    integratePass.setPipeline(this.integratePipeline);
    integratePass.setBindGroup(0, this.integrateBindGroup);
    integratePass.dispatchWorkgroups(dispatchCount);
    integratePass.end();
  }
}
