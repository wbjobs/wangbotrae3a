import { assertEquals } from "@std/assert";
import { describe, it } from "https://deno.land/std@0.224.0/testing/bdd.ts";
import { FunctionOrchestrator } from "../../core/orchestrator/engine.ts";
import { WorkflowDefinition } from "../../core/common/types.ts";
import { MockWasmSandbox, createSuccessFunction, createFailureFunction } from "../utils/mock_sandbox.ts";

describe("End-to-End Workflow Execution", () => {
  function createMockOrchestrator(
    functions: Map<string, MockWasmSandbox>,
  ): FunctionOrchestrator {
    const orchestrator = new FunctionOrchestrator({
      functionStorageDir: "./test-data/functions",
      workflowStorageDir: "./test-data/workflows",
      sagaOptions: {
        enableLogging: false,
      },
    });

    const registry = orchestrator.getFunctionRegistry();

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

    return orchestrator;
  }

  it("should execute complete order processing workflow successfully", async () => {
    const inventoryCheck = createSuccessFunction();
    const paymentProcess = createSuccessFunction();
    const orderCreate = createSuccessFunction();
    const deliverySchedule = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["inventory-check", inventoryCheck],
      ["payment-process", paymentProcess],
      ["order-create", orderCreate],
      ["delivery-schedule", deliverySchedule],
    ]);

    const orchestrator = createMockOrchestrator(functions);

    const workflow: WorkflowDefinition = {
      id: "order-processing",
      name: "订单处理",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "inventory-check", name: "库存检查", input: {} },
        { id: "s2", functionId: "payment-process", name: "支付处理", input: {} },
        { id: "s3", functionId: "order-create", name: "创建订单", input: {} },
        { id: "s4", functionId: "delivery-schedule", name: "安排配送", input: {} },
      ],
      onFailure: "rollback",
    };

    await orchestrator.registerWorkflow(workflow);

    const result = await orchestrator.invokeWorkflow("order-processing", {
      orderId: "ORD-001",
      customerId: "CUST-001",
      items: [{ productId: "PROD-001", quantity: 2 }],
      totalAmount: 299.99,
    });

    assertEquals(result.status, "completed");
    assertEquals(result.results.length, 4);
    assertEquals(result.compensationResults.length, 0);

    for (const fn of functions.values()) {
      assertEquals(fn.getExecuteCallCount(), 1);
      assertEquals(fn.getCompensateCallCount(), 0);
    }
  });

  it("should rollback order processing when payment fails", async () => {
    const inventoryCheck = createSuccessFunction();
    const paymentProcess = createFailureFunction("信用卡余额不足");
    const orderCreate = createSuccessFunction();
    const deliverySchedule = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["inventory-check", inventoryCheck],
      ["payment-process", paymentProcess],
      ["order-create", orderCreate],
      ["delivery-schedule", deliverySchedule],
    ]);

    const orchestrator = createMockOrchestrator(functions);

    const workflow: WorkflowDefinition = {
      id: "order-processing-fail",
      name: "订单处理-失败",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "inventory-check", name: "库存检查", input: {} },
        { id: "s2", functionId: "payment-process", name: "支付处理", input: {} },
        { id: "s3", functionId: "order-create", name: "创建订单", input: {} },
        { id: "s4", functionId: "delivery-schedule", name: "安排配送", input: {} },
      ],
      onFailure: "rollback",
    };

    await orchestrator.registerWorkflow(workflow);

    const result = await orchestrator.invokeWorkflow("order-processing-fail", {
      orderId: "ORD-002",
      totalAmount: 9999.99,
    });

    assertEquals(result.status, "rolled_back");
    assertEquals(result.results.length, 1);
    assertEquals(result.compensationResults.length, 1);

    assertEquals(inventoryCheck.getExecuteCallCount(), 1);
    assertEquals(inventoryCheck.getCompensateCallCount(), 1);

    assertEquals(paymentProcess.getExecuteCallCount(), 1);
    assertEquals(paymentProcess.getCompensateCallCount(), 0);

    assertEquals(orderCreate.getExecuteCallCount(), 0);
    assertEquals(deliverySchedule.getExecuteCallCount(), 0);

    assertEquals(result.error, "信用卡余额不足");
  });

  it("should pass step outputs to subsequent steps", async () => {
    const step1 = createSuccessFunction();
    step1.setMockExecuteResult({
      success: true,
      data: { userId: "user-123", balance: 1000 },
      compensationData: { userId: "user-123" },
    });

    const step2 = createSuccessFunction();

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
    ]);

    const orchestrator = createMockOrchestrator(functions);

    const workflow: WorkflowDefinition = {
      id: "data-flow",
      name: "数据流测试",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "步骤1", input: {} },
        { id: "s2", functionId: "step2", name: "步骤2", input: {} },
      ],
    };

    await orchestrator.registerWorkflow(workflow);
    await orchestrator.invokeWorkflow("data-flow", {});

    const step2Input = step2.getLastExecuteInput();
    assertEquals(step2Input?.payload["step_0"], { userId: "user-123", balance: 1000 });
  });

  it("should handle manual rollback", async () => {
    const step1 = createSuccessFunction();
    const step2 = createSuccessFunction();
    const step3 = createFailureFunction("失败");

    const functions = new Map<string, MockWasmSandbox>([
      ["step1", step1],
      ["step2", step2],
      ["step3", step3],
    ]);

    const orchestrator = createMockOrchestrator(functions);

    const workflow: WorkflowDefinition = {
      id: "manual-rollback",
      name: "手动回滚测试",
      version: "1.0.0",
      steps: [
        { id: "s1", functionId: "step1", name: "步骤1", input: {} },
        { id: "s2", functionId: "step2", name: "步骤2", input: {} },
        { id: "s3", functionId: "step3", name: "步骤3", input: {} },
      ],
      onFailure: "stop",
    };

    await orchestrator.registerWorkflow(workflow);
    const result = await orchestrator.invokeWorkflow("manual-rollback", {});

    assertEquals(result.status, "failed");
    assertEquals(result.compensationResults.length, 0);

    const rollbackResult = await orchestrator.rollbackTransaction(result.id);

    assertEquals(rollbackResult.status, "rolled_back");
    assertEquals(rollbackResult.compensationResults.length, 2);

    assertEquals(step1.getCompensateCallCount(), 1);
    assertEquals(step2.getCompensateCallCount(), 1);
  });
});
