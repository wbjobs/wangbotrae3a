type CacheStats = {
  hits: number;
  misses: number;
  size: number;
};

class LRUCache<K, V> {
  private cache: Map<K, V>;
  private readonly maxSize: number;

  constructor(maxSize: number) {
    this.cache = new Map();
    this.maxSize = maxSize;
  }

  get(key: K): V | undefined {
    if (!this.cache.has(key)) {
      return undefined;
    }
    const value = this.cache.get(key)!;
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  put(key: K, value: V): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.onEvict(oldestKey, this.cache.get(oldestKey)!);
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, value);
  }

  has(key: K): boolean {
    return this.cache.has(key);
  }

  delete(key: K): boolean {
    if (this.cache.has(key)) {
      this.onEvict(key, this.cache.get(key)!);
    }
    return this.cache.delete(key);
  }

  clear(): void {
    for (const [key, value] of this.cache) {
      this.onEvict(key, value);
    }
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }

  protected onEvict(_key: K, _value: V): void {}
}

const hasOffscreenCanvas = typeof OffscreenCanvas !== 'undefined';

type OffscreenCanvasEntry = {
  canvas: OffscreenCanvas;
  width: number;
  height: number;
};

type RawDataEntry = {
  rgbaData: Uint8ClampedArray;
  width: number;
  height: number;
};

type CachedFrameEntry = OffscreenCanvasEntry | RawDataEntry;

function isOffscreenCanvasEntry(entry: CachedFrameEntry): entry is OffscreenCanvasEntry {
  return hasOffscreenCanvas && 'canvas' in entry;
}

class FrameCachePool extends LRUCache<string, CachedFrameEntry> {
  private _hits: number = 0;
  private _misses: number = 0;

  constructor(maxSize: number = 20) {
    super(maxSize);
  }

  getFrame(key: string): OffscreenCanvasEntry | RawDataEntry | undefined {
    if (this.has(key)) {
      this._hits++;
      return this.get(key);
    }
    this._misses++;
    return undefined;
  }

  putFrame(key: string, rgbaData: Uint8ClampedArray, width: number, height: number): void {
    if (hasOffscreenCanvas) {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const imageData = new ImageData(rgbaData, width, height);
        ctx.putImageData(imageData, 0, 0);
        this.put(key, { canvas, width, height });
        return;
      }
    }
    this.put(key, { rgbaData, width, height });
  }

  hasFrame(key: string): boolean {
    return this.has(key);
  }

  evictFrame(key: string): boolean {
    return this.delete(key);
  }

  clear(): void {
    super.clear();
    this._hits = 0;
    this._misses = 0;
  }

  get stats(): CacheStats {
    return {
      hits: this._hits,
      misses: this._misses,
      size: this.size,
    };
  }

  protected onEvict(_key: string, _value: CachedFrameEntry): void {}
}

export { LRUCache, FrameCachePool, isOffscreenCanvasEntry };
export type { CacheStats, OffscreenCanvasEntry, RawDataEntry, CachedFrameEntry };
