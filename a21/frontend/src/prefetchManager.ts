import { FrameCachePool, isOffscreenCanvasEntry } from './frameCache';
import { createGrayscaleLUT, applyLUT } from './dicomParser';
import type { RawDataEntry, CacheStats } from './frameCache';

const PREFETCH_RADIUS = 5;

type FrameDataProvider = (index: number) => Promise<{
  pixelData: Uint16Array;
  width: number;
  height: number;
  bitsStored: number;
} | null>;

interface PrefetchState {
  pixelData: Uint16Array;
  width: number;
  height: number;
  bitsStored: number;
}

class FramePrefetchManager {
  private cache: FrameCachePool;
  private prefetchStateMap: Map<string, PrefetchState> = new Map();
  private pendingPrefetch: number | null = null;
  private frameDataProvider: FrameDataProvider | null = null;
  private windowCenter: number = 2048;
  private windowWidth: number = 4095;
  private totalFrames: number = 0;
  private activePrefetches: Set<number> = new Set();
  private maxConcurrentPrefetch: number = 3;

  constructor(cacheSize: number = 20) {
    this.cache = new FrameCachePool(cacheSize);
  }

  setFrameDataProvider(provider: FrameDataProvider): void {
    this.frameDataProvider = provider;
  }

  setWindowLevel(center: number, width: number): void {
    if (this.windowCenter === center && this.windowWidth === width) return;
    this.windowCenter = center;
    this.windowWidth = width;
    this.cache.clear();
    this.prefetchStateMap.clear();
  }

  setTotalFrames(total: number): void {
    this.totalFrames = total;
  }

  async renderFrame(index: number): Promise<{ rgbaData: Uint8ClampedArray; width: number; height: number } | null> {
    const key = this.makeKey(index);

    const cached = this.cache.getFrame(key);
    if (cached) {
      if (isOffscreenCanvasEntry(cached)) {
        const ctx = cached.canvas.getContext('2d');
        if (ctx) {
          const imageData = ctx.getImageData(0, 0, cached.width, cached.height);
          return { rgbaData: imageData.data, width: cached.width, height: cached.height };
        }
      } else {
        const raw = cached as RawDataEntry;
        return { rgbaData: raw.rgbaData, width: raw.width, height: raw.height };
      }
    }

    const state = this.prefetchStateMap.get(key);
    if (state) {
      const rgbaData = this.doRender(state);
      this.cache.putFrame(key, rgbaData, state.width, state.height);
      return { rgbaData, width: state.width, height: state.height };
    }

    if (this.frameDataProvider) {
      const data = await this.frameDataProvider(index);
      if (!data) return null;

      const rgbaData = this.doRender({
        pixelData: data.pixelData,
        width: data.width,
        height: data.height,
        bitsStored: data.bitsStored,
      });

      this.prefetchStateMap.set(key, {
        pixelData: data.pixelData,
        width: data.width,
        height: data.height,
        bitsStored: data.bitsStored,
      });

      this.cache.putFrame(key, rgbaData, data.width, data.height);
      return { rgbaData, width: data.width, height: data.height };
    }

    return null;
  }

  requestPrefetch(currentIndex: number): void {
    if (this.pendingPrefetch !== null) {
      clearTimeout(this.pendingPrefetch);
    }

    this.pendingPrefetch = window.setTimeout(() => {
      this.doPrefetch(currentIndex);
      this.pendingPrefetch = null;
    }, 50);
  }

  private async doPrefetch(currentIndex: number): Promise<void> {
    if (!this.frameDataProvider) return;

    const start = Math.max(0, currentIndex - PREFETCH_RADIUS);
    const end = Math.min(this.totalFrames - 1, currentIndex + PREFETCH_RADIUS);

    for (let i = start; i <= end; i++) {
      if (i === currentIndex) continue;
      const key = this.makeKey(i);
      if (this.cache.hasFrame(key) || this.prefetchStateMap.has(key) || this.activePrefetches.has(i)) continue;

      if (this.activePrefetches.size >= this.maxConcurrentPrefetch) break;

      this.activePrefetches.add(i);
      this.frameDataProvider(i)
        .then((data) => {
          if (data) {
            const k = this.makeKey(i);
            this.prefetchStateMap.set(k, {
              pixelData: data.pixelData,
              width: data.width,
              height: data.height,
              bitsStored: data.bitsStored,
            });
            const rgbaData = this.doRender({
              pixelData: data.pixelData,
              width: data.width,
              height: data.height,
              bitsStored: data.bitsStored,
            });
            this.cache.putFrame(k, rgbaData, data.width, data.height);
          }
        })
        .catch(() => {})
        .finally(() => {
          this.activePrefetches.delete(i);
        });
    }

    const maxStateSize = 40;
    while (this.prefetchStateMap.size > maxStateSize) {
      const oldestKey = this.prefetchStateMap.keys().next().value;
      if (oldestKey !== undefined) {
        this.prefetchStateMap.delete(oldestKey);
      } else break;
    }
  }

  private doRender(state: PrefetchState): Uint8ClampedArray {
    const lut = createGrayscaleLUT(this.windowCenter, this.windowWidth, state.bitsStored);
    return applyLUT(state.pixelData, lut);
  }

  private makeKey(index: number): string {
    return `frame_${index}`;
  }

  getStats(): CacheStats & { prefetched: number } {
    return {
      ...this.cache.stats,
      prefetched: this.prefetchStateMap.size,
    };
  }

  clear(): void {
    this.cache.clear();
    this.prefetchStateMap.clear();
    this.activePrefetches.clear();
  }

  destroy(): void {
    this.clear();
  }
}

export { FramePrefetchManager, PREFETCH_RADIUS };
export type { FrameDataProvider, PrefetchState };
