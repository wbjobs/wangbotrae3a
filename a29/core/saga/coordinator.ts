import {
  WorkflowDefinition,
  FunctionInput,
  FunctionOutput,
  FunctionStep,
  ExecutionStepResult,
  CompensationResult,
  SandboxConfig,
  SharedMemoryHandle,
} from "../common/types.ts";
import {
  TransactionError,
  CompensationError,
  FunctionNotFoundError,
} from "../common/errors.ts";
import { generateId, retry, sleep } from "../common/utils.ts";
import { SharedMemoryManager, globalSharedMemory } from "../common/shared_memory.ts";
import { WasmFunctionRegistry } from "../wasm/registry.ts";
import { WasiSyscallTracer } from "../wasm/tracing.ts";
import {
  SagaTransactionState,
  SagaStepExecution,
  SagaExecutionPlan,
  SagaOptions,
  SagaEvent,
  SagaEventListener,
  StepExecutionContext,
  CompensationContext,
} from "./types.ts";

const DEFAULT_SAGA_OPTIONS: Required<SagaOptions> = {
  maxCompensationAttempts: 3,
  compensationBackoffMs: 1000,
  continueOnCompensationFailure: false,
  enableLogging: true,
  logDir: "./logs",
};

export interface SharedMemoryOptions {
  enabled?: boolean;
  manager?: SharedMemoryManager;
  regionSize?: number;
}

export class SagaCoordinator {
  private registry: WasmFunctionRegistry;
  private options: Required<SagaOptions>;
  private transactions: Map<string, SagaTransactionState> = new Map();
  private listeners: Set<SagaEventListener> = new Set();
  private sandboxConfig?: SandboxConfig;
  private sharedMemory: SharedMemoryManager;
  private sharedMemoryEnabled: boolean;
  private sharedMemoryRegionSize: number;

  constructor(
    registry: WasmFunctionRegistry,
    options?: SagaOptions,
    sandboxConfig?: SandboxConfig,
    sharedMemoryOptions?: SharedMemoryOptions,
  ) {
    this.registry = registry;
    this.options = { ...DEFAULT_SAGA_OPTIONS, ...options };
    this.sandboxConfig = sandboxConfig;
    this.sharedMemory = sharedMemoryOptions?.manager ?? globalSharedMemory;
    this.sharedMemoryEnabled = sharedMemoryOptions?.enabled ?? false;
    this.sharedMemoryRegionSize = sharedMemoryOptions?.regionSize ?? 64 * 1024;
  }

  enableSharedMemory(enabled: boolean = true): void {
    this.sharedMemoryEnabled = enabled;
  }

  getSharedMemoryManager(): SharedMemoryManager {
    return this.sharedMemory;
  }

  setTracer(tracer: WasiSyscallTracer): void {
    this.registry.setTracer(tracer);
  }

  getTransactions(): Map<string, SagaTransactionState> {
    return this.transactions;
  }

  clearTransactions(): void {
    this.transactions.clear();
    this.sharedMemory.clear();
  }

  addEventListener(listener: SagaEventListener): void {
    this.listeners.add(listener);
  }

  removeEventListener(listener: SagaEventListener): void {
    this.listeners.delete(listener);
  }

  private async emitEvent(event: SagaEvent): Promise<void> {
    for (const listener of this.listeners) {
      try {
          await listener(event);
      } catch (error) {
        console.error("Error in Saga event listener:", error);
      }
    }

    if (this.options.enableLogging) {
      await this.logEvent(event);
    }
  }

  private async logEvent(event: SagaEvent): Promise<void> {
    try {
      const logEntry = JSON.stringify({
        ...event,
      }) + "\n";
      const logPath = `${this.options.logDir}/saga-${event.transactionId}.log`;
      await Deno.mkdir(this.options.logDir, { recursive: true });
      await Deno.writeTextFile(logPath, logEntry, { append: true });
    } catch (error) {
      console.warn("Failed to write Saga log:", error);
    }
  }

  createExecutionPlan(
    workflow: WorkflowDefinition,
    globalInput: Record<string, unknown>,
  ): SagaExecutionPlan {
    const transactionId = generateId();

    const steps: SagaStepExecution[] = workflow.steps.map((step) => ({
      stepId: step.id,
      functionId: step.functionId,
      name: step.name,
      status: "pending",
      input: { ...globalInput, ...step.input },
    }));

    return {
      transactionId,
      workflow,
      steps,
      globalInput,
    };
  }

  async execute(
    workflow: WorkflowDefinition,
    globalInput: Record<string, unknown> = {},
  ): Promise<SagaTransactionState> {
    const plan = this.createExecutionPlan(workflow, globalInput);
    return this.executePlan(plan);
  }

