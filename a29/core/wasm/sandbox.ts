import {
  FunctionInput,
  FunctionOutput,
  SandboxConfig,
  WasmModule,
  ExecutionContext,
} from "../common/types.ts";
import {
  WasmSandboxError,
  WasmExecutionError,
  FunctionNotFoundError,
  ValidationError,
  FuelExhaustedError,
} from "../common/errors.ts";
import {
  generateId,
  serializeToBytes,
  deserializeFromBytes,
  withTimeout,
  sha256,
  retry,
} from "../common/utils.ts";
import { WasiPreview2 } from "./wasi_preview2.ts";
import { WasiSyscallTracer } from "./tracing.ts";

export const DEFAULT_SANDBOX_CONFIG: Required<SandboxConfig> = {
  memoryPages: 256,
  maxExecutionTimeMs: 30000,
  fuelLimit: 10_000_000,
  enableWasi: true,
  allowedPaths: [],
  envVars: {},
};

export class WasmSandbox {
  private config: Required<SandboxConfig>;
  private wasi: WasiPreview2;
  private module: WebAssembly.Module | null = null;
  private instance: WebAssembly.Instance | null = null;
  private memory: WebAssembly.Memory | null = null;
  private functionId: string;
  private executionId: string | null = null;
  private fuel: number = 0;
  private tracer?: WasiSyscallTracer;

  constructor(functionId: string, config?: SandboxConfig, tracer?: WasiSyscallTracer) {
    this.functionId = functionId;
    this.config = { ...DEFAULT_SANDBOX_CONFIG, ...config };
    this.tracer = tracer;
    this.wasi = new WasiPreview2(this.config, tracer);
  }

  setTracer(tracer: WasiSyscallTracer): void {
    this.tracer = tracer;
    this.wasi.setTracer(tracer);
  }

  getTracer(): WasiSyscallTracer | undefined {
    return this.tracer;
  }

  async load(bytes: Uint8Array): Promise<void> {
    try {
      this.module = await WebAssembly.compile(bytes as BufferSource);

      const memory = new WebAssembly.Memory({
        initial: this.config.memoryPages,
        maximum: this.config.memoryPages * 2,
      });
      this.memory = memory;

      const imports: WebAssembly.Imports = {
        ...(this.wasi.getImports() as unknown as WebAssembly.Imports),
        env: {
          memory,
          sdk_malloc: this.wrapHostFunction(this.sdkMalloc.bind(this) as (...args: unknown[]) => unknown),
          sdk_free: this.wrapHostFunction(this.sdkFree.bind(this) as (...args: unknown[]) => unknown),
          sdk_read_input: this.wrapHostFunction(this.sdkReadInput.bind(this) as (...args: unknown[]) => unknown),
          sdk_write_output: this.wrapHostFunction(this.sdkWriteOutput.bind(this) as (...args: unknown[]) => unknown),
          sdk_log: this.wrapHostFunction(this.sdkLog.bind(this) as (...args: unknown[]) => unknown),
          sdk_get_context: this.wrapHostFunction(this.sdkGetContext.bind(this) as (...args: unknown[]) => unknown),
          sdk_set_compensation_data: this.wrapHostFunction(this.sdkSetCompensationData.bind(this) as (...args: unknown[]) => unknown),
        },
      };

      const instantiateOptions = {
        fuel: this.config.fuelLimit,
      };

      this.instance = await (WebAssembly.instantiate as any)(this.module, imports, instantiateOptions);

      if (this.config.enableWasi) {
        const wasmExports = this.instance!.exports as Record<string, unknown>;
        if (typeof wasmExports._initialize === "function") {
          wasmExports._initialize();
        }
      }
    } catch (error) {
      throw new WasmSandboxError(
        `Failed to load Wasm module: ${error instanceof Error ? error.message : String(error)}`,
        this.functionId,
        error instanceof Error ? error : undefined,
      );
    }
  }

  async loadFromFile(path: string): Promise<void> {
    try {
      const bytes = await Deno.readFile(path);
      await this.load(bytes);
    } catch (error) {
      if (error instanceof WasmSandboxError) {
        throw error;
      }
      throw new WasmSandboxError(
        `Failed to read Wasm file: ${error instanceof Error ? error.message : String(error)}`,
        this.functionId,
        error instanceof Error ? error : undefined,
      );
    }
  }

