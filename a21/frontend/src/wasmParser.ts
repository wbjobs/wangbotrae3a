import type { DicomImageData } from './dicomParser';

let wasmModule: any = null;
let wasmInitialized = false;
let wasmInitPromise: Promise<boolean> | null = null;

export async function initWasmParser(): Promise<boolean> {
  if (wasmInitialized) return true;

  if (wasmInitPromise) {
    return wasmInitPromise;
  }

  wasmInitPromise = (async () => {
    try {
      const wasm = await loadWasmModuleDynamic();
      if (wasm) {
        wasmModule = wasm;
        wasmInitialized = true;
        console.log('WASM DICOM parser initialized');
        return true;
      }
    } catch (e) {
      console.log('WASM not available, using JS parser');
    }
    wasmInitialized = false;
    wasmModule = null;
    return false;
  })();

  return wasmInitPromise;
}

async function loadWasmModuleDynamic(): Promise<any | null> {
  try {
    if (typeof window === 'undefined') return null;

    const wasmJsUrl = '/wasm-dicom-parser/pkg/wasm_dicom_parser.js';

    const response = await fetch(wasmJsUrl);
    if (!response.ok) {
      return null;
    }

    const jsCode = await response.text();
    
    const moduleExports: any = {};
    const moduleObj = { exports: moduleExports };
    
    const wrapper = new Function('module', 'exports', jsCode);
    wrapper(moduleObj, moduleExports);
    
    const wasmModule = moduleObj.exports;
    
    if (wasmModule && typeof wasmModule.default === 'function') {
      try {
        await wasmModule.default();
      } catch (e) {
        console.warn('WASM init failed:', e);
      }
    }

    return wasmModule;
  } catch (e) {
    console.log('WASM module not available:', e);
    return null;
  }
}

export function isWasmAvailable(): boolean {
  return wasmInitialized && wasmModule !== null;
}

export function parseDicomWasm(buffer: ArrayBuffer): DicomImageData {
  if (!wasmInitialized || !wasmModule) {
    throw new Error('WASM parser not initialized');
  }

  try {
    const parser = new wasmModule.DicomParser(new Uint8Array(buffer));

    const tagsJson = parser.get_tags_json();
    const tags = JSON.parse(tagsJson);

    const width = parser.get_width();
    const height = parser.get_height();
    const bitsStored = parser.get_bits_stored();

    const pixelDataJs = parser.get_pixel_data_buffer();
    const pixelData = new Uint16Array(pixelDataJs.length);
    pixelData.set(pixelDataJs);

    parser.free();

    const tagMap: Record<string, { vr: string; value: string }> = {};
    for (const [key, value] of Object.entries(tags)) {
      tagMap[key] = {
        vr: typeof value === 'object' ? (value as any).vr || 'LO' : 'LO',
        value: String(value),
      };
    }

    return {
      tags: tagMap,
      width,
      height,
      bitsAllocated: 16,
      bitsStored,
      pixelData,
    };
  } catch (e) {
    console.error('WASM parse error:', e);
    throw e;
  }
}

export function parsePixelDataWasm(
  pixelBuffer: ArrayBuffer,
  width: number,
  height: number,
  bitsStored: number,
  littleEndian: boolean = true
): DicomImageData {
  const pixelCount = Math.floor(pixelBuffer.byteLength / 2);
  const expectedPixels = width * height;

  if (pixelCount < expectedPixels) {
    console.warn(`Pixel data too short: ${pixelCount} < ${expectedPixels}`);
  }

  const view = new DataView(pixelBuffer);
  const pixelData = new Uint16Array(Math.max(pixelCount, expectedPixels));

  for (let i = 0; i < Math.min(pixelCount, expectedPixels); i++) {
    try {
      pixelData[i] = view.getUint16(i * 2, littleEndian);
    } catch (e) {
      console.warn(`Error reading pixel at ${i}:`, e);
      pixelData[i] = 0;
    }
  }

  for (let i = pixelCount; i < expectedPixels; i++) {
    pixelData[i] = 0;
  }

  return {
    tags: {},
    width,
    height,
    bitsAllocated: 16,
    bitsStored,
    pixelData,
  };
}

export function createAlignedPixelBuffer(pixelData: Uint16Array, littleEndian: boolean = true): Uint8Array {
  const byteLength = pixelData.length * 2;
  const alignedBuffer = new Uint8Array(byteLength);
  const view = new DataView(alignedBuffer.buffer);

  for (let i = 0; i < pixelData.length; i++) {
    view.setUint16(i * 2, pixelData[i], littleEndian);
  }

  return alignedBuffer;
}

export function validatePixelData(
  pixelData: Uint16Array,
  width: number,
  height: number
): boolean {
  const expectedLength = width * height;
  if (pixelData.length < expectedLength) {
    console.error(`Pixel data length ${pixelData.length} < expected ${expectedLength}`);
    return false;
  }

  const sampleCount = Math.min(100, pixelData.length);
  for (let i = 0; i < sampleCount; i++) {
    const val = pixelData[i];
    if (!Number.isFinite(val) || val < 0 || val > 65535) {
      console.error(`Invalid pixel value at ${i}: ${val}`);
      return false;
    }
  }

  return true;
}

export interface ParseResult {
  success: boolean;
  data?: DicomImageData;
  error?: string;
  wasmUsed: boolean;
}

export async function safeParseDicom(buffer: ArrayBuffer): Promise<ParseResult> {
  const wasmAvail = await initWasmParser();

  if (wasmAvail) {
    try {
      const data = parseDicomWasm(buffer);
      if (validatePixelData(data.pixelData, data.width, data.height)) {
        return { success: true, data, wasmUsed: true };
      }
      console.warn('WASM parser produced invalid data, falling back to JS');
    } catch (e) {
      console.warn('WASM parse failed, falling back to JS');
    }
  }

  try {
    const { parseDicom } = await import('./dicomParser');
    const data = parseDicom(buffer);
    if (validatePixelData(data.pixelData, data.width, data.height)) {
      return { success: true, data, wasmUsed: false };
    }
    return { success: false, error: 'Invalid pixel data from JS parser', wasmUsed: false };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : 'Unknown parse error',
      wasmUsed: false,
    };
  }
}
