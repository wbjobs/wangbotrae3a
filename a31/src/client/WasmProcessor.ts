import { ZstdCodec } from 'zstd-codec';
import Module from '../wasm/pointcloud_processor';
import { PointCloudFrame, CompressedFrame, ClientConfig, POINT_STRIDE } from './types';

export interface ProcessTimings {
  decompressTime: number;
  downsampleTime: number;
  totalProcessTime: number;
}

export interface ProcessResult {
  frame: PointCloudFrame;
  timings: ProcessTimings;
}

export class WasmProcessor {
  private zstd: any = null;
  private wasmModule: any = null;
  private voxelDownsampleFunc: any = null;
  private uniformDownsampleFunc: any = null;
  private randomDownsampleFunc: any = null;
  private adaptiveDownsampleFunc: any = null;
  private calculateBBoxFunc: any = null;
  private wasmInputPtr: number | null = null;
  private wasmOutputPtr: number | null = null;
  private maxPoints: number = 200000;
  private isInitialized: boolean = false;
  private initPromise: Promise<void> | null = null;

  constructor() {}

  public async init(): Promise<void> {
    if (this.isInitialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      console.log('Initializing WASM processor...');
      
      const codec = await ZstdCodec();
      this.zstd = codec;
      console.log('Zstandard codec initialized');
      
      try {
        this.wasmModule = await Module();
        this.setupWasmFunctions();
        this.allocateWasmMemory();
        console.log('Point Cloud WASM module initialized');
      } catch (err: any) {
        console.warn('WASM module failed to load, using JS fallback:', err.message);
      }
      
      this.isInitialized = true;
      console.log('WASM processor initialized successfully');
    })();

