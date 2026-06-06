import { FunctionOrchestrator } from "../../core/orchestrator/engine.ts";
import { ValidationError } from "../../core/common/errors.ts";
import { formatDuration } from "../../core/common/utils.ts";
import type { ParsedArgs } from "./deploy.ts";

export async function listCommand(
  orchestrator: FunctionOrchestrator,
  args: ParsedArgs,
): Promise<void> {
  const target = args._[1]?.toString() ?? "functions";
  const verbose = args.verbose as boolean;

  switch (target) {
    case "functions":
      listFunctions(orchestrator, verbose);
      break;
    case "workflows":
      listWorkflows(orchestrator, verbose);
      break;
    case "transactions":
      listTransactions(orchestrator, verbose);
      break;
    default:
      throw new ValidationError(
        "用法: wasm-saga list [functions|workflows|transactions]",
      );
  }
}

function listFunctions(orchestrator: FunctionOrchestrator, verbose: boolean): void {
  const functions = orchestrator.listFunctions();

  console.log(`📦 已部署的 Wasm 函数 (${functions.length}):`);
  console.log(`─`.repeat(80));

  if (functions.length === 0) {
    console.log(`   (暂无函数)`);
    return;
  }

  for (const fn of functions) {
    const createdAt = new Date(fn.createdAt).toLocaleString();
    console.log(`\n   🔹 ${fn.id}`);
    console.log(`      版本: ${fn.version}`);
    console.log(`      校验和: ${fn.checksum.slice(0, 16)}...`);
    console.log(`      创建时间: ${createdAt}`);
    if (Object.keys(fn.metadata).length > 0) {
      console.log(`      元数据: ${JSON.stringify(fn.metadata)}`);
    }
    if (verbose) {
      console.log(`      路径: ${fn.path}`);
    }
  }
}

function listWorkflows(orchestrator: FunctionOrchestrator, verbose: boolean): void {
  const workflows = orchestrator.listWorkflows();

  console.log(`🔄 已注册的工作流 (${workflows.length}):`);
  console.log(`─`.repeat(80));

  if (workflows.length === 0) {
    console.log(`   (暂无工作流)`);
    return;
  }

  for (const wf of workflows) {
    console.log(`\n   🔹 ${wf.id}`);
    console.log(`      名称: ${wf.name}`);
    console.log(`      版本: ${wf.version}`);
    console.log(`      步骤数: ${wf.steps.length}`);
    console.log(`      失败策略: ${wf.onFailure ?? "rollback"}`);

    if (verbose) {
      console.log(`      步骤:`);
      for (let i = 0; i < wf.steps.length; i++) {
        const step = wf.steps[i];
        console.log(`        ${i + 1}. ${step.name} → ${step.functionId}`);
        if (step.retryConfig) {
          console.log(`           重试: ${step.retryConfig.maxAttempts}次, 退避: ${step.retryConfig.backoffMs}ms`);
        }
      }
    }
  }
}

function listTransactions(orchestrator: FunctionOrchestrator, verbose: boolean): void {
  const transactions = orchestrator.listTransactions();

  console.log(`📊 事务记录 (${transactions.length}):`);
  console.log(`─`.repeat(80));

  if (transactions.length === 0) {
    console.log(`   (暂无事务记录)`);
    return;
  }

  const statusMap: Record<string, string> = {
    "pending": "⏳",
    "running": "▶️",
    "completed": "✅",
    "failed": "❌",
    "rolling_back": "⏪",
    "rolled_back": "🔙",
  };

  for (const tx of transactions) {
    const status = statusMap[tx.status] || "❓";
    const startTime = new Date(tx.startTime).toLocaleString();
    const duration = tx.endTime ? formatDuration(tx.endTime - tx.startTime) : "运行中";

    console.log(`\n   ${status} ${tx.id}`);
    console.log(`      工作流: ${tx.workflowId}`);
    console.log(`      状态: ${tx.status}`);
    console.log(`      开始时间: ${startTime}`);
    console.log(`      耗时: ${duration}`);
    console.log(`      步骤: ${tx.results.length}/${tx.workflow.steps.length}`);

    if (tx.error) {
      console.log(`      错误: ${tx.error}`);
    }

    if (tx.compensationResults.length > 0) {
      console.log(`      补偿: ${tx.compensationResults.length} 步`);
    }

    if (verbose) {
      console.log(`      步骤详情:`);
      for (let i = 0; i < tx.results.length; i++) {
        const result = tx.results[i];
        const stepStatus = result.success ? "✅" : "❌";
        console.log(`        ${stepStatus} Step ${i + 1}: ${tx.workflow.steps[i]?.name ?? "?"}`);
        console.log(`           耗时: ${formatDuration(result.executionTimeMs)}, 尝试: ${result.attempt}次`);
      }
    }
  }
}
