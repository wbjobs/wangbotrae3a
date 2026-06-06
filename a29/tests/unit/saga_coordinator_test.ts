import { assertEquals, assertNotEquals, assertStringIncludes } from "@std/assert";
import { describe, it } from "https://deno.land/std@0.224.0/testing/bdd.ts";
import { SagaCoordinator } from "../../core/saga/coordinator.ts";
import { WasmFunctionRegistry } from "../../core/wasm/registry.ts";
import { WorkflowDefinition } from "../../core/common/types.ts";
import { MockWasmSandbox, createSuccessFunction, createFailureFunction, createFuelExhaustedFunction, createCompensationFailureFunction } from "../utils/mock_sandbox.ts";

describe("SagaCoordinator", () => {
  function createMockRegistry(functions: Map<string, MockWasmSandbox>): WasmFunctionRegistry {
    const registry = new WasmFunctionRegistry("./test-data/functions");

    const originalCreateSandbox = registry.createSandbox.bind(registry);
    registry.createSandbox = async (functionId: string) => {
      const mockSandbox = functions.get(functionId);
      if (mockSandbox) {
        return mockSandbox;
      }
      return await originalCreateSandbox(functionId);
    };

    const originalInvokeFunction = registry.invokeFunction.bind(registry);
    registry.invokeFunction = async function (
      functionId: string,
      input: Parameters<typeof registry.invokeFunction>[1],
      sandboxConfig?: Parameters<typeof registry.invokeFunction>[2],
      retryConfig?: Parameters<typeof registry.invokeFunction>[3],
    ) {
      const mockSandbox = functions.get(functionId);
      if (mockSandbox) {
        return await mockSandbox.execute(input, retryConfig);
      }
      return await originalInvokeFunction(functionId, input, sandboxConfig, retryConfig);
    } as unknown as typeof registry.invokeFunction;

    const originalCompensateFunction = registry.compensateFunction.bind(registry);
    registry.compensateFunction = async function (
      functionId: string,
      context: Parameters<typeof registry.compensateFunction>[1],
      data: Parameters<typeof registry.compensateFunction>[2],
      sandboxConfig?: Parameters<typeof registry.compensateFunction>[3],
    ) {
      const mockSandbox = functions.get(functionId);
      if (mockSandbox) {
        return await mockSandbox.compensate(context, data);
      }
      return await originalCompensateFunction(functionId, context, data, sandboxConfig);
    } as unknown as typeof registry.compensateFunction;

    const originalHas = registry.has.bind(registry);
    registry.has = (functionId: string) => {
      return functions.has(functionId) || originalHas(functionId);
    };

    return registry;
  }

  it("should successfully execute a workflow with multiple steps", async () => {
    const step1 = createSuccessFunction();
    const step2 = createSuccessFunction();
    const step3 = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
      ["step3", step3],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow",
      name: "Test Workflow",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: { data: 1 } },
        { id: "s2", functionId: "step2", name: "Step 2", input: { data: 2 } },
        { id: "s3", functionId: "step3", name: "Step 3", input: { data: 3 } },
      ],
    };

    const result = await coordinator.execute(workflow, { global: "test" });

    assertEquals(result.status, "completed");
    assertEquals(result.results.length, 3);
    assertEquals(result.currentStepIndex, 3);
    assertEquals(result.compensationResults.length, 0);

    assertEquals(step1.getExecuteCallCount(), 1);
    assertEquals(step2.getExecuteCallCount(), 1);
    assertEquals(step3.getExecuteCallCount(), 1);

    assertEquals(step1.getCompensateCallCount(), 0);
    assertEquals(step2.getCompensateCallCount(), 0);
    assertEquals(step3.getCompensateCallCount(), 0);
  });

  it("should rollback when a step fails", async () => {
    const step1 = createSuccessFunction();
    const step2 = createFailureFunction("Step 2 failed");
    const step3 = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
      ["step3", step3],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-failure",
      name: "Test Workflow Failure",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: {} },
        { id: "s2", functionId: "step2", name: "Step 2", input: {} },
        { id: "s3", functionId: "step3", name: "Step 3", input: {} },
      ],
      onFailure: "rollback",
    };

    const result = await coordinator.execute(workflow, {});

    assertEquals(result.status, "rolled_back");
    assertEquals(result.results.length, 1);
    assertEquals(result.currentStepIndex, 1);
    assertEquals(result.compensationResults.length, 1);

    assertEquals(step1.getExecuteCallCount(), 1);
    assertEquals(step2.getExecuteCallCount(), 1);
    assertEquals(step3.getExecuteCallCount(), 0);

    assertEquals(step1.getCompensateCallCount(), 1);
    assertEquals(step2.getCompensateCallCount(), 0);
    assertEquals(step3.getCompensateCallCount(), 0);

    assertNotEquals(result.error, undefined);
  });

  it("should compensate in reverse order", async () => {
    const compensationOrder: string[] = [];

    const step1 = createSuccessFunction();
    const originalCompensate1 = step1.compensate.bind(step1);
    step1.compensate = async (ctx, data) => {
      compensationOrder.push("step1");
      return await originalCompensate1(ctx, data);
    };

    const step2 = createSuccessFunction();
    const originalCompensate2 = step2.compensate.bind(step2);
    step2.compensate = async (ctx, data) => {
      compensationOrder.push("step2");
      return await originalCompensate2(ctx, data);
    };

    const step3 = createFailureFunction("Step 3 failed");

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
      ["step3", step3],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-reverse",
      name: "Test Reverse Compensation",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: {} },
        { id: "s2", functionId: "step2", name: "Step 2", input: {} },
        { id: "s3", functionId: "step3", name: "Step 3", input: {} },
      ],
    };

    await coordinator.execute(workflow, {});

    assertEquals(compensationOrder, ["step2", "step1"]);
  });

  it("should handle workflows with stop on failure policy", async () => {
    const step1 = createSuccessFunction();
    const step2 = createFailureFunction("Step 2 failed");
    const step3 = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
      ["step3", step3],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-stop",
      name: "Test Stop on Failure",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: {} },
        { id: "s2", functionId: "step2", name: "Step 2", input: {} },
        { id: "s3", functionId: "step3", name: "Step 3", input: {} },
      ],
      onFailure: "stop",
    };

    const result = await coordinator.execute(workflow, {});

    assertEquals(result.status, "failed");
    assertEquals(result.results.length, 1);
    assertEquals(result.compensationResults.length, 0);

    assertEquals(step1.getCompensateCallCount(), 0);
  });

  it("should generate unique transaction IDs", async () => {
    const step1 = createSuccessFunction();
    const step2 = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-id",
      name: "Test ID Generation",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: {} },
      ],
    };

    const result1 = await coordinator.execute(workflow, {});
    const result2 = await coordinator.execute(workflow, {});

    assertNotEquals(result1.id, result2.id);
  });

  it("should pass execution context to functions", async () => {
    const step1 = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-context",
      name: "Test Context",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: { test: "value" } },
      ],
    };

    const result = await coordinator.execute(workflow, { global: "input" });

    const input = step1.getLastExecuteInput();
    assertEquals(input?.context.functionId, "step1");
    assertEquals(input?.context.transactionId, result.id);
    assertEquals(input?.context.stepIndex, 0);
    assertEquals(input?.payload.test, "value");
    assertEquals(input?.payload.global, "input");
  });

  it("should emit events during execution", async () => {
    const events: string[] = [];

    const step1 = createSuccessFunction();
    const step2 = createFailureFunction("Failed");

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    coordinator.addEventListener((event) => {
      events.push(event.type);
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-events",
      name: "Test Events",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: {} },
        { id: "s2", functionId: "step2", name: "Step 2", input: {} },
      ],
    };

    await coordinator.execute(workflow, {});

    assertEquals(events.includes("transaction_started"), true);
    assertEquals(events.includes("step_started"), true);
    assertEquals(events.includes("step_completed"), true);
    assertEquals(events.includes("step_failed"), true);
    assertEquals(events.includes("transaction_failed"), true);
    assertEquals(events.includes("transaction_rolling_back"), true);
    assertEquals(events.includes("compensation_started"), true);
    assertEquals(events.includes("compensation_completed"), true);
    assertEquals(events.includes("transaction_rolled_back"), true);
  });

  it("should rollback when fuel is exhausted (infinite loop detected)", async () => {
    const step1 = createSuccessFunction();
    const step2 = createFuelExhaustedFunction(10000);
    const step3 = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
      ["step3", step3],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-fuel",
      name: "Test Fuel Exhausted",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: {} },
        { id: "s2", functionId: "step2", name: "Step 2 (Infinite Loop)", input: {} },
        { id: "s3", functionId: "step3", name: "Step 3", input: {} },
      ],
      onFailure: "rollback",
    };

    const result = await coordinator.execute(workflow, { data: "test" });

    assertEquals(result.status, "rolled_back");
    assertEquals(result.results.length, 1);
    assertEquals(result.currentStepIndex, 1);
    assertEquals(result.compensationResults.length, 1);
    assertStringIncludes(result.error || "", "fuel");
    assertStringIncludes(result.error || "", "exhausted");

    assertEquals(step1.getExecuteCallCount(), 1);
    assertEquals(step1.getCompensateCallCount(), 1);
    assertEquals(step2.getExecuteCallCount(), 1);
    assertEquals(step2.getCompensateCallCount(), 0);
    assertEquals(step3.getExecuteCallCount(), 0);
  });

  it("should pass originalInput to compensation function", async () => {
    let receivedOriginalInput: Record<string, unknown> | undefined;

    const step1 = createSuccessFunction();
    step1.setMockExecuteResult({
      success: true,
      data: { result: "ok" },
      compensationData: { action: "release" },
    });

    const originalCompensate = step1.compensate.bind(step1);
    step1.compensate = async (ctx, data) => {
      receivedOriginalInput = ctx.originalInput;
      return await originalCompensate(ctx, data);
    };

    const step2 = createFailureFunction("Step 2 failed");

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-compensation-input",
      name: "Test Compensation Input",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: { orderId: "ORD-123", amount: 100 } },
        { id: "s2", functionId: "step2", name: "Step 2", input: {} },
      ],
      onFailure: "rollback",
    };

    const globalInput = { globalOrderId: "GLOBAL-001" };
    await coordinator.execute(workflow, globalInput);

    assertEquals(receivedOriginalInput?.orderId, "ORD-123");
    assertEquals(receivedOriginalInput?.amount, 100);
    assertEquals(receivedOriginalInput?.globalOrderId, "GLOBAL-001");
  });

  it("should pass originalInput in compensation payload", async () => {
    let receivedPayload: Record<string, unknown> | undefined;

    const step1 = createSuccessFunction();
    step1.setMockExecuteResult({
      success: true,
      data: { result: "ok" },
      compensationData: { productId: "SKU-001", quantity: 2 },
    });

    const originalCompensate = step1.compensate.bind(step1);
    step1.compensate = async (ctx, data) => {
      receivedPayload = { ...data };
      if (ctx.originalInput) {
        receivedPayload.originalInput = ctx.originalInput;
      }
      return await originalCompensate(ctx, data);
    };

    const step2 = createFailureFunction("Step 2 failed");

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
    ]);

    const registry = createMockRegistry(functions);
    const coordinator = new SagaCoordinator(registry, {
      enableLogging: false,
    });

    const workflow: WorkflowDefinition = {
      id: "test-workflow-payload",
      name: "Test Compensation Payload",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "Step 1", input: { orderId: "ORD-456", customerId: "CUST-789" } },
        { id: "s2", functionId: "step2", name: "Step 2", input: {} },
      ],
      onFailure: "rollback",
    };

    await coordinator.execute(workflow, {});

    assertEquals(receivedPayload?.productId, "SKU-001");
    assertEquals(receivedPayload?.quantity, 2);
    const originalInput = receivedPayload?.originalInput as Record<string, unknown>;
    assertEquals(originalInput?.orderId, "ORD-456");
    assertEquals(originalInput?.customerId, "CUST-789");
  });
});
