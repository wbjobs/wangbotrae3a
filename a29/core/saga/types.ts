import {
  TransactionState,
  ExecutionStepResult,
  CompensationResult,
  WorkflowDefinition,
  ExecutionContext,
  FunctionOutput,
} from "../common/types.ts";

export interface SagaTransactionState extends TransactionState {
  compensationResults: CompensationResult[];
  workflow: WorkflowDefinition;
}

export interface SagaStepExecution {
  stepId: string;
  functionId: string;
  name: string;
  status: "pending" | "running" | "completed" | "failed" | "compensating" | "compensated" | "compensation_failed";
  input: Record<string, unknown>;
  result?: ExecutionStepResult;
  compensationResult?: CompensationResult;
  startedAt?: number;
  completedAt?: number;
  compensationStartedAt?: number;
  compensationCompletedAt?: number;
}

export interface SagaExecutionPlan {
  transactionId: string;
  workflow: WorkflowDefinition;
  steps: SagaStepExecution[];
  globalInput: Record<string, unknown>;
}

export interface SagaOptions {
  maxCompensationAttempts?: number;
  compensationBackoffMs?: number;
  continueOnCompensationFailure?: boolean;
  enableLogging?: boolean;
  logDir?: string;
}

export interface SagaEvent {
  type:
    | "transaction_started"
    | "transaction_completed"
    | "transaction_failed"
    | "transaction_rolling_back"
    | "transaction_rolled_back"
    | "step_started"
    | "step_completed"
    | "step_failed"
    | "compensation_started"
    | "compensation_completed"
    | "compensation_failed";
  transactionId: string;
  workflowId: string;
  timestamp: number;
  data?: Record<string, unknown>;
}

export type SagaEventListener = (event: SagaEvent) => void | Promise<void>;

export interface StepExecutionContext {
  transactionId: string;
  stepIndex: number;
  step: SagaStepExecution;
  previousResults: ExecutionStepResult[];
}

export interface CompensationContext extends ExecutionContext {
  originalInput: Record<string, unknown>;
  originalOutput?: FunctionOutput;
  failureReason: string;
  failedStepIndex: number;
}
