import { ZstdCodec } from 'zstd-codec';
import { PointCloudFrame, CompressedFrame } from './types';

export class PointCloudCompressor {
  private compressionLevel: number;
  private zstd: any = null;
  private initPromise: Promise<void> | null = null;

  constructor(compressionLevel: number = 3) {
    this.compressionLevel = compressionLevel;
  }

  public async init(): Promise<void> {
    if (this.zstd) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const codec = await ZstdCodec();
      this.zstd = codec;
    })();

    return this.initPromise;
  }

  public compress(frame: PointCloudFrame): CompressedFrame {
    if (!this.zstd) {
      throw new Error('Compressor not initialized. Call init() first.');
    }

    const inputBuffer = Buffer.from(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength);
    const compressed = this.zstd.compress(inputBuffer, this.compressionLevel);

    return {
      frameIndex: frame.frameIndex,
      timestamp: frame.timestamp,
      pointCount: frame.pointCount,
      originalSize: inputBuffer.length,
      compressedSize: compressed.length,
      data: Buffer.from(compressed),
    };
  }

  public compressAsync(frame: PointCloudFrame): Promise<CompressedFrame> {
    return new Promise((resolve, reject) => {
      try {
        const result = this.compress(frame);
        resolve(result);
      } catch (err) {
        reject(err);
      }
    });
  }

  public setCompressionLevel(level: number): void {
    this.compressionLevel = Math.max(1, Math.min(22, level));
  }

  public getCompressionLevel(): number {
    return this.compressionLevel;
  }

  public close(): void {
    if (this.zstd) {
      this.zstd = null;
    }
    this.initPromise = null;
  }
}
