import {
  FunctionInput,
  FunctionOutput,
  SandboxConfig,
  ExecutionContext,
} from "../../core/common/types.ts";
import { WasmSandbox } from "../../core/wasm/sandbox.ts";
import { FuelExhaustedError } from "../../core/common/errors.ts";

export class MockWasmSandbox extends WasmSandbox {
  private mockExecuteResult: FunctionOutput | null = null;
  private mockCompensateResult: FunctionOutput | null = null;
  private executeCallCount = 0;
  private compensateCallCount = 0;
  private lastExecuteInput: FunctionInput | null = null;
  private lastCompensateInput: {
    context: ExecutionContext;
    compensationData: Record<string, unknown>;
  } | null = null;

  constructor(functionId: string, config?: SandboxConfig) {
    super(functionId, config);
  }

  setMockExecuteResult(result: FunctionOutput): void {
    this.mockExecuteResult = result;
  }

  setMockCompensateResult(result: FunctionOutput): void {
    this.mockCompensateResult = result;
  }

  getExecuteCallCount(): number {
    return this.executeCallCount;
  }

  getCompensateCallCount(): number {
    return this.compensateCallCount;
  }

  getLastExecuteInput(): FunctionInput | null {
    return this.lastExecuteInput;
  }

  getLastCompensateInput(): {
    context: ExecutionContext;
    compensationData: Record<string, unknown>;
  } | null {
    return this.lastCompensateInput;
  }

  override async load(_bytes: Uint8Array): Promise<void> {
  }

  override async loadFromFile(_path: string): Promise<void> {
  }

  override async execute(
    input: FunctionInput,
    _retryConfig?: { maxAttempts: number; backoffMs: number; backoffMultiplier: number },
  ): Promise<FunctionOutput> {
    this.executeCallCount++;
    this.lastExecuteInput = input;

    if (!this.mockExecuteResult) {
      throw new Error("Mock execute result not set");
    }

    return { ...this.mockExecuteResult };
  }

  override async compensate(
    context: ExecutionContext & { originalInput?: Record<string, unknown> },
    compensationData: Record<string, unknown>,
  ): Promise<FunctionOutput> {
    this.compensateCallCount++;
    this.lastCompensateInput = { context, compensationData };

    if (!this.mockCompensateResult) {
      return { success: true, data: { compensated: true } };
    }

    return { ...this.mockCompensateResult };
  }
}

export function createSuccessFunction(): MockWasmSandbox {
  const sandbox = new MockWasmSandbox("success-fn");
  sandbox.setMockExecuteResult({
    success: true,
    data: { result: "ok" },
    compensationData: { id: "comp-123" },
  });
  sandbox.setMockCompensateResult({
    success: true,
    data: { compensated: true },
  });
  return sandbox;
}

export function createFailureFunction(
  errorMessage: string = "Execution failed",
): MockWasmSandbox {
  const sandbox = new MockWasmSandbox("failure-fn");
  sandbox.setMockExecuteResult({
    success: false,
    error: errorMessage,
  });
  return sandbox;
}

export function createCompensationFailureFunction(): MockWasmSandbox {
  const sandbox = new MockWasmSandbox("comp-fail-fn");
  sandbox.setMockExecuteResult({
    success: true,
    data: { result: "ok" },
    compensationData: { id: "comp-456" },
  });
  sandbox.setMockCompensateResult({
    success: false,
    error: "Compensation failed",
  });
  return sandbox;
}

export function createDelayedFunction(delayMs: number): MockWasmSandbox {
  const sandbox = new MockWasmSandbox("delayed-fn", {
    maxExecutionTimeMs: delayMs + 1000,
  });
  sandbox.setMockExecuteResult({
    success: true,
    data: { result: "ok", delayed: delayMs },
    compensationData: { id: "comp-delayed" },
  });
  return sandbox;
}

export function createFuelExhaustedFunction(fuelLimit: number = 10000): MockWasmSandbox {
  const sandbox = new MockWasmSandbox("infinite-loop-fn", {
    fuelLimit,
  });
  sandbox.execute = async function (this: MockWasmSandbox, input: FunctionInput, _retryConfig?: any) {
    (this as any).executeCallCount++;
    (this as any).lastExecuteInput = input;
    throw new FuelExhaustedError("infinite-loop-fn", fuelLimit);
  };
  sandbox.setMockExecuteResult({
    success: true,
    data: {},
    compensationData: { id: "comp-fuel" },
  });
  sandbox.setMockCompensateResult({
    success: true,
    data: { compensated: true, reason: "fuel exhausted" },
  });
  return sandbox;
}
