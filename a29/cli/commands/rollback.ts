import { FunctionOrchestrator } from "../../core/orchestrator/engine.ts";
import { ValidationError } from "../../core/common/errors.ts";
import { formatDuration } from "../../core/common/utils.ts";
import type { ParsedArgs } from "./deploy.ts";

export async function rollbackCommand(
  orchestrator: FunctionOrchestrator,
  args: ParsedArgs,
): Promise<void> {
  const transactionId = args._[1]?.toString();
  const verbose = args.verbose as boolean;

  if (!transactionId) {
    throw new ValidationError(
      "用法: wasm-saga rollback <transaction-id>",
    );
  }

  console.log(`⏪ 正在回滚事务: ${transactionId}`);

  const startTime = performance.now();

  const state = await orchestrator.rollbackTransaction(transactionId);

  const duration = performance.now() - startTime;

  console.log(`\n🔙 事务回滚完成!`);
  console.log(`   事务 ID: ${state.id}`);
  console.log(`   状态: ${state.status === "rolled_back" ? "✅ 已回滚" : "❌ 回滚失败"}`);
  console.log(`   回滚步骤: ${state.compensationResults.length}`);
  console.log(`   总耗时: ${formatDuration(duration)}`);

  if (state.error) {
    console.log(`   错误: ${state.error}`);
  }

  console.log(`\n📋 回滚详情:`);
  for (let i = state.compensationResults.length - 1; i >= 0; i--) {
    const result = state.compensationResults[i];
    const status = result.success ? "✅" : "❌";
    console.log(`   ${status} ${result.functionId}`);
    console.log(`      耗时: ${formatDuration(result.executionTimeMs)}`);
    if (result.output.error) {
      console.log(`      错误: ${result.output.error}`);
    }
  }

  if (verbose) {
    console.log(`\n📋 完整事务状态:`);
    console.log(JSON.stringify({
      id: state.id,
      status: state.status,
      startTime: new Date(state.startTime).toISOString(),
      endTime: state.endTime ? new Date(state.endTime).toISOString() : null,
      results: state.results,
      compensationResults: state.compensationResults,
      error: state.error,
    }, null, 2));
  }
}
