export interface LSBWasmModule {
  embed_text(
    pixelData: Uint8Array,
    width: number,
    height: number,
    text: string,
    password: string
  ): Uint8Array;

  extract_text(
    pixelData: Uint8Array,
    width: number,
    height: number,
    password: string
  ): string;

  get_max_text_length(width: number, height: number): number;
}

export type WasmLoadStatus = 'loading' | 'ready' | 'error';

export interface ProcessResult {
  success: boolean;
  data?: Uint8Array;
  extractedText?: string;
  error?: string;
  processingTime?: number;
}

export interface ImageInfo {
  file: File;
  url: string;
  width: number;
  height: number;
  pixelData?: ImageData;
}
