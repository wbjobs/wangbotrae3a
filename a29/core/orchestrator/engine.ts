import {
  WorkflowDefinition,
  SandboxConfig,
} from "../common/types.ts";
import { WorkflowNotFoundError } from "../common/errors.ts";
import { WasmFunctionRegistry } from "../wasm/registry.ts";
import { SagaCoordinator } from "../saga/coordinator.ts";
import { SagaOptions, SagaTransactionState } from "../saga/types.ts";
import { WorkflowRegistry } from "./workflow_registry.ts";
import { WasiSyscallTracer } from "../wasm/tracing.ts";
import { generateId } from "../common/utils.ts";

export interface OrchestratorConfig {
  functionStorageDir?: string;
  workflowStorageDir?: string;
  sagaOptions?: SagaOptions;
  sandboxConfig?: SandboxConfig;
}

export class FunctionOrchestrator {
  private functionRegistry: WasmFunctionRegistry;
  private workflowRegistry: WorkflowRegistry;
  private sagaCoordinator: SagaCoordinator;
  private config: Required<OrchestratorConfig>;

  constructor(config: OrchestratorConfig = {}) {
    this.config = {
      functionStorageDir: "./data/functions",
      workflowStorageDir: "./data/workflows",
      sagaOptions: {},
      sandboxConfig: {},
      ...config,
    };

    this.functionRegistry = new WasmFunctionRegistry(
      this.config.functionStorageDir,
      this.config.sandboxConfig,
    );

    this.workflowRegistry = new WorkflowRegistry(this.config.workflowStorageDir);

    this.sagaCoordinator = new SagaCoordinator(
      this.functionRegistry,
      this.config.sagaOptions,
      this.config.sandboxConfig,
    );
  }

  async initialize(): Promise<void> {
    await this.functionRegistry.loadFromStorage();
    await this.workflowRegistry.loadFromStorage();
  }

  getFunctionRegistry(): WasmFunctionRegistry {
    return this.functionRegistry;
  }

  getWorkflowRegistry(): WorkflowRegistry {
    return this.workflowRegistry;
  }

  getSagaCoordinator(): SagaCoordinator {
    return this.sagaCoordinator;
  }

  setTracer(tracer: WasiSyscallTracer): void {
    this.functionRegistry.setTracer(tracer);
    this.sagaCoordinator.setTracer(tracer);
  }

  async deployFunction(
    functionId: string,
    wasmPath: string,
    metadata?: Record<string, string>,
  ) {
    return await this.functionRegistry.deploy({
      functionId,
      wasmPath,
      metadata,
    });
  }

  async undeployFunction(functionId: string): Promise<void> {
    await this.functionRegistry.undeploy(functionId);
  }

  listFunctions() {
    return this.functionRegistry.list();
  }

  async registerWorkflow(workflow: WorkflowDefinition): Promise<WorkflowDefinition> {
    await this.sagaCoordinator.validateWorkflow(workflow);
    return await this.workflowRegistry.register(workflow);
  }

  async unregisterWorkflow(workflowId: string): Promise<void> {
    await this.workflowRegistry.unregister(workflowId);
  }

  listWorkflows(): WorkflowDefinition[] {
    return this.workflowRegistry.list();
  }

  async invokeWorkflow(
    workflowId: string,
    input: Record<string, unknown> = {},
  ): Promise<SagaTransactionState> {
    const workflow = this.workflowRegistry.get(workflowId);
    if (!workflow) {
      throw new WorkflowNotFoundError(workflowId);
    }

    return await this.sagaCoordinator.execute(workflow, input);
  }

  async invokeFunction(
    functionId: string,
    payload: Record<string, unknown> = {},
    metadata?: Record<string, string>,
  ) {
    return await this.functionRegistry.invokeFunction(
      functionId,
      {
        payload,
        context: {
          functionId,
          executionId: generateId(),
          transactionId: generateId(),
          stepIndex: 0,
          metadata: metadata ?? {},
        },
      },
    );
  }

  async rollbackTransaction(transactionId: string): Promise<SagaTransactionState> {
    return await this.sagaCoordinator.rollback(transactionId);
  }

  getTransaction(transactionId: string): SagaTransactionState | undefined {
    return this.sagaCoordinator.getTransaction(transactionId);
  }

  listTransactions(): SagaTransactionState[] {
    return this.sagaCoordinator.listTransactions();
  }

  async waitForTransaction(
    transactionId: string,
    timeoutMs?: number,
  ): Promise<SagaTransactionState> {
    return await this.sagaCoordinator.waitForTransaction(transactionId, timeoutMs);
  }

  addSagaEventListener(listener: Parameters<SagaCoordinator["addEventListener"]>[0]): void {
    this.sagaCoordinator.addEventListener(listener);
  }

  removeSagaEventListener(listener: Parameters<SagaCoordinator["removeEventListener"]>[0]): void {
    this.sagaCoordinator.removeEventListener(listener);
  }

  close(): void {
    this.functionRegistry.clear();
    this.workflowRegistry.clear();
    this.sagaCoordinator.clearTransactions();
  }
}
