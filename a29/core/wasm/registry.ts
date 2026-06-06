import { WasmModule, SandboxConfig, DeploymentConfig } from "../common/types.ts";
import { WasmSandbox } from "./sandbox.ts";
import { WasiSyscallTracer } from "./tracing.ts";
import { WasmSandboxError, FunctionNotFoundError, ValidationError } from "../common/errors.ts";
import { validateFunctionId, sha256, ensureDir } from "../common/utils.ts";
import { join } from "@std/path";

export class WasmFunctionRegistry {
  private functions: Map<string, WasmModule> = new Map();
  private storageDir: string;
  private defaultSandboxConfig: SandboxConfig;
  private tracer?: WasiSyscallTracer;

  constructor(storageDir: string, defaultSandboxConfig?: SandboxConfig) {
    this.storageDir = storageDir;
    this.defaultSandboxConfig = defaultSandboxConfig ?? {};
    Deno.mkdirSync(storageDir, { recursive: true });
  }

  setTracer(tracer: WasiSyscallTracer): void {
    this.tracer = tracer;
  }

  getTracer(): WasiSyscallTracer | undefined {
    return this.tracer;
  }

  async deploy(config: DeploymentConfig): Promise<WasmModule> {
    if (!validateFunctionId(config.functionId)) {
      throw new ValidationError(
        `Invalid function ID: ${config.functionId}. Must match ^[a-zA-Z0-9_-]{1,128}$`,
      );
    }

    const wasmBytes = await Deno.readFile(config.wasmPath);
    const checksum = await sha256(wasmBytes);

    const storedPath = join(this.storageDir, `${config.functionId}.wasm`);
    await Deno.writeFile(storedPath, wasmBytes);

    const module: WasmModule = {
      id: config.functionId,
      name: config.functionId,
      version: "1.0.0",
      path: storedPath,
      checksum,
      createdAt: Date.now(),
      metadata: config.metadata ?? {},
    };

    this.functions.set(config.functionId, module);
    return module;
  }

  async undeploy(functionId: string): Promise<void> {
    const module = this.functions.get(functionId);
    if (!module) {
      throw new FunctionNotFoundError(functionId);
    }

    try {
      await Deno.remove(module.path);
    } catch (error) {
      console.warn(`Failed to delete Wasm file for ${functionId}:`, error);
    }

    this.functions.delete(functionId);
  }

  get(functionId: string): WasmModule {
    const module = this.functions.get(functionId);
    if (!module) {
      throw new FunctionNotFoundError(functionId);
    }
    return module;
  }

  has(functionId: string): boolean {
    return this.functions.has(functionId);
  }

  list(): WasmModule[] {
    return Array.from(this.functions.values());
  }

  async createSandbox(functionId: string, config?: SandboxConfig, tracer?: WasiSyscallTracer): Promise<WasmSandbox> {
    const module = this.get(functionId);

    const sandboxConfig: SandboxConfig = {
      ...this.defaultSandboxConfig,
      ...config,
    };

    const sandboxTracer = tracer ?? this.tracer;
    const sandbox = new WasmSandbox(functionId, sandboxConfig, sandboxTracer);

    try {
      const bytes = await Deno.readFile(module.path);
      const fileChecksum = await sha256(bytes);

      if (fileChecksum !== module.checksum) {
        throw new WasmSandboxError(
          `Checksum mismatch for function ${functionId}. File may be corrupted.`,
          functionId,
        );
      }

      await sandbox.load(bytes);
      return sandbox;
    } catch (error) {
      sandbox.close();
      if (error instanceof WasmSandboxError) {
        throw error;
      }
      throw new WasmSandboxError(
        `Failed to create sandbox for ${functionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        functionId,
        error instanceof Error ? error : undefined,
      );
    }
  }

  async invokeFunction(
    functionId: string,
    input: Parameters<WasmSandbox["execute"]>[0],
    sandboxConfig?: SandboxConfig,
    retryConfig?: Parameters<WasmSandbox["execute"]>[1],
  ): Promise<ReturnType<WasmSandbox["execute"]>> {
    const sandbox = await this.createSandbox(functionId, sandboxConfig);
    try {
      return await sandbox.execute(input, retryConfig);
    } finally {
      sandbox.close();
    }
  }

  async compensateFunction(
    functionId: string,
    context: Parameters<WasmSandbox["compensate"]>[0],
    compensationData: Parameters<WasmSandbox["compensate"]>[1],
    sandboxConfig?: SandboxConfig,
  ): Promise<ReturnType<WasmSandbox["compensate"]>> {
    const sandbox = await this.createSandbox(functionId, sandboxConfig);
    try {
      return await sandbox.compensate(context, compensationData);
    } finally {
      sandbox.close();
    }
  }

  getStorageDir(): string {
    return this.storageDir;
  }

  clear(): void {
    this.functions.clear();
  }

  async loadFromStorage(): Promise<void> {
    try {
      for await (const entry of Deno.readDir(this.storageDir)) {
        if (entry.isFile && entry.name.endsWith(".wasm")) {
          const functionId = entry.name.slice(0, -5);
          const filePath = join(this.storageDir, entry.name);

          try {
            const module = await WasmSandbox.createModule(functionId, filePath);
            this.functions.set(functionId, module);
          } catch (error) {
            console.warn(`Failed to load function ${functionId}:`, error);
          }
        }
      }
    } catch (error) {
      console.warn(`Failed to scan storage directory:`, error);
    }
  }
}
