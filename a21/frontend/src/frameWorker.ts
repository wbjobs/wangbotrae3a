import { createGrayscaleLUT, applyLUT } from './dicomParser';

interface PrefetchRequest {
  type: 'PREFETCH';
  frames: Array<{
    key: string;
    pixelData: Uint16Array;
    width: number;
    height: number;
    bitsStored: number;
    windowCenter: number;
    windowWidth: number;
  }>;
}

interface RenderRequest {
  type: 'RENDER';
  key: string;
  pixelData: Uint16Array;
  width: number;
  height: number;
  bitsStored: number;
  windowCenter: number;
  windowWidth: number;
}

interface InvalidateRequest {
  type: 'INVALIDATE';
  keys: string[];
}

interface ClearRequest {
  type: 'CLEAR';
}

type WorkerRequest = PrefetchRequest | RenderRequest | InvalidateRequest | ClearRequest;

interface RenderResult {
  type: 'RENDER_RESULT';
  key: string;
  rgbaData: ArrayBuffer;
  width: number;
  height: number;
}

interface PrefetchResult {
  type: 'PREFETCH_RESULT';
  keys: string[];
}

type WorkerResponse = RenderResult | PrefetchResult;

const renderedCache = new Map<string, { rgbaData: Uint8ClampedArray; width: number; height: number }>();
const MAX_CACHE_SIZE = 30;

function renderFrame(
  pixelData: Uint16Array,
  width: number,
  height: number,
  bitsStored: number,
  windowCenter: number,
  windowWidth: number
): Uint8ClampedArray {
  const lut = createGrayscaleLUT(windowCenter, windowWidth, bitsStored);
  return applyLUT(pixelData, lut);
}

function addToCache(key: string, rgbaData: Uint8ClampedArray, width: number, height: number): void {
  if (renderedCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = renderedCache.keys().next().value;
    if (oldestKey !== undefined) {
      renderedCache.delete(oldestKey);
    }
  }
  renderedCache.set(key, { rgbaData, width, height });
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;

  switch (msg.type) {
    case 'RENDER': {
      const { key, pixelData, width, height, bitsStored, windowCenter, windowWidth } = msg;
      let cached = renderedCache.get(key);

      if (!cached) {
        const rgbaData = renderFrame(pixelData, width, height, bitsStored, windowCenter, windowWidth);
        addToCache(key, rgbaData, width, height);
        cached = { rgbaData, width, height };
      }

      const response: RenderResult = {
        type: 'RENDER_RESULT',
        key,
        rgbaData: cached.rgbaData.buffer.slice(cached.rgbaData.byteOffset, cached.rgbaData.byteOffset + cached.rgbaData.byteLength) as ArrayBuffer,
        width: cached.width,
        height: cached.height,
      };
      (self as unknown as Worker).postMessage(response, [response.rgbaData]);
      break;
    }

    case 'PREFETCH': {
      const processedKeys: string[] = [];
      for (const frame of msg.frames) {
        if (!renderedCache.has(frame.key)) {
          const rgbaData = renderFrame(
            frame.pixelData,
            frame.width,
            frame.height,
            frame.bitsStored,
            frame.windowCenter,
            frame.windowWidth
          );
          addToCache(frame.key, rgbaData, frame.width, frame.height);
        }
        processedKeys.push(frame.key);
      }
      const response: PrefetchResult = {
        type: 'PREFETCH_RESULT',
        keys: processedKeys,
      };
      (self as unknown as Worker).postMessage(response);
      break;
    }

    case 'INVALIDATE': {
      for (const k of msg.keys) {
        renderedCache.delete(k);
      }
      break;
    }

    case 'CLEAR': {
      renderedCache.clear();
      break;
    }
  }
};
