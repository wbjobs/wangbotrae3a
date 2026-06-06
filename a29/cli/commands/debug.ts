import { parseArgs } from "@std/cli/parse-args";
import { FunctionOrchestrator } from "../../core/orchestrator/engine.ts";
import { WasiSyscallTracer, globalTracer, formatTraceSummary } from "../../core/wasm/tracing.ts";

interface DebugCommandOptions {
  trace?: boolean;
  "trace-file"?: string;
  filter?: string;
  verbose?: boolean;
}

export async function debugCommand(
  orchestrator: FunctionOrchestrator,
  args: ReturnType<typeof parseArgs>,
): Promise<void> {
  const options = args as DebugCommandOptions;
  const subCommand = args._[1]?.toString();

  if (!subCommand || subCommand === "help") {
    printDebugHelp();
    return;
  }

  switch (subCommand) {
    case "trace":
      await traceCommand(orchestrator, options);
      break;
    default:
      console.log(`未知的 debug 子命令: ${subCommand}`);
      printDebugHelp();
      break;
  }
}

function printDebugHelp(): void {
  console.log(`
调试命令:

  trace <function-or-workflow-id> [--filter <pattern>] [--trace-file <path>] [--input JSON] [--workflow]
        启用 WASI 系统调用追踪并执行函数或工作流

选项:
  --filter <pattern>    只显示匹配的系统调用 (如: fd_write, stream, filesystem)
  --trace-file <path>   将追踪输出保存到文件
  --input JSON          函数输入参数
  --workflow            调用工作流而非单个函数
  --verbose, -v         显示详细追踪信息

示例:
  # 追踪单个函数的所有 WASI 调用
  wasm-saga debug trace my-function --input '{"key": "value"}'

  # 只追踪文件系统相关调用
  wasm-saga debug trace my-function --filter filesystem --input '{"key": "value"}'

  # 将追踪结果保存到文件
  wasm-saga debug trace my-function --trace-file ./trace.log --input '{"key": "value"}'

  # 追踪工作流执行
  wasm-saga debug trace my-workflow --workflow --input '{"data": "test"}'
`);
}

async function traceCommand(
  orchestrator: FunctionOrchestrator,
  options: DebugCommandOptions,
): Promise<void> {
  const targetId = Deno.args[2];
  if (!targetId) {
    console.error("❌ 请指定函数或工作流 ID");
    console.log("用法: wasm-saga debug trace <function-or-workflow-id> [options]");
    return;
  }

  let input: Record<string, unknown> = {};
  const args = Deno.args;
  const inputIndex = args.findIndex(a => a === "--input");
  if (inputIndex !== -1 && inputIndex + 1 < args.length) {
    try {
      input = JSON.parse(args[inputIndex + 1]);
    } catch {
      console.error("❌ 无效的 JSON 输入");
      return;
    }
  }

  const isWorkflow = args.includes("--workflow");
  const filter = options.filter;
  const traceFile = options["trace-file"];
  const verbose = options.verbose;

  const tracer = new WasiSyscallTracer({
    enabled: true,
    outputToConsole: true,
    outputToFile: traceFile ? true : false,
    outputFilePath: traceFile,
    filterPattern: filter,
    includeTimestamps: true,
    colorOutput: true,
  });

  globalTracer.enable();
  globalTracer.setOptions(tracer.getOptions());

  if (traceFile) {
    console.log(`📝 追踪日志将保存到: ${traceFile}`);
  }

  if (filter) {
    console.log(`🔍 过滤模式: ${filter}`);
  }

  console.log(`\n🚀 开始追踪 ${isWorkflow ? "工作流" : "函数"}: ${targetId}`);
  console.log("=".repeat(70));

  orchestrator.setTracer(tracer);

  try {
    let result;
    if (isWorkflow) {
      result = await orchestrator.invokeWorkflow(targetId, input);
    } else {
      result = await orchestrator.invokeFunction(targetId, input);
    }

    console.log("=".repeat(70));
    console.log("\n✅ 执行完成");

    const summary = formatTraceSummary(tracer.getTraceSummary(), verbose);
    console.log(summary);

    if (verbose) {
      console.log("\n📊 详细追踪记录:");
      const traces = tracer.getTraces();
      traces.forEach((trace, i) => {
        console.log(`\n  #${i + 1} [${trace.timestamp.toISOString()}]`);
        console.log(`     函数: ${trace.module}::${trace.functionName}`);
        console.log(`     耗时: ${trace.durationNs}ns`);
        if (trace.error) {
          console.log(`     错误: ${trace.error}`);
        }
      });
    }

    console.log("\n📤 执行结果:");
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.log("=".repeat(70));
    console.log(`\n❌ 执行失败: ${error instanceof Error ? error.message : String(error)}`);

    const summary = formatTraceSummary(tracer.getTraceSummary(), verbose);
    console.log(summary);
  } finally {
    tracer.disable();
    globalTracer.disable();
  }
}