  async executePlan(plan: SagaExecutionPlan): Promise<SagaTransactionState> {
    const state: SagaTransactionState = {
      id: plan.transactionId,
      workflowId: plan.workflow.id,
      status: "running",
      startTime: Date.now(),
      results: [],
      currentStepIndex: 0,
      compensationResults: [],
      workflow: plan.workflow,
    };

    this.transactions.set(state.id, state);

    await this.emitEvent({
      type: "transaction_started",
      transactionId: state.id,
      workflowId: state.workflowId,
      timestamp: Date.now(),
      data: {
        workflowName: plan.workflow.name,
        stepCount: plan.steps.length,
      },
    });

    try {
      for (let i = 0; i < plan.steps.length; i++) {
        state.currentStepIndex = i;
        const step = plan.steps[i];

        const stepContext: StepExecutionContext = {
          transactionId: state.id,
          stepIndex: i,
          step,
          previousResults: [...state.results],
        };

        await this.executeStep(state, step, stepContext);

        if (!step.result?.success) {
          state.status = "failed";
          state.error = step.result?.output.error ?? `Step ${step.name} failed`;

          await this.emitEvent({
            type: "transaction_failed",
            transactionId: state.id,
            workflowId: state.workflowId,
            timestamp: Date.now(),
            data: {
              failedStep: step.name,
              failedStepIndex: i,
              error: state.error,
            },
          });

          if (plan.workflow.onFailure === "rollback" || plan.workflow.onFailure === undefined) {
            state.status = "rolling_back";
            await this.rollbackTransaction(state, plan.steps, i, state.error!);
          }

          break;
        }

        state.results.push(step.result!);
      }

      if (state.status === "running") {
        state.currentStepIndex = plan.steps.length;
        state.status = "completed";
        await this.emitEvent({
          type: "transaction_completed",
          transactionId: state.id,
          workflowId: state.workflowId,
          timestamp: Date.now(),
          data: {
            totalSteps: state.results.length,
          },
        });
      }
    } catch (error) {
      if (state.status === "running" || state.status === "failed") {
        state.status = "rolling_back";
        const errorMsg = error instanceof Error ? error.message : String(error);
        state.error = errorMsg;
        await this.rollbackTransaction(state, plan.steps, state.currentStepIndex, errorMsg);
      }
      throw error;
    } finally {
      state.endTime = Date.now();
      setTimeout(() => {
        this.sharedMemory.cleanupTransaction(state.id);
      }, 5000);
    }

    return state;
  }

