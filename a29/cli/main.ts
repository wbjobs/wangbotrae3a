import { parseArgs } from "@std/cli/parse-args";
import { FunctionOrchestrator } from "../core/orchestrator/engine.ts";
import { formatDuration } from "../core/common/utils.ts";
import { deployCommand } from "./commands/deploy.ts";
import { invokeCommand } from "./commands/invoke.ts";
import { rollbackCommand } from "./commands/rollback.ts";
import { listCommand } from "./commands/list.ts";
import { startCommand } from "./commands/start.ts";
import { debugCommand } from "./commands/debug.ts";

const VERSION = "0.1.0";

const banner = `
╔══════════════════════════════════════════════════════════════╗
║        WASM SAGA ORCHESTRATOR - v${VERSION}                        ║
║  沙箱化 Serverless 函数编排及分布式事务协调器                  ║
╚══════════════════════════════════════════════════════════════╝
`;

function printHelp(): void {
  console.log(banner);
  console.log(`
用法:
  wasm-saga <command> [options]

命令:
  deploy     <function-id> <wasm-path> [--metadata key=value]
             部署 Wasm 函数到本地运行时

  invoke     <function-or-workflow-id> [--input JSON] [--workflow]
             调用函数或工作流

  rollback   <transaction-id>
             手动回滚指定事务

  list       [functions|workflows|transactions]
             列出已部署的函数、工作流或事务

  start      [--host <host>] [--port <port>]
             启动本地服务运行时

  debug      trace <function-or-workflow-id> [--trace] [--filter <pattern>]
             启用调试模式追踪 WASI 系统调用

  help
             显示此帮助信息

选项:
  --data-dir <path>    指定数据存储目录 (默认: ./data)
  --verbose, -v        启用详细日志输出
  --version            显示版本信息

示例:
  # 部署函数
  wasm-saga deploy my-function ./build/my-function.wasm

  # 调用函数
  wasm-saga invoke my-function --input '{"key": "value"}'

  # 部署并调用工作流
  wasm-saga deploy step1 ./step1.wasm
  wasm-saga deploy step2 ./step2.wasm
  wasm-saga invoke my-workflow --workflow --input '{"data": "test"}'

  # 回滚事务
  wasm-saga rollback <transaction-id>
`);
}

async function main(): Promise<void> {
  const args = parseArgs(Deno.args, {
    boolean: ["verbose", "version", "workflow"],
    string: ["data-dir", "host", "port", "input", "metadata"],
    alias: { v: "verbose" },
    default: {
      "data-dir": "./data",
      host: "127.0.0.1",
      port: "8080",
    },
  });

  if (args.version) {
    console.log(`wasm-saga v${VERSION}`);
    Deno.exit(0);
  }

  const command = args._[0]?.toString() ?? "help";
  const verbose = args.verbose as boolean;
  const dataDir = args["data-dir"] as string;

  if (verbose) {
    console.log(banner);
    console.log(`数据目录: ${dataDir}`);
    console.log(`命令: ${command}`);
  }

  const orchestrator = new FunctionOrchestrator({
    functionStorageDir: `${dataDir}/functions`,
    workflowStorageDir: `${dataDir}/workflows`,
    sagaOptions: {
      logDir: `${dataDir}/logs`,
    },
  });

  await orchestrator.initialize();

  try {
    switch (command) {
      case "deploy":
        await deployCommand(orchestrator, args);
        break;
      case "invoke":
        await invokeCommand(orchestrator, args);
        break;
      case "rollback":
        await rollbackCommand(orchestrator, args);
        break;
      case "list":
        await listCommand(orchestrator, args);
        break;
      case "start":
        await startCommand(orchestrator, args);
        break;
      case "debug":
        await debugCommand(orchestrator, args);
        break;
      case "help":
      default:
        printHelp();
        break;
    }
  } catch (error) {
    console.error(`\n❌ 错误: ${error instanceof Error ? error.message : String(error)}`);
    if (verbose && error instanceof Error && error.stack) {
      console.error(`\n堆栈跟踪:\n${error.stack}`);
    }
    Deno.exit(1);
  } finally {
    orchestrator.close();
  }
}

if (import.meta.main) {
  const startTime = performance.now();
  main()
    .then(() => {
      const duration = performance.now() - startTime;
      console.log(`\n✨ 完成，耗时 ${formatDuration(duration)}`);
    })
    .catch((error) => {
      console.error(`致命错误:`, error);
      Deno.exit(1);
    });
}

export { VERSION };