  async execute(
    input: FunctionInput,
    retryConfig?: { maxAttempts: number; backoffMs: number; backoffMultiplier: number },
  ): Promise<FunctionOutput> {
    if (!this.instance) {
      throw new WasmSandboxError("Wasm module not loaded", this.functionId);
    }

    this.executionId = generateId();
    if (this.tracer) {
      this.tracer.setFunctionContext(this.functionId, this.executionId);
    }
    this.wasi.clearBuffers();

    const inputBytes = serializeToBytes(input);
    this.wasi.setStdin(inputBytes);

    try {
      const executeFn = async (): Promise<FunctionOutput> => {
        return await withTimeout(
          this.callWasmFunction("execute"),
          this.config.maxExecutionTimeMs,
          `Function execution timed out after ${this.config.maxExecutionTimeMs}ms`,
        );
      };

      if (retryConfig) {
        return await retry(
          executeFn,
          retryConfig.maxAttempts,
          retryConfig.backoffMs,
          retryConfig.backoffMultiplier,
        );
      }

      return await executeFn();
    } catch (error) {
      if (error instanceof WasmExecutionError) {
        throw error;
      }
      throw new WasmExecutionError(
        `Execution failed: ${error instanceof Error ? error.message : String(error)}`,
        this.functionId,
        this.executionId,
        error instanceof Error ? error : undefined,
      );
    }
  }

  async compensate(
    context: ExecutionContext & { originalInput?: Record<string, unknown> },
    compensationData: Record<string, unknown>,
  ): Promise<FunctionOutput> {
    if (!this.instance) {
      throw new WasmSandboxError("Wasm module not loaded", this.functionId);
    }

    this.executionId = generateId();
    if (this.tracer) {
      this.tracer.setFunctionContext(this.functionId, this.executionId);
    }
    this.wasi.clearBuffers();

    const payload: Record<string, unknown> = {
      ...compensationData,
    };

    if (context.originalInput) {
      payload.originalInput = context.originalInput;
    }

    const input: FunctionInput = {
      payload,
      context,
    };

    const inputBytes = serializeToBytes(input);
    this.wasi.setStdin(inputBytes);

    try {
      return await withTimeout(
        this.callWasmFunction("compensate"),
        this.config.maxExecutionTimeMs,
        `Compensation timed out after ${this.config.maxExecutionTimeMs}ms`,
      );
    } catch (error) {
      if (error instanceof WasmExecutionError) {
        throw error;
      }
      throw new WasmExecutionError(
        `Compensation failed: ${error instanceof Error ? error.message : String(error)}`,
        this.functionId,
        this.executionId,
        error instanceof Error ? error : undefined,
      );
    }
  }

  private resetFuel(): void {
    if (!this.instance) return;
    const wasmAny = WebAssembly as any;
    if (typeof wasmAny.Instance?.fuelAdd === "string") {
      const exports = this.instance.exports as Record<string, unknown>;
      const fuelAddFn = exports[wasmAny.Instance.fuelAdd];
      if (typeof fuelAddFn === "function") {
        (fuelAddFn as (fuel: number) => void)(this.config.fuelLimit);
      }
    }
  }

