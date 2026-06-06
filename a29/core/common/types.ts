export interface FunctionInput {
  payload: Record<string, unknown>;
  context: ExecutionContext;
}

export interface SharedMemoryHandle {
  regionId: string;
  offset: number;
  length: number;
  dataType: "bytes" | "json" | "raw";
}

export interface FunctionOutput {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
  compensationData?: Record<string, unknown>;
  sharedMemory?: SharedMemoryHandle;
}

export interface FunctionInput {
  payload: Record<string, unknown>;
  context: ExecutionContext;
  sharedMemory?: SharedMemoryHandle;
}

export interface ExecutionContext {
  functionId: string;
  executionId: string;
  transactionId: string;
  stepIndex: number;
  metadata: Record<string, string>;
}

export interface WasmModule {
  id: string;
  name: string;
  version: string;
  path: string;
  checksum: string;
  createdAt: number;
  metadata: Record<string, string>;
}

export interface FunctionStep {
  id: string;
  functionId: string;
  name: string;
  input: Record<string, unknown>;
  retryConfig?: RetryConfig;
  timeoutMs?: number;
}

export interface RetryConfig {
  maxAttempts: number;
  backoffMs: number;
  backoffMultiplier: number;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  version: string;
  steps: FunctionStep[];
  onFailure?: "rollback" | "stop" | "continue";
}

export interface ExecutionStepResult {
  stepId: string;
  functionId: string;
  success: boolean;
  output: FunctionOutput;
  executionTimeMs: number;
  attempt: number;
}

export interface TransactionState {
  id: string;
  workflowId: string;
  status: "pending" | "running" | "completed" | "failed" | "rolling_back" | "rolled_back";
  startTime: number;
  endTime?: number;
  results: ExecutionStepResult[];
  currentStepIndex: number;
  error?: string;
}

export interface SandboxConfig {
  memoryPages?: number;
  maxExecutionTimeMs?: number;
  fuelLimit?: number;
  enableWasi?: boolean;
  allowedPaths?: string[];
  envVars?: Record<string, string>;
}

export interface CompensationResult {
  stepId: string;
  functionId: string;
  success: boolean;
  output: FunctionOutput;
  executionTimeMs: number;
}

export interface DeploymentConfig {
  functionId: string;
  wasmPath: string;
  metadata?: Record<string, string>;
}