  private async executeStep(
    state: SagaTransactionState,
    step: SagaStepExecution,
    context: StepExecutionContext,
  ): Promise<void> {
    step.status = "running";
    step.startedAt = Date.now();

    await this.emitEvent({
      type: "step_started",
      transactionId: state.id,
      workflowId: state.workflowId,
      timestamp: Date.now(),
      data: {
        stepId: step.stepId,
        stepName: step.name,
        functionId: step.functionId,
        stepIndex: context.stepIndex,
      },
    });

    const workflowStep = state.workflow.steps[context.stepIndex];

    try {
      const { payload, sharedMemory } = this.mergeStepInput(step.input, context.previousResults);

      const functionInput: FunctionInput = {
        payload,
        context: {
          functionId: step.functionId,
          executionId: generateId(),
          transactionId: state.id,
          stepIndex: context.stepIndex,
          metadata: {
            stepName: step.name,
            workflowName: state.workflow.name,
          },
        },
        sharedMemory,
      };

      const startTime = performance.now();
      let attempt = 1;
      let output: FunctionOutput;

      try {
        if (workflowStep.retryConfig) {
          output = await retry(
            () =>
              this.registry.invokeFunction(
                step.functionId,
                functionInput,
                this.sandboxConfig,
              ),
            workflowStep.retryConfig.maxAttempts,
            workflowStep.retryConfig.backoffMs,
            workflowStep.retryConfig.backoffMultiplier,
          );
          attempt = workflowStep.retryConfig.maxAttempts;
        } else {
          output = await this.registry.invokeFunction(
            step.functionId,
            functionInput,
            this.sandboxConfig,
          );
        }
      } catch (error) {
        output = {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }

      const executionTimeMs = performance.now() - startTime;

      if (output.success && this.sharedMemoryEnabled) {
        output = this.createSharedMemoryForOutput(state.id, context.stepIndex, output);
      }

      step.result = {
        stepId: step.stepId,
        functionId: step.functionId,
        success: output.success,
        output,
        executionTimeMs,
        attempt,
      };

      step.completedAt = Date.now();

      if (output.success) {
        step.status = "completed";
        await this.emitEvent({
          type: "step_completed",
          transactionId: state.id,
          workflowId: state.workflowId,
          timestamp: Date.now(),
          data: {
            stepId: step.stepId,
            stepName: step.name,
            executionTimeMs,
            attempt,
            sharedMemoryRegionId: output.sharedMemory?.regionId,
          },
        });
      } else {
        step.status = "failed";
        await this.emitEvent({
          type: "step_failed",
          transactionId: state.id,
          workflowId: state.workflowId,
          timestamp: Date.now(),
          data: {
            stepId: step.stepId,
            stepName: step.name,
            error: output.error,
            executionTimeMs,
          },
        });
      }
    } catch (error) {
      const executionTimeMs = performance.now() - (step.startedAt ?? Date.now());
      step.result = {
        stepId: step.stepId,
        functionId: step.functionId,
        success: false,
        output: {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        },
        executionTimeMs,
        attempt: 1,
      };
      step.status = "failed";
      step.completedAt = Date.now();

      await this.emitEvent({
        type: "step_failed",
        transactionId: state.id,
        workflowId: state.workflowId,
        timestamp: Date.now(),
        data: {
          stepId: step.stepId,
          stepName: step.name,
          error: step.result.output.error,
          executionTimeMs,
        },
      });
    }
  }

  private mergeStepInput(
    stepInput: Record<string, unknown>,
    previousResults: ExecutionStepResult[],
  ): { payload: Record<string, unknown>; sharedMemory?: SharedMemoryHandle } {
    const merged: Record<string, unknown> = {};
    let sharedMemory: SharedMemoryHandle | undefined;

    for (let i = 0; i < previousResults.length; i++) {
      const result = previousResults[i];
      if (result.output.data) {
        merged[`step_${i}`] = result.output.data;
      }
    }

    if (previousResults.length > 0) {
      const lastResult = previousResults[previousResults.length - 1];
      if (lastResult.output.sharedMemory) {
        sharedMemory = lastResult.output.sharedMemory;
      }
    }

    return {
      payload: { ...merged, ...stepInput },
      sharedMemory,
    };
  }

  private createSharedMemoryForOutput(
    transactionId: string,
    stepIndex: number,
    output: FunctionOutput,
  ): FunctionOutput {
    if (!this.sharedMemoryEnabled && !output.sharedMemory) {
      return output;
    }

    const regionName = `step-${stepIndex}-${Date.now()}`;
    const region = this.sharedMemory.createRegion(
      regionName,
      this.sharedMemoryRegionSize,
      `step-${stepIndex}`,
      transactionId,
    );

    if (output.data) {
      const json = JSON.stringify(output.data);
      const bytes = new TextEncoder().encode(json);
      this.sharedMemory.writeBytes(region.id, bytes);
    }

    const sharedMemory: SharedMemoryHandle = {
      regionId: region.id,
      offset: 0,
      length: output.data ? new TextEncoder().encode(JSON.stringify(output.data)).length : 0,
      dataType: "json",
    };

    return {
      ...output,
      sharedMemory,
    };
  }

  private async rollbackTransaction(
    state: SagaTransactionState,
    steps: SagaStepExecution[],
    failedStepIndex: number,
    failureReason: string,
  ): Promise<void> {
    await this.emitEvent({
      type: "transaction_rolling_back",
      transactionId: state.id,
      workflowId: state.workflowId,
      timestamp: Date.now(),
      data: {
        failedStepIndex,
        failureReason,
        stepsToCompensate: failedStepIndex,
      },
    });

    let hasCompensationFailure = false;

    for (let i = failedStepIndex - 1; i >= 0; i--) {
      const step = steps[i];
      const result = state.results[i];

      if (!result?.output.compensationData) {
        console.log(
          `Skipping compensation for step ${step.name} - no compensation data`,
        );
        continue;
      }

      try {
        const compensationResult = await this.executeCompensation(
          state,
          step,
          i,
          result,
          failureReason,
          failedStepIndex,
        );

        state.compensationResults.push(compensationResult);

        if (!compensationResult.success) {
          hasCompensationFailure = true;
          console.error(
            `Compensation failed for step ${step.name}:`,
            compensationResult.output.error,
          );

          if (!this.options.continueOnCompensationFailure) {
            throw new CompensationError(
              `Compensation failed for step ${step.name}`,
              step.stepId,
              step.functionId,
            );
          }
        }
      } catch (error) {
          hasCompensationFailure = true;
          console.error(
            `Compensation error for step ${step.name}:`,
            error,
          );

          state.compensationResults.push({
            stepId: step.stepId,
            functionId: step.functionId,
            success: false,
            output: {
              success: false,
              error: error instanceof Error ? error.message : String(error),
            },
            executionTimeMs: 0,
          });

          if (!this.options.continueOnCompensationFailure) {
            throw error;
          }
      }
    }

    state.status = hasCompensationFailure ? "failed" : "rolled_back";
    state.endTime = Date.now();

    await this.emitEvent({
      type: state.status === "rolled_back" ? "transaction_rolled_back" : "transaction_failed",
      transactionId: state.id,
      workflowId: state.workflowId,
      timestamp: Date.now(),
      data: {
        compensationCount: state.compensationResults.length,
        hasCompensationFailure,
      },
    });
  }

  private async executeCompensation(
    state: SagaTransactionState,
    step: SagaStepExecution,
    stepIndex: number,
    originalResult: ExecutionStepResult,
    failureReason: string,
    failedStepIndex: number,
  ): Promise<CompensationResult> {
    step.status = "compensating";
    step.compensationStartedAt = Date.now();

    await this.emitEvent({
      type: "compensation_started",
      transactionId: state.id,
      workflowId: state.workflowId,
      timestamp: Date.now(),
      data: {
        stepId: step.stepId,
        stepName: step.name,
        stepIndex,
      },
    });

    const compensationContext: CompensationContext = {
      functionId: step.functionId,
      executionId: generateId(),
      transactionId: state.id,
      stepIndex,
      metadata: {
        stepName: step.name,
        workflowName: state.workflow.name,
        compensation: "true",
      },
      originalInput: step.input,
      originalOutput: originalResult.output,
      failureReason,
      failedStepIndex,
    };

    const startTime = performance.now();
    let output: FunctionOutput;

    try {
      output = await retry(
        () =>
          this.registry.compensateFunction(
            step.functionId,
            compensationContext,
            originalResult.output.compensationData ?? {},
            this.sandboxConfig,
          ),
        this.options.maxCompensationAttempts,
        this.options.compensationBackoffMs,
        2,
      );
    } catch (error) {
      output = {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    const executionTimeMs = performance.now() - startTime;

    step.compensationResult = {
      stepId: step.stepId,
      functionId: step.functionId,
      success: output.success,
      output,
      executionTimeMs,
    };

    step.compensationCompletedAt = Date.now();
    step.status = output.success ? "compensated" : "compensation_failed";

    await this.emitEvent({
      type: output.success ? "compensation_completed" : "compensation_failed",
      transactionId: state.id,
      workflowId: state.workflowId,
      timestamp: Date.now(),
      data: {
        stepId: step.stepId,
        stepName: step.name,
        executionTimeMs,
        error: output.error,
      },
    });

    return step.compensationResult;
  }

  async rollback(transactionId: string): Promise<SagaTransactionState> {
    const state = this.transactions.get(transactionId);
    if (!state) {
      throw new TransactionError(
        `Transaction not found: ${transactionId}`,
        transactionId,
      );
    }

    if (state.status === "completed" || state.status === "rolled_back") {
      throw new TransactionError(
        `Cannot rollback transaction in state: ${state.status}`,
        transactionId,
      );
    }

    const plan: SagaExecutionPlan = {
      transactionId: state.id,
      workflow: state.workflow,
      steps: state.workflow.steps.map((s) => ({
        stepId: s.id,
        functionId: s.functionId,
        name: s.name,
        status: "pending",
        input: s.input,
      })),
      globalInput: {},
    };

    state.status = "rolling_back";
    await this.rollbackTransaction(
      state,
      plan.steps,
      state.currentStepIndex,
      "Manual rollback requested",
    );

    return state;
  }

  getTransaction(transactionId: string): SagaTransactionState | undefined {
    return this.transactions.get(transactionId);
  }

  listTransactions(): SagaTransactionState[] {
    return Array.from(this.transactions.values());
  }

  async waitForTransaction(
    transactionId: string,
    timeoutMs: number = 60000,
  ): Promise<SagaTransactionState> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeoutMs) {
      const state = this.transactions.get(transactionId);
      if (state && (state.status === "completed" || state.status === "failed" || state.status === "rolled_back")) {
        return state;
      }
      await sleep(100);
    }

    throw new TransactionError(
      `Transaction timed out after ${timeoutMs}ms`,
      transactionId,
    );
  }

  clearTransactions(): void {
    this.transactions.clear();
  }

  async validateWorkflow(workflow: WorkflowDefinition): Promise<void> {
    for (const step of workflow.steps) {
      if (!this.registry.has(step.functionId)) {
        throw new FunctionNotFoundError(step.functionId);
      }
    }
  }
}
