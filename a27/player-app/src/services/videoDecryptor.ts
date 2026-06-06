import { invoke } from '@tauri-apps/api/tauri';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface DecryptionKey {
  key: string;
  iv: string;
}

export interface DecryptionSession {
  videoId: string;
  key: string;
  baseIv: string;
  currentChunkIndex: number;
}

export interface StreamChunkPayload {
  video_id: string;
  chunk_index: number;
  data: number[];
  bytes_read: number;
  total_bytes: number;
  is_last: boolean;
}

export class VideoDecryptor {
  private keyCache: Map<string, DecryptionKey> = new Map();
  private activeSessions: Map<string, DecryptionSession> = new Map();
  private retryCount: Map<string, number> = new Map();
  private activeStreams: Map<string, {
    controller: ReadableStreamDefaultController;
    unlisten: UnlistenFn;
  }> = new Map();
  private readonly MAX_RETRIES = 3;

  async getKey(videoId: string): Promise<DecryptionKey | null> {
    if (this.keyCache.has(videoId)) {
      return this.keyCache.get(videoId)!;
    }

    try {
      const result = await invoke<Option<[string, string]>>('get_encryption_key', { videoId });
      if (result) {
        const keyData: DecryptionKey = { key: result[0], iv: result[1] };
        this.keyCache.set(videoId, keyData);
        return keyData;
      }
    } catch (error) {
      console.error('Failed to get key from keychain:', error);
    }

    return null;
  }

  async storeKey(videoId: string, key: string, iv: string): Promise<void> {
    this.keyCache.set(videoId, { key, iv });
    await invoke('store_encryption_key', { videoId, key, iv });
  }

  async createSession(videoId: string, key: string, baseIv: string): Promise<void> {
    try {
      await invoke('create_decrypt_session', { videoId, keyHex: key, baseIvHex: baseIv });
      this.activeSessions.set(videoId, {
        videoId,
        key,
        baseIv,
        currentChunkIndex: 0,
      });
      this.retryCount.set(videoId, 0);
    } catch (error) {
      console.error('Failed to create decryption session:', error);
      throw error;
    }
  }

  async closeSession(videoId: string): Promise<void> {
    try {
      await invoke('close_decrypt_session', { videoId });
    } catch (error) {
      console.error('Failed to close decryption session:', error);
    } finally {
      this.activeSessions.delete(videoId);
      this.retryCount.delete(videoId);
    }
  }

  async resetSession(videoId: string): Promise<void> {
    try {
      await invoke('reset_decrypt_session', { videoId });
      const session = this.activeSessions.get(videoId);
      if (session) {
        session.currentChunkIndex = 0;
      }
      this.retryCount.set(videoId, 0);
    } catch (error) {
      console.error('Failed to reset decryption session:', error);
      throw error;
    }
  }

  async decryptChunkWithSession(
    videoId: string,
    encryptedData: Uint8Array,
    chunkIndex?: number,
  ): Promise<Uint8Array> {
    const session = this.activeSessions.get(videoId);
    if (!session) {
      throw new Error(`No active decryption session for video: ${videoId}`);
    }

    let retries = this.retryCount.get(videoId) || 0;
    let lastError: Error | null = null;

    while (retries < this.MAX_RETRIES) {
      try {
        const decrypted = await invoke<number[]>('decrypt_chunk_with_session', {
          videoId,
          encryptedData: Array.from(encryptedData),
          chunkIndex,
        });
        
        const result = new Uint8Array(decrypted);
        
        if (this.validateDecryptedData(result)) {
          if (chunkIndex === undefined) {
            session.currentChunkIndex++;
          }
          this.retryCount.set(videoId, 0);
          return result;
        } else {
          throw new Error('Decrypted data validation failed');
        }
      } catch (error) {
        lastError = error as Error;
        retries++;
        console.warn(`Decryption attempt ${retries} failed: ${lastError.message}`);
        
        if (retries < this.MAX_RETRIES) {
          await this.resetSession(videoId);
          await new Promise(resolve => setTimeout(resolve, 100 * retries));
        }
      }
    }

    console.error(`Decryption failed after ${this.MAX_RETRIES} attempts`);
    throw lastError || new Error('Decryption failed');
  }

  private validateDecryptedData(data: Uint8Array): boolean {
    if (data.length === 0) {
      return false;
    }

    if (data.length >= 4) {
      const signature = [data[0], data[1], data[2], data[3]];
      const mp4Signature = [0x00, 0x00, 0x00, 0x18];
      const isMp4 = signature.every((b, i) => b === mp4Signature[i]);
      
      if (!isMp4 && data.length > 256) {
        let zeroCount = 0;
        for (let i = 0; i < 256; i++) {
          if (data[i] === 0) zeroCount++;
        }
        if (zeroCount > 200) {
          return false;
        }
      }
    }

    return true;
  }

