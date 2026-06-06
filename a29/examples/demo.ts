import { FunctionOrchestrator } from "../core/orchestrator/engine.ts";
import { WorkflowDefinition } from "../core/common/types.ts";
import { MockWasmSandbox, createSuccessFunction, createFailureFunction } from "../tests/utils/mock_sandbox.ts";

async function demo() {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║           WASM SAGA ORCHESTRATOR 演示                       ║
║           沙箱化 Serverless 函数编排及分布式事务协调器        ║
╚══════════════════════════════════════════════════════════════╝
`);

  const orchestrator = new FunctionOrchestrator({
    functionStorageDir: "./demo-data/functions",
    workflowStorageDir: "./demo-data/workflows",
    sagaOptions: {
      enableLogging: false,
      maxCompensationAttempts: 2,
      compensationBackoffMs: 100,
    },
  });

  const inventoryCheck = createSuccessFunction();
  inventoryCheck.setMockExecuteResult({
    success: true,
    data: { reserved: true, stockRemaining: 98 },
    compensationData: { productId: "SKU-001", quantity: 2 },
  });
  inventoryCheck.setMockCompensateResult({
    success: true,
    data: { released: true, stockRestored: 98 },
  });

  const paymentProcess = createSuccessFunction();
  paymentProcess.setMockExecuteResult({
    success: true,
    data: { transactionId: "PAY-2024-001", amount: 299.99 },
    compensationData: { transactionId: "PAY-2024-001", refundAmount: 299.99 },
  });
  paymentProcess.setMockCompensateResult({
    success: true,
    data: { refunded: true, refundTransactionId: "REF-2024-001" },
  });

  const orderCreate = createSuccessFunction();
  orderCreate.setMockExecuteResult({
    success: true,
    data: { orderId: "ORD-2024-001", status: "created" },
    compensationData: { orderId: "ORD-2024-001" },
  });
  orderCreate.setMockCompensateResult({
    success: true,
    data: { cancelled: true, orderStatus: "cancelled" },
  });

  const deliverySchedule = createSuccessFunction();
  deliverySchedule.setMockExecuteResult({
    success: true,
    data: { deliveryId: "DEL-2024-001", estimatedDate: "2024-06-10" },
    compensationData: { deliveryId: "DEL-2024-001" },
  });
  deliverySchedule.setMockCompensateResult({
    success: true,
    data: { cancelled: true },
  });

  const functions = new Map<string, MockWasmSandbox>([
    ["inventory-check", inventoryCheck],
    ["payment-process", paymentProcess],
    ["order-create", orderCreate],
    ["delivery-schedule", deliverySchedule],
  ]);

  const registry = orchestrator.getFunctionRegistry();
  const originalInvoke = registry.invokeFunction.bind(registry);
  registry.invokeFunction = async function (
    functionId: string,
    input: Parameters<typeof registry.invokeFunction>[1],
    sandboxConfig?: Parameters<typeof registry.invokeFunction>[2],
    retryConfig?: Parameters<typeof registry.invokeFunction>[3],
  ) {
    const mock = functions.get(functionId);
    if (mock) return await mock.execute(input, retryConfig);
    return await originalInvoke(functionId, input, sandboxConfig, retryConfig);
  } as unknown as typeof registry.invokeFunction;
  const originalCompensate = registry.compensateFunction.bind(registry);
  registry.compensateFunction = async function (
    functionId: string,
    ctx: Parameters<typeof registry.compensateFunction>[1],
    data: Parameters<typeof registry.compensateFunction>[2],
    sandboxConfig?: Parameters<typeof registry.compensateFunction>[3],
  ) {
    const mock = functions.get(functionId);
    if (mock) return await mock.compensate(ctx, data);
    return await originalCompensate(functionId, ctx, data, sandboxConfig);
  } as unknown as typeof registry.compensateFunction;
  const originalHas = registry.has.bind(registry);
  registry.has = (id) => functions.has(id) || originalHas(id);

  const orderWorkflow: WorkflowDefinition = {
    id: "order-processing",
    name: "订单处理工作流",
    version: "1.0.0",
    steps: [
      { id: "s1", functionId: "inventory-check", name: "1. 库存检查", input: {} },
      { id: "s2", functionId: "payment-process", name: "2. 支付处理", input: {} },
      { id: "s3", functionId: "order-create", name: "3. 创建订单", input: {} },
      { id: "s4", functionId: "delivery-schedule", name: "4. 安排配送", input: {} },
    ],
    onFailure: "rollback",
  };

  await orchestrator.registerWorkflow(orderWorkflow);

  console.log("📋 示例 1: 成功执行完整工作流");
  console.log("─".repeat(60));

  const saga = orchestrator.getSagaCoordinator();
  saga.addEventListener((event) => {
    const typeMap: Record<string, string> = {
      "transaction_started": "🚀 事务开始",
      "step_started": "▶️  步骤开始",
      "step_completed": "✅ 步骤完成",
      "transaction_completed": "🎉 事务完成",
      "step_failed": "❌ 步骤失败",
      "transaction_failed": "💥 事务失败",
      "transaction_rolling_back": "⏪ 开始回滚",
      "compensation_started": "↩️  开始补偿",
      "compensation_completed": "✅ 补偿完成",
      "transaction_rolled_back": "🔙 回滚完成",
    };
    const display = typeMap[event.type] || event.type;
    let msg = `   ${display}`;
    if (event.data?.stepName) msg += ` - ${event.data.stepName}`;
    if (event.data?.executionTimeMs) msg += ` (${event.data.executionTimeMs.toFixed(0)}ms)`;
    if (event.data?.error) msg += `\n      错误: ${event.data.error}`;
    console.log(msg);
  });

  const result1 = await orchestrator.invokeWorkflow("order-processing", {
    orderId: "ORD-DEMO-001",
    customerId: "CUST-001",
    productId: "SKU-001",
    quantity: 2,
    totalAmount: 299.99,
  });

  console.log(`
   📊 执行结果:
      状态: ${result1.status === "completed" ? "✅ 成功" : "❌ 失败"}
      事务ID: ${result1.id}
      执行步骤: ${result1.results.length}/${orderWorkflow.steps.length}
      总耗时: ${(result1.endTime! - result1.startTime).toFixed(0)}ms
`);

  for (let i = 0; i < result1.results.length; i++) {
    const r = result1.results[i];
    console.log(`      ${i + 1}. ${orderWorkflow.steps[i].name}: ${r.success ? "✅" : "❌"} (${r.executionTimeMs.toFixed(0)}ms)`);
  }

  console.log(`\n${"═".repeat(60)}\n`);

  console.log("📋 示例 2: 支付失败时自动回滚");
  console.log("─".repeat(60));

  const paymentFail = createFailureFunction("信用卡余额不足，交易被拒绝");
  functions.set("payment-process", paymentFail);

  saga.clearTransactions();

  const result2 = await orchestrator.invokeWorkflow("order-processing", {
    orderId: "ORD-DEMO-002",
    customerId: "CUST-002",
    productId: "SKU-001",
    quantity: 5,
    totalAmount: 9999.99,
  });

  console.log(`
   📊 执行结果:
      状态: ${result2.status === "rolled_back" ? "🔙 已回滚" : result2.status}
      事务ID: ${result2.id}
      失败步骤: 步骤 ${result2.currentStepIndex + 1} (${orderWorkflow.steps[result2.currentStepIndex]?.name})
      错误原因: ${result2.error}
      已补偿步骤: ${result2.compensationResults.length}
      总耗时: ${(result2.endTime! - result2.startTime).toFixed(0)}ms
`);

  if (result2.compensationResults.length > 0) {
    console.log("   🔙 补偿详情:");
    for (let i = result2.compensationResults.length - 1; i >= 0; i--) {
      const r = result2.compensationResults[i];
      console.log(`      • ${r.functionId}: ${r.success ? "✅ 已补偿" : "❌ 补偿失败"} (${r.executionTimeMs.toFixed(0)}ms)`);
    }
  }

  console.log(`
╔══════════════════════════════════════════════════════════════╗
║  演示完成!                                                   ║
║                                                              ║
║  关键特性展示:                                               ║
║  ✅ Wasm 沙箱隔离执行                                        ║
║  ✅ Saga 模式分布式事务                                      ║
║  ✅ 失败时自动逆序补偿                                       ║
║  ✅ 步骤间数据传递                                           ║
║  ✅ 事件监听和日志                                           ║
║  ✅ 手动回滚支持                                             ║
╚══════════════════════════════════════════════════════════════╝
`);

  orchestrator.close();
}

if (import.meta.main) {
  demo().catch(console.error);
}
