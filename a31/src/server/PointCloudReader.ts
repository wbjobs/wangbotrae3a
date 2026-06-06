import * as fs from 'fs';
import * as path from 'path';
import { PointCloudFrame, POINT_STRIDE, POINT_SIZE } from './types';

export class PointCloudReader {
  private dataDir: string;
  private frameFiles: string[] = [];
  private currentFrameIndex: number = 0;
  private preloadedFrames: Map<number, PointCloudFrame> = new Map();
  private preloadCount: number = 10;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.loadFrameFiles();
  }

  private loadFrameFiles(): void {
    if (!fs.existsSync(this.dataDir)) {
      throw new Error(`Data directory not found: ${this.dataDir}`);
    }

    const files = fs.readdirSync(this.dataDir)
      .filter(f => f.endsWith('.bin'))
      .sort((a, b) => {
        const numA = parseInt(a.replace(/\D/g, ''), 10);
        const numB = parseInt(b.replace(/\D/g, ''), 10);
        return numA - numB;
      });

    this.frameFiles = files.map(f => path.join(this.dataDir, f));
    
    if (this.frameFiles.length === 0) {
      throw new Error(`No .bin frame files found in ${this.dataDir}`);
    }

    console.log(`Loaded ${this.frameFiles.length} frame files`);
    this.preloadFrames();
  }

  private preloadFrames(): void {
    const startIndex = this.currentFrameIndex;
    const endIndex = Math.min(startIndex + this.preloadCount, this.frameFiles.length);

    for (let i = startIndex; i < endIndex; i++) {
      if (!this.preloadedFrames.has(i)) {
        const frame = this.readFrameSync(i);
        this.preloadedFrames.set(i, frame);
      }
    }

    const oldFrames = Array.from(this.preloadedFrames.keys())
      .filter(idx => idx < startIndex - this.preloadCount);
    oldFrames.forEach(idx => this.preloadedFrames.delete(idx));
  }

  private readFrameSync(index: number): PointCloudFrame {
    if (index < 0 || index >= this.frameFiles.length) {
      throw new Error(`Frame index out of bounds: ${index}`);
    }

    const filePath = this.frameFiles[index];
    const buffer = fs.readFileSync(filePath);
    const pointCount = Math.floor(buffer.length / POINT_SIZE);
    const data = new Float32Array(buffer.buffer, buffer.byteOffset, pointCount * POINT_STRIDE);

    return {
      frameIndex: index,
      timestamp: Date.now(),
      pointCount,
      data,
    };
  }

  public getNextFrame(): PointCloudFrame {
    const frame = this.getFrame(this.currentFrameIndex);
    this.currentFrameIndex = (this.currentFrameIndex + 1) % this.frameFiles.length;
    this.preloadFrames();
    return frame;
  }

  public getFrame(index: number): PointCloudFrame {
    if (this.preloadedFrames.has(index)) {
      return this.preloadedFrames.get(index)!;
    }
    return this.readFrameSync(index);
  }

  public getFrameCount(): number {
    return this.frameFiles.length;
  }

  public getCurrentFrameIndex(): number {
    return this.currentFrameIndex;
  }

  public reset(): void {
    this.currentFrameIndex = 0;
  }

  public close(): void {
    this.preloadedFrames.clear();
    this.frameFiles = [];
  }
}
