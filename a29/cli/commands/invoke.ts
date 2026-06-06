import { FunctionOrchestrator } from "../../core/orchestrator/engine.ts";
import { ValidationError } from "../../core/common/errors.ts";
import { formatDuration, generateId } from "../../core/common/utils.ts";
import { WorkflowDefinition } from "../../core/common/types.ts";
import type { ParsedArgs } from "./deploy.ts";

export async function invokeCommand(
  orchestrator: FunctionOrchestrator,
  args: ParsedArgs,
): Promise<void> {
  const targetId = args._[1]?.toString();
  const isWorkflow = args.workflow as boolean;
  const inputArg = args.input as string | undefined;
  const verbose = args.verbose as boolean;

  if (!targetId) {
    throw new ValidationError(
      "用法: wasm-saga invoke <function-or-workflow-id> [--input JSON] [--workflow]",
    );
  }

  let input: Record<string, unknown> = {};
  if (inputArg) {
    try {
      input = JSON.parse(inputArg);
    } catch {
      throw new ValidationError(`无效的 JSON 输入: ${inputArg}`);
    }
  }

  const startTime = performance.now();

  if (isWorkflow) {
    await invokeWorkflow(orchestrator, targetId, input, verbose);
  } else {
    await invokeFunction(orchestrator, targetId, input, verbose);
  }

  const duration = performance.now() - startTime;
  console.log(`\n⏱️  总耗时: ${formatDuration(duration)}`);
}

async function invokeFunction(
  orchestrator: FunctionOrchestrator,
  functionId: string,
  input: Record<string, unknown>,
  verbose: boolean,
): Promise<void> {
  console.log(`🚀 正在调用函数: ${functionId}`);
  if (verbose) {
    console.log(`   输入: ${JSON.stringify(input, null, 2)}`);
  }

  const result = await orchestrator.invokeFunction(functionId, input);

  console.log(`\n📤 执行结果:`);
  console.log(`   状态: ${result.success ? "✅ 成功" : "❌ 失败"}`);

  if (result.data) {
    console.log(`   数据:`);
    console.log(JSON.stringify(result.data, null, 4).split("\n").map(l => "     " + l).join("\n"));
  }

  if (result.error) {
    console.log(`   错误: ${result.error}`);
  }

  if (result.compensationData) {
    console.log(`   补偿数据:`);
    console.log(JSON.stringify(result.compensationData, null, 4).split("\n").map(l => "     " + l).join("\n"));
  }

  if (verbose) {
    console.log(`\n📋 完整结果:`);
    console.log(JSON.stringify(result, null, 2));
  }
}

async function invokeWorkflow(
  orchestrator: FunctionOrchestrator,
  workflowId: string,
  input: Record<string, unknown>,
  verbose: boolean,
): Promise<void> {
  console.log(`🔄 正在执行工作流: ${workflowId}`);
  if (verbose) {
    console.log(`   输入: ${JSON.stringify(input, null, 2)}`);
  }

  const sagaCoordinator = orchestrator.getSagaCoordinator();

  sagaCoordinator.addEventListener((event) => {
    const timestamp = new Date(event.timestamp).toISOString();
    const typeEmoji: Record<string, string> = {
      "transaction_started": "🚀",
      "transaction_completed": "✅",
      "transaction_failed": "❌",
      "transaction_rolling_back": "⏪",
      "transaction_rolled_back": "🔙",
      "step_started": "▶️",
      "step_completed": "✅",
      "step_failed": "❌",
      "compensation_started": "⏪",
      "compensation_completed": "✅",
      "compensation_failed": "❌",
    };

    const emoji = typeEmoji[event.type] || "ℹ️";
    let message = `${emoji} [${timestamp}] ${event.type}`;

    if (event.data) {
      if (event.data.stepName) {
        message += ` - ${event.data.stepName}`;
      }
      if (event.data.executionTimeMs) {
        message += ` (${formatDuration(event.data.executionTimeMs as number)})`;
      }
      if (event.data.error) {
        message += `\n     错误: ${event.data.error}`;
      }
    }

    console.log(`   ${message}`);
  });

  const workflow = orchestrator.getWorkflowRegistry().get(workflowId);
  const state = await sagaCoordinator.execute(workflow, input);

  console.log(`\n📊 工作流执行结果:`);
  console.log(`   事务 ID: ${state.id}`);
  console.log(`   状态: ${formatStatus(state.status)}`);
  console.log(`   执行步骤: ${state.results.length}/${workflow.steps.length}`);

  if (state.error) {
    console.log(`   错误: ${state.error}`);
  }

  if (state.compensationResults.length > 0) {
    console.log(`   补偿步骤: ${state.compensationResults.length}`);
  }

  console.log(`\n📋 步骤详情:`);
  for (let i = 0; i < state.results.length; i++) {
    const result = state.results[i];
    const step = workflow.steps[i];
    const status = result.success ? "✅" : "❌";
    console.log(`   ${status} Step ${i + 1}: ${step.name}`);
    console.log(`      函数: ${result.functionId}`);
    console.log(`      耗时: ${formatDuration(result.executionTimeMs)}`);
    console.log(`      尝试次数: ${result.attempt}`);

    if (result.output.data && verbose) {
      console.log(`      输出: ${JSON.stringify(result.output.data, null, 2).split("\n").map(l => "        " + l).join("\n")}`);
    }

    if (result.output.error) {
      console.log(`      错误: ${result.output.error}`);
    }
  }

  if (state.compensationResults.length > 0) {
    console.log(`\n🔙 补偿详情:`);
    for (let i = state.compensationResults.length - 1; i >= 0; i--) {
      const result = state.compensationResults[i];
      const status = result.success ? "✅" : "❌";
      console.log(`   ${status} ${result.functionId}`);
      console.log(`      耗时: ${formatDuration(result.executionTimeMs)}`);
      if (result.output.error) {
        console.log(`      错误: ${result.output.error}`);
      }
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
    }, null, 2));
  }
}

function formatStatus(status: string): string {
  const statusMap: Record<string, string> = {
    "pending": "⏳ 等待中",
    "running": "▶️  运行中",
    "completed": "✅ 已完成",
    "failed": "❌ 失败",
    "rolling_back": "⏪ 回滚中",
    "rolled_back": "🔙 已回滚",
  };
  return statusMap[status] || status;
}