    return this.initPromise;
  }

  private setupWasmFunctions(): void {
    this.voxelDownsampleFunc = this.wasmModule.cwrap(
      'voxel_downsample',
      'number',
      ['number', 'number', 'number', 'number', 'number']
    );
    
    this.uniformDownsampleFunc = this.wasmModule.cwrap(
      'uniform_downsample',
      'number',
      ['number', 'number', 'number', 'number', 'number']
    );
    
    this.randomDownsampleFunc = this.wasmModule.cwrap(
      'random_downsample',
      'number',
      ['number', 'number', 'number', 'number', 'number']
    );
    
    this.adaptiveDownsampleFunc = this.wasmModule.cwrap(
      'adaptive_downsample',
      'number',
      ['number', 'number', 'number', 'number', 'number']
    );
    
    this.calculateBBoxFunc = this.wasmModule.cwrap(
      'calculate_bounding_box',
      'void',
      ['number', 'number', 'number', 'number']
    );
  }

  private allocateWasmMemory(): void {
    const inputSize = this.maxPoints * POINT_STRIDE * 4;
    const outputSize = this.maxPoints * POINT_STRIDE * 4;
    
    this.wasmInputPtr = this.wasmModule._malloc(inputSize);
    this.wasmOutputPtr = this.wasmModule._malloc(outputSize);
    
    console.log(`Allocated WASM memory: ${(inputSize + outputSize) / 1024 / 1024} MB`);
  }

  public async processFrame(
    compressedFrame: CompressedFrame,
    config: ClientConfig
  ): Promise<ProcessResult> {
    const startTime = performance.now();
    const timings: ProcessTimings = {
      decompressTime: 0,
      downsampleTime: 0,
      totalProcessTime: 0,
    };

    const decompressStart = performance.now();
    const decompressedData = this.decompress(compressedFrame);
    timings.decompressTime = performance.now() - decompressStart;

    const rawFrame: PointCloudFrame = {
      frameIndex: compressedFrame.frameIndex,
      timestamp: compressedFrame.timestamp,
      pointCount: compressedFrame.pointCount,
      data: decompressedData,
    };

    if (!config.enableDownsampling) {
      timings.totalProcessTime = performance.now() - startTime;
      return { frame: rawFrame, timings };
    }

    const downsampleStart = performance.now();
    const downsampledFrame = this.downsample(rawFrame, config);
    timings.downsampleTime = performance.now() - downsampleStart;
    
    timings.totalProcessTime = performance.now() - startTime;

    return { frame: downsampledFrame, timings };
  }

  private decompress(compressedFrame: CompressedFrame): Float32Array {
    if (!this.zstd) {
      throw new Error('Zstandard codec not initialized');
    }

    const input = new Uint8Array(compressedFrame.data);
    const decompressed = this.zstd.decompress(input);
    return new Float32Array(decompressed.buffer, decompressed.byteOffset, compressedFrame.pointCount * POINT_STRIDE);
  }

  private downsample(frame: PointCloudFrame, config: ClientConfig): PointCloudFrame {
    if (!this.wasmModule || !this.wasmInputPtr || !this.wasmOutputPtr) {
      return this.downsampleJS(frame, config);
    }

    try {
      const inputFloat32 = new Float32Array(
        this.wasmModule.HEAPF32.buffer,
        this.wasmInputPtr,
        frame.pointCount * POINT_STRIDE
      );
      inputFloat32.set(frame.data);

      let outputCount = 0;
      const outputCapacity = this.maxPoints;

      switch (config.downsampleMethod) {
        case 'voxel':
          outputCount = this.voxelDownsampleFunc(
            this.wasmInputPtr,
            frame.pointCount,
            this.wasmOutputPtr,
            outputCapacity,
            config.voxelSize
          );
          break;
        case 'uniform':
          outputCount = this.uniformDownsampleFunc(
            this.wasmInputPtr,
            frame.pointCount,
            this.wasmOutputPtr,
            outputCapacity,
            config.downsampleStride
          );
          break;
        case 'random':
          outputCount = this.randomDownsampleFunc(
            this.wasmInputPtr,
            frame.pointCount,
            this.wasmOutputPtr,
            outputCapacity,
            0.5
          );
          break;
        case 'adaptive':
        default:
          outputCount = this.adaptiveDownsampleFunc(
            this.wasmInputPtr,
            frame.pointCount,
            this.wasmOutputPtr,
            outputCapacity,
            config.targetPointCount
          );
          break;
      }

      const outputFloat32 = new Float32Array(
        this.wasmModule.HEAPF32.buffer,
        this.wasmOutputPtr,
        outputCount * POINT_STRIDE
      );

      const result = new Float32Array(outputFloat32);

      return {
        ...frame,
        pointCount: outputCount,
        data: result,
      };
    } catch (err) {
      console.warn('WASM downsample failed, using JS fallback:', err);
      return this.downsampleJS(frame, config);
    }
  }

  private downsampleJS(frame: PointCloudFrame, config: ClientConfig): PointCloudFrame {
    if (frame.pointCount <= config.targetPointCount) {
      return frame;
    }

    const ratio = config.targetPointCount / frame.pointCount;
    const step = Math.floor(1 / ratio);
    const outputCount = Math.ceil(frame.pointCount / step);
    
    const output = new Float32Array(outputCount * POINT_STRIDE);
    
    let outIdx = 0;
    for (let i = 0; i < frame.pointCount && outIdx < outputCount; i += step) {
      const inBase = i * POINT_STRIDE;
      const outBase = outIdx * POINT_STRIDE;
      
      output[outBase]     = frame.data[inBase];
      output[outBase + 1] = frame.data[inBase + 1];
      output[outBase + 2] = frame.data[inBase + 2];
      output[outBase + 3] = frame.data[inBase + 3];
      output[outBase + 4] = frame.data[inBase + 4];
      output[outBase + 5] = frame.data[inBase + 5];
      
      outIdx++;
    }

    return {
      ...frame,
      pointCount: outIdx,
      data: output,
    };
  }

  public calculateBoundingBox(points: Float32Array, count: number): { min: number[]; max: number[] } {
    const min = [0, 0, 0];
    const max = [0, 0, 0];

    if (this.wasmModule && this.calculateBBoxFunc && this.wasmInputPtr) {
      const inputFloat32 = new Float32Array(
        this.wasmModule.HEAPF32.buffer,
        this.wasmInputPtr,
        count * POINT_STRIDE
      );
      inputFloat32.set(points.subarray(0, count * POINT_STRIDE));

      const minPtr = this.wasmModule._malloc(3 * 4);
      const maxPtr = this.wasmModule._malloc(3 * 4);
      
      this.calculateBBoxFunc(this.wasmInputPtr, count, minPtr, maxPtr);
      
      const minView = new Float32Array(this.wasmModule.HEAPF32.buffer, minPtr, 3);
      const maxView = new Float32Array(this.wasmModule.HEAPF32.buffer, maxPtr, 3);
      
      min[0] = minView[0]; min[1] = minView[1]; min[2] = minView[2];
      max[0] = maxView[0]; max[1] = maxView[1]; max[2] = maxView[2];
      
      this.wasmModule._free(minPtr);
      this.wasmModule._free(maxPtr);
    } else {
      if (count === 0) return { min, max };
      
      min[0] = min[1] = min[2] = Infinity;
      max[0] = max[1] = max[2] = -Infinity;
      
      for (let i = 0; i < count; i++) {
        const base = i * POINT_STRIDE;
        const x = points[base];
        const y = points[base + 1];
        const z = points[base + 2];
        
        if (x < min[0]) min[0] = x;
        if (y < min[1]) min[1] = y;
        if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x;
        if (y > max[1]) max[1] = y;
        if (z > max[2]) max[2] = z;
      }
    }

    return { min, max };
  }

  public isReady(): boolean {
    return this.isInitialized && this.zstd !== null;
  }

  public close(): void {
    if (this.wasmModule && this.wasmInputPtr) {
      this.wasmModule._free(this.wasmInputPtr);
      this.wasmModule._free(this.wasmOutputPtr);
    }
    this.wasmInputPtr = null;
    this.wasmOutputPtr = null;
    this.zstd = null;
    this.wasmModule = null;
    this.isInitialized = false;
    this.initPromise = null;
  }
}
