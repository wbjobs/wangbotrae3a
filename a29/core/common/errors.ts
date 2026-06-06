export class WasmSandboxError extends Error {
  constructor(
    message: string,
    public readonly functionId?: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "WasmSandboxError";
  }
}

export class WasmExecutionError extends Error {
  constructor(
    message: string,
    public readonly functionId: string,
    public readonly executionId: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "WasmExecutionError";
  }
}

export class CompensationError extends Error {
  constructor(
    message: string,
    public readonly stepId: string,
    public readonly functionId: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "CompensationError";
  }
}

export class TransactionError extends Error {
  constructor(
    message: string,
    public readonly transactionId: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "TransactionError";
  }
}

export class FunctionNotFoundError extends Error {
  constructor(public readonly functionId: string) {
    super(`Function not found: ${functionId}`);
    this.name = "FunctionNotFoundError";
  }
}

export class WorkflowNotFoundError extends Error {
  constructor(public readonly workflowId: string) {
    super(`Workflow not found: ${workflowId}`);
    this.name = "WorkflowNotFoundError";
  }
}

export class TimeoutError extends Error {
  constructor(
    message: string,
    public readonly timeoutMs: number,
  ) {
    super(message);
    this.name = "TimeoutError";
  }
}

export class FuelExhaustedError extends Error {
  constructor(
    public readonly functionId: string,
    public readonly fuelLimit: number,
  ) {
    super(`Function ${functionId} fuel exhausted (limit: ${fuelLimit}, infinite loop detected)`);
    this.name = "FuelExhaustedError";
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}
