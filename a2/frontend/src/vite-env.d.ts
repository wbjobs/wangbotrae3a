/// <reference types="vite/client" />

declare module '/wasm/lsb_steganography.js' {
  export default function init(): Promise<void>;

  export function embed_text(
    pixel_data: Uint8Array,
    width: number,
    height: number,
    text: string,
    password: string
  ): Uint8Array;

  export function extract_text(
    pixel_data: Uint8Array,
    width: number,
    height: number,
    password: string
  ): string;

  export function get_max_text_length(width: number, height: number): number;
}
