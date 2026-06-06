import { useState, useEffect, useCallback, useRef } from 'react';
import { LSBWasmModule, WasmLoadStatus, ProcessResult } from '../utils/wasmTypes';

export function useWasm() {
  const [status, setStatus] = useState<WasmLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const wasmModuleRef = useRef<LSBWasmModule | null>(null);

  useEffect(() => {
    let mounted = true;

    const loadWasm = async () => {
      try {
        // @ts-ignore - WASM module served from public directory
        const wasm = await import('/wasm/lsb_steganography.js');
        await wasm.default();
        
        if (mounted) {
          wasmModuleRef.current = wasm as LSBWasmModule;
          setStatus('ready');
        }
      } catch (err) {
        console.error('Failed to load WASM module:', err);
        if (mounted) {
          setError(err instanceof Error ? err.message : '未知错误');
          setStatus('error');
        }
      }
    };

    loadWasm();

    return () => {
      mounted = false;
    };
  }, []);

  const embedText = useCallback(
    (pixelData: Uint8ClampedArray, width: number, height: number, text: string, password: string): ProcessResult => {
      if (!wasmModuleRef.current) {
        return { success: false, error: 'WASM 模块尚未加载完成' };
      }

      const startTime = performance.now();
      
      try {
        const pixelArray = new Uint8Array(pixelData.buffer);
        const result = wasmModuleRef.current.embed_text(pixelArray, width, height, text, password);
        const processingTime = performance.now() - startTime;
        
        return {
          success: true,
          data: result,
          processingTime,
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : '嵌入过程中发生错误',
          processingTime: performance.now() - startTime,
        };
      }
    },
    []
  );

  const extractText = useCallback(
    (pixelData: Uint8ClampedArray, width: number, height: number, password: string): ProcessResult => {
      if (!wasmModuleRef.current) {
        return { success: false, error: 'WASM 模块尚未加载完成' };
      }

      const startTime = performance.now();
      
      try {
        const pixelArray = new Uint8Array(pixelData.buffer);
        const result = wasmModuleRef.current.extract_text(pixelArray, width, height, password);
        const processingTime = performance.now() - startTime;
        
        return {
          success: true,
          extractedText: result,
          processingTime,
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : '提取过程中发生错误',
          processingTime: performance.now() - startTime,
        };
      }
    },
    []
  );

  const getMaxTextLength = useCallback(
    (width: number, height: number): number => {
      if (!wasmModuleRef.current) {
        return 0;
      }
      return wasmModuleRef.current.get_max_text_length(width, height);
    },
    []
  );

  return {
    status,
    error,
    embedText,
    extractText,
    getMaxTextLength,
    isReady: status === 'ready',
  };
}