  private isFuelExhaustedError(error: unknown): boolean {
    if (error instanceof WebAssembly.RuntimeError) {
      const msg = error.message.toLowerCase();
      return msg.includes("fuel") && (msg.includes("exhausted") || msg.includes("out of"));
    }
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      return msg.includes("fuel") && (msg.includes("exhausted") || msg.includes("out of"));
    }
    return false;
  }

  private async callWasmFunction(functionName: string): Promise<FunctionOutput> {
    const exports = this.instance!.exports as Record<string, unknown>;
    const wasmFn = exports[functionName] as (() => number) | undefined;

    if (!wasmFn || typeof wasmFn !== "function") {
      throw new FunctionNotFoundError(`${this.functionId}::${functionName}`);
    }

    try {
      this.resetFuel();
      const resultPtr = wasmFn();
      const output = this.readFunctionOutput(resultPtr);

      const stderr = this.wasi.getStderr();
      if (stderr.length > 0) {
        const stderrStr = new TextDecoder().decode(stderr);
        output.error = output.error ? `${output.error}\n${stderrStr}` : stderrStr;
      }

      return output;
    } catch (error) {
      if (this.isFuelExhaustedError(error)) {
        throw new FuelExhaustedError(this.functionId, this.config.fuelLimit);
      }
      if (error instanceof WasmExecutionError || error instanceof FunctionNotFoundError || error instanceof FuelExhaustedError) {
        throw error;
      }
      throw new WasmExecutionError(
        `Wasm function call failed: ${error instanceof Error ? error.message : String(error)}`,
        this.functionId,
        this.executionId!,
        error instanceof Error ? error : undefined,
      );
    }
  }

  private readFunctionOutput(ptr: number): FunctionOutput {
    if (!this.memory) {
      throw new WasmSandboxError("Memory not initialized", this.functionId);
    }

    const view = new DataView(this.memory.buffer);
    const length = view.getUint32(ptr, true);
    const dataPtr = view.getUint32(ptr + 4, true);

    const bytes = new Uint8Array(this.memory.buffer, dataPtr, length);
    const output = deserializeFromBytes(bytes) as FunctionOutput;

    this.sdkFree(dataPtr);

    return output;
  }

  private wrapHostFunction(fn: (...args: unknown[]) => unknown): (...args: unknown[]) => unknown {
    return (...args: unknown[]) => {
      try {
        return fn(...args);
      } catch (error) {
        console.error(`Host function error:`, error);
        if (error instanceof WebAssembly.RuntimeError) {
          throw error;
        }
        throw new WebAssembly.RuntimeError(
          error instanceof Error ? error.message : String(error),
        );
      }
    };
  }

  private sdkMalloc(size: number): number {
    if (!this.memory) {
      throw new WasmSandboxError("Memory not initialized", this.functionId);
    }

    const exports = this.instance!.exports as Record<string, unknown>;
    const alloc = exports["sdk_malloc"] as ((size: number) => number) | undefined;

    if (alloc && typeof alloc === "function") {
      return alloc(size);
    }

    throw new WasmSandboxError("Memory allocation not available", this.functionId);
  }

  private sdkFree(ptr: number): void {
    const exports = this.instance!.exports as Record<string, unknown>;
    const free = exports["sdk_free"] as ((ptr: number) => void) | undefined;

    if (free && typeof free === "function") {
      free(ptr);
    }
  }

  private sdkReadInput(ptr: number, len: number): number {
    const stdin = this.wasi.getStdout();
    const data = stdin.slice(0, len);
    const view = new Uint8Array(this.memory!.buffer, ptr, len);
    view.set(data);
    return data.length;
  }

  private sdkWriteOutput(ptr: number, len: number): void {
    const data = new Uint8Array(this.memory!.buffer, ptr, len);
    this.wasi.setStdin(data);
  }

  private sdkLog(level: number, ptr: number, len: number): void {
    const data = new Uint8Array(this.memory!.buffer, ptr, len);
    const message = new TextDecoder().decode(data);
    const levels = ["DEBUG", "INFO", "WARN", "ERROR"];
    const levelStr = levels[level] || "UNKNOWN";
    console.log(`[Wasm ${levelStr}] ${this.functionId}: ${message}`);
  }

  private sdkGetContext(): number {
    throw new ValidationError("Context should be provided via stdin");
  }

  private sdkSetCompensationData(ptr: number, len: number): void {
    const data = new Uint8Array(this.memory!.buffer, ptr, len);
    const compensationData = deserializeFromBytes(data) as Record<string, unknown>;
    console.log(`[Wasm Compensation Data] ${this.functionId}:`, compensationData);
  }

  getExecutionId(): string | null {
    return this.executionId;
  }

  getFunctionId(): string {
    return this.functionId;
  }

  getStdout(): string {
    return new TextDecoder().decode(this.wasi.getStdout());
  }

  getStderr(): string {
    return new TextDecoder().decode(this.wasi.getStderr());
  }

  close(): void {
    this.instance = null;
    this.module = null;
    this.memory = null;
    this.wasi.clearBuffers();
  }

  static async createModule(
    functionId: string,
    wasmPath: string,
    metadata?: Record<string, string>,
  ): Promise<WasmModule> {
    const bytes = await Deno.readFile(wasmPath);
    const checksum = await sha256(bytes);

    return {
      id: functionId,
      name: functionId,
      version: "1.0.0",
      path: wasmPath,
      checksum,
      createdAt: Date.now(),
      metadata: metadata ?? {},
    };
  }
}
