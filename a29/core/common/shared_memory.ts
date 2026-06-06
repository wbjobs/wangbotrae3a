import { generateId } from "./utils.ts";

export interface SharedMemoryRegion {
  id: string;
  name: string;
  size: number;
  buffer: SharedArrayBuffer;
  createdAt: number;
  ownerId: string;
  readers: string[];
  refCount: number;
}

export interface SharedMemoryConfig {
  maxRegions?: number;
  defaultRegionSize?: number;
  allowCrossTransactionSharing?: boolean;
}

export const DEFAULT_SHARED_MEMORY_CONFIG: Required<SharedMemoryConfig> = {
  maxRegions: 100,
  defaultRegionSize: 64 * 1024,
  allowCrossTransactionSharing: false,
};

export class SharedMemoryManager {
  private regions: Map<string, SharedMemoryRegion> = new Map();
  private config: Required<SharedMemoryConfig>;
  private transactionRegions: Map<string, Set<string>> = new Map();

  constructor(config?: SharedMemoryConfig) {
    this.config = { ...DEFAULT_SHARED_MEMORY_CONFIG, ...config };
  }

  createRegion(
    name: string,
    size: number = this.config.defaultRegionSize,
    ownerId: string,
    transactionId?: string,
  ): SharedMemoryRegion {
    if (this.regions.size >= this.config.maxRegions) {
      throw new Error(
        `Shared memory region limit reached (${this.config.maxRegions})`,
      );
    }

    const id = `shmem-${generateId()}`;
    const buffer = new SharedArrayBuffer(size);

    const region: SharedMemoryRegion = {
      id,
      name,
      size,
      buffer,
      createdAt: Date.now(),
      ownerId,
      readers: [],
      refCount: 1,
    };

    this.regions.set(id, region);

    if (transactionId) {
      let transactionSet = this.transactionRegions.get(transactionId);
      if (!transactionSet) {
        transactionSet = new Set();
        this.transactionRegions.set(transactionId, transactionSet);
      }
      transactionSet.add(id);
    }

    return region;
  }

  getRegion(regionId: string): SharedMemoryRegion | undefined {
    return this.regions.get(regionId);
  }

  addReader(regionId: string, readerId: string): boolean {
    const region = this.regions.get(regionId);
    if (!region) return false;

    if (!region.readers.includes(readerId)) {
      region.readers.push(readerId);
    }
    return true;
  }

  acquireRegion(regionId: string): SharedMemoryRegion | undefined {
    const region = this.regions.get(regionId);
    if (!region) return undefined;

    region.refCount++;
    return region;
  }

  releaseRegion(regionId: string): boolean {
    const region = this.regions.get(regionId);
    if (!region) return false;

    region.refCount--;
    if (region.refCount <= 0) {
      this.regions.delete(regionId);
      this.transactionRegions.forEach((set) => set.delete(regionId));
    }
    return true;
  }

  writeBytes(
    regionId: string,
    data: Uint8Array,
    offset: number = 0,
  ): boolean {
    const region = this.regions.get(regionId);
    if (!region) return false;
    if (offset + data.length > region.size) return false;

    const view = new Uint8Array(region.buffer, offset, data.length);
    view.set(data);
    return true;
  }

  readBytes(
    regionId: string,
    offset: number = 0,
    length?: number,
  ): Uint8Array | null {
    const region = this.regions.get(regionId);
    if (!region) return null;

    const actualLength = length ?? region.size - offset;
    if (offset + actualLength > region.size) return null;

    return new Uint8Array(region.buffer, offset, actualLength);
  }

  writeObject<T>(regionId: string, obj: T, offset: number = 0): boolean {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    return this.writeBytes(regionId, bytes, offset);
  }

  readObject<T>(regionId: string, offset: number = 0): T | null {
    const bytes = this.readBytes(regionId, offset);
    if (!bytes) return null;

    try {
      const json = new TextDecoder().decode(bytes);
      return JSON.parse(json) as T;
    } catch {
      return null;
    }
  }

  createView(regionId: string): Uint8Array | null {
    const region = this.regions.get(regionId);
    if (!region) return null;
    return new Uint8Array(region.buffer);
  }

  getTransactionRegions(transactionId: string): SharedMemoryRegion[] {
    const regionIds = this.transactionRegions.get(transactionId);
    if (!regionIds) return [];

    const regions: SharedMemoryRegion[] = [];
    for (const id of regionIds) {
      const region = this.regions.get(id);
      if (region) regions.push(region);
    }
    return regions;
  }

  cleanupTransaction(transactionId: string): void {
    const regionIds = this.transactionRegions.get(transactionId);
    if (!regionIds) return;

    for (const id of regionIds) {
      this.releaseRegion(id);
    }
    this.transactionRegions.delete(transactionId);
  }

  getRegionCount(): number {
    return this.regions.size;
  }

  getTotalSize(): number {
    let total = 0;
    for (const region of this.regions.values()) {
      total += region.size;
    }
    return total;
  }

  clear(): void {
    this.regions.clear();
    this.transactionRegions.clear();
  }
}

export const globalSharedMemory = new SharedMemoryManager();

export interface SharedMemoryHandle {
  regionId: string;
  offset: number;
  length: number;
  dataType: "bytes" | "json" | "raw";
}

export function createSharedMemoryHandle(
  regionId: string,
  offset: number = 0,
  length: number = 0,
  dataType: "bytes" | "json" | "raw" = "json",
): SharedMemoryHandle {
  return { regionId, offset, length, dataType };
}

export class SharedMemoryBuffer {
  private regionId: string;
  private view: Uint8Array;
  private manager: SharedMemoryManager;
  private writeOffset: number = 0;

  constructor(
    manager: SharedMemoryManager,
    regionName: string,
    size: number,
    ownerId: string,
    transactionId?: string,
  ) {
    this.manager = manager;
    const region = manager.createRegion(regionName, size, ownerId, transactionId);
    this.regionId = region.id;
    this.view = new Uint8Array(region.buffer);
  }

  get id(): string {
    return this.regionId;
  }

  write(data: Uint8Array): number {
    if (this.writeOffset + data.length > this.view.length) {
      throw new Error("Shared memory buffer overflow");
    }
    this.view.set(data, this.writeOffset);
    const bytesWritten = data.length;
    this.writeOffset += bytesWritten;
    return bytesWritten;
  }

  read(length?: number): Uint8Array {
    const actualLength = length ?? this.writeOffset;
    return this.view.slice(0, actualLength);
  }

  writeObject<T>(obj: T): void {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    this.write(bytes);
  }

  readObject<T>(): T {
    const bytes = this.read();
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as T;
  }

  reset(): void {
    this.writeOffset = 0;
    this.view.fill(0);
  }

  handle(): SharedMemoryHandle {
    return createSharedMemoryHandle(this.regionId, 0, this.writeOffset, "json");
  }
}
