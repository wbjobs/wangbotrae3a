import { encodeHex } from "@std/encoding/hex";
import { generate as generateUuid } from "@std/uuid/v1";
import { TimeoutError } from "./errors.ts";

export async function sha256(data: Uint8Array): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return encodeHex(new Uint8Array(hashBuffer));
}

export function generateId(): string {
  return generateUuid();
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage?: string,
): Promise<T> {
  let timeoutId: number | null = null;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new TimeoutError(
          errorMessage ?? `Operation timed out after ${timeoutMs}ms`,
          timeoutMs,
        ),
      );
    }, timeoutMs) as unknown as number;
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

export async function retry<T>(
  fn: () => Promise<T>,
  maxAttempts: number,
  backoffMs: number,
  backoffMultiplier: number = 1,
): Promise<T> {
  let lastError: unknown;
  let currentBackoff = backoffMs;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await sleep(currentBackoff);
        currentBackoff *= backoffMultiplier;
      }
    }
  }

  throw lastError;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function validateFunctionId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function validateWorkflowId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }
  const seconds = Math.floor(ms / 1000);
  const remainingMs = ms % 1000;
  return `${seconds}s ${remainingMs}ms`;
}

export function serializeToBytes(obj: unknown): Uint8Array {
  const json = JSON.stringify(obj);
  return new TextEncoder().encode(json);
}

export function deserializeFromBytes(bytes: Uint8Array): unknown {
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json);
}

export async function readWasmFile(path: string): Promise<Uint8Array> {
  return await Deno.readFile(path);
}

export async function writeWasmFile(path: string, data: Uint8Array): Promise<void> {
  await Deno.writeFile(path, data);
}

export async function ensureDir(path: string): Promise<void> {
  try {
    await Deno.stat(path);
  } catch {
    await Deno.mkdir(path, { recursive: true });
  }
}