  async decryptChunk(encryptedData: Uint8Array, key: string, iv: string): Promise<Uint8Array> {
    try {
      const decrypted = await invoke<number[]>('decrypt_chunk', {
        encryptedData: Array.from(encryptedData),
        keyHex: key,
        ivHex: iv,
      });
      return new Uint8Array(decrypted);
    } catch (error) {
      console.error('Decryption failed:', error);
      throw error;
    }
  }

  async startStreamPlayback(
    videoId: string,
    filePath: string,
    key: string,
    baseIv: string,
    onProgress?: (bytesRead: number, totalBytes: number) => void,
  ): Promise<ReadableStream<Uint8Array>> {
    if (this.activeStreams.has(videoId)) {
      await this.stopStreamPlayback(videoId);
    }

    const fileSize = await invoke<number>('stream_video_to_frontend', {
      videoId,
      filePath,
      keyHex: key,
      baseIvHex: baseIv,
    });

    let streamController: ReadableStreamDefaultController<Uint8Array>;

    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        streamController = controller;
      },
      cancel: async () => {
        await this.stopStreamPlayback(videoId);
      },
    });

    const unlisten = await listen<StreamChunkPayload>('stream-chunk', (event) => {
      if (event.payload.video_id !== videoId) return;
      
      const data = new Uint8Array(event.payload.data);
      
      try {
        streamController!.enqueue(data);
      } catch (e) {
        console.warn('Stream controller enqueue failed:', e);
      }

      if (onProgress) {
        onProgress(event.payload.bytes_read, event.payload.total_bytes);
      }
    });

    const unlistenEnd = await listen<string>('stream-end', (event) => {
      if (event.payload !== videoId) return;
      try {
        streamController!.close();
      } catch (e) {
        // already closed
      }
      this.cleanupStream(videoId);
    });

    const unlistenError = await listen<{ videoId: string; error: string }>('stream-error', (event) => {
      if (event.payload.videoId !== videoId) return;
      try {
        streamController!.error(new Error(event.payload.error));
      } catch (e) {
        // already errored
      }
      this.cleanupStream(videoId);
    });

    this.activeStreams.set(videoId, {
      controller: streamController!,
      unlisten: () => {
        unlisten();
        unlistenEnd();
        unlistenError();
      },
    });

    return stream;
  }

  async stopStreamPlayback(videoId: string): Promise<void> {
    try {
      await invoke('close_stream', { videoId });
    } catch (error) {
      console.error('Failed to close stream:', error);
    }
    this.cleanupStream(videoId);
  }

  private cleanupStream(videoId: string): void {
    const stream = this.activeStreams.get(videoId);
    if (stream) {
      stream.unlisten();
      this.activeStreams.delete(videoId);
    }
  }

  async decryptFileStreamed(
    encryptedFile: File,
    key: string,
    iv: string,
    onProgress?: (percent: number) => void,
  ): Promise<Blob> {
    const filePath = await this.writeFileToTemp(encryptedFile);
    const videoId = `stream_${Date.now()}`;

    try {
      const stream = await this.startStreamPlayback(videoId, filePath, key, iv, (read, total) => {
        if (onProgress && total > 0) {
          onProgress(Math.round((read / total) * 100));
        }
      });

      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }

      const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const result = new Uint8Array(totalLength);
      let position = 0;
      for (const chunk of chunks) {
        result.set(chunk, position);
        position += chunk.length;
      }

      return new Blob([result], { type: 'video/mp4' });
    } finally {
      await this.stopStreamPlayback(videoId);
    }
  }

  private async writeFileToTemp(file: File): Promise<string> {
    const arrayBuffer = await file.arrayBuffer();
    const uint8Array = new Uint8Array(arrayBuffer);
    
    const tempData: number[] = Array.from(uint8Array);
    const tempPath = await invoke<string>('write_temp_file', {
      fileName: file.name,
      data: tempData,
    });
    
    return tempPath;
  }

  hasActiveSession(videoId: string): boolean {
    return this.activeSessions.has(videoId);
  }

  getCurrentChunkIndex(videoId: string): number {
    return this.activeSessions.get(videoId)?.currentChunkIndex || 0;
  }

  clearCache(): void {
    this.keyCache.clear();
    this.activeSessions.clear();
    this.retryCount.clear();
    
    for (const [videoId] of this.activeStreams) {
      this.cleanupStream(videoId);
    }
  }
}

export const videoDecryptor = new VideoDecryptor();
