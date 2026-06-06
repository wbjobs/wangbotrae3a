import { FunctionOrchestrator } from "../../core/orchestrator/engine.ts";
import { ValidationError } from "../../core/common/errors.ts";
import { formatDuration } from "../../core/common/utils.ts";

export interface ParsedArgs {
  _: (string | number)[];
  [key: string]: unknown;
}

export async function deployCommand(
  orchestrator: FunctionOrchestrator,
  args: ParsedArgs,
): Promise<void> {
  const functionId = args._[1]?.toString();
  const wasmPath = args._[2]?.toString();
  const verbose = args.verbose as boolean;

  if (!functionId || !wasmPath) {
    throw new ValidationError(
      "用法: wasm-saga deploy <function-id> <wasm-path> [--metadata key=value]",
    );
  }

  const metadata: Record<string, string> = {};
  const metadataArg = args.metadata as string | undefined;
  if (metadataArg) {
    const pairs = metadataArg.split(",");
    for (const pair of pairs) {
      const [key, value] = pair.split("=");
      if (key && value) {
        metadata[key.trim()] = value.trim();
      }
    }
  }

  console.log(`📦 正在部署函数: ${functionId}`);
  console.log(`   Wasm 文件: ${wasmPath}`);
  if (Object.keys(metadata).length > 0) {
    console.log(`   元数据: ${JSON.stringify(metadata)}`);
  }

  const startTime = performance.now();

  const wasmModule = await orchestrator.deployFunction(functionId, wasmPath, metadata);

  const duration = performance.now() - startTime;

  console.log(`\n✅ 函数部署成功!`);
  console.log(`   函数 ID: ${wasmModule.id}`);
  console.log(`   版本: ${wasmModule.version}`);
  console.log(`   校验和: ${wasmModule.checksum.slice(0, 16)}...`);
  console.log(`   存储路径: ${wasmModule.path}`);
  console.log(`   部署耗时: ${formatDuration(duration)}`);

  if (verbose) {
    console.log(`\n📋 函数详情:`);
    console.log(JSON.stringify(wasmModule, null, 2));
  }
}
