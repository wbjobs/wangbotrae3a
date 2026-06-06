import { FunctionOrchestrator } from "../../core/orchestrator/engine.ts";
import { formatDuration } from "../../core/common/utils.ts";
import type { ParsedArgs } from "./deploy.ts";

export async function startCommand(
  orchestrator: FunctionOrchestrator,
  args: ParsedArgs,
): Promise<void> {
  const host = args.host as string;
  const port = parseInt(args.port as string, 10);
  const verbose = args.verbose as boolean;

  const banner = `
╔══════════════════════════════════════════════════════════════╗
║           WASM SAGA ORCHESTRATOR SERVER                      ║
║           沙箱化 Serverless 函数编排服务                      ║
╠══════════════════════════════════════════════════════════════╣
║  服务地址: http://${host}:${port}${" ".repeat(49 - host.length - port.toString().length)}║
║  函数目录: ${orchestrator.getFunctionRegistry().getStorageDir()}${" ".repeat(51 - orchestrator.getFunctionRegistry().getStorageDir().length)}║
║  工作流目录: ${orchestrator.getWorkflowRegistry()["storageDir"] as string}${" ".repeat(49 - (orchestrator.getWorkflowRegistry() as unknown as { storageDir: string }).storageDir.length)}║
╚══════════════════════════════════════════════════════════════╝
`;

  console.log(banner);

  console.log(`📋 已加载函数: ${orchestrator.listFunctions().length} 个`);
  console.log(`📋 已加载工作流: ${orchestrator.listWorkflows().length} 个`);

  console.log(`\n🚀 服务已启动，按 Ctrl+C 停止...`);

  const sagaCoordinator = orchestrator.getSagaCoordinator();
  sagaCoordinator.addEventListener((event) => {
    const timestamp = new Date(event.timestamp).toISOString();
    console.log(`[${timestamp}] ${event.type} - tx: ${event.transactionId}`);
    if (event.data?.error) {
      console.log(`  错误: ${event.data.error}`);
    }
  });

  const controller = new AbortController();
  const signal = controller.signal;

  Deno.addSignalListener("SIGINT", () => {
    console.log(`\n\n⏹️  正在停止服务...`);
    controller.abort();
  });

  try {
    await serveHttp(orchestrator, host, port, signal, verbose);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      console.log(`✅ 服务已停止`);
    } else {
      throw error;
    }
  }
}

async function serveHttp(
  orchestrator: FunctionOrchestrator,
  host: string,
  port: number,
  signal: AbortSignal,
  verbose: boolean,
): Promise<void> {
  const server = Deno.listen({ hostname: host, port });

  for await (const conn of server) {
    if (signal.aborted) break;
    handleConnection(conn, orchestrator, verbose).catch((error) => {
      console.error("连接错误:", error);
    });
  }

  server.close();
}

async function handleConnection(
  conn: Deno.Conn,
  orchestrator: FunctionOrchestrator,
  verbose: boolean,
): Promise<void> {
  const httpConn = Deno.serveHttp(conn);

  for await (const requestEvent of httpConn) {
    const startTime = performance.now();
    try {
      const response = await handleRequest(requestEvent.request, orchestrator, verbose);
      const duration = performance.now() - startTime;
      if (verbose) {
        console.log(
          `[${new Date().toISOString()}] ${requestEvent.request.method} ${requestEvent.request.url} → ${response.status} (${formatDuration(duration)})`,
        );
      }
      requestEvent.respondWith(response);
    } catch (error) {
      console.error("请求处理错误:", error);
      requestEvent.respondWith(
        new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
  }
}

async function handleRequest(
  request: Request,
  orchestrator: FunctionOrchestrator,
  verbose: boolean,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (verbose) {
    console.log(`→ ${method} ${path}`);
  }

  if (path === "/health" || path === "/") {
    return jsonResponse({
      status: "ok",
      service: "wasm-saga-orchestrator",
      functions: orchestrator.listFunctions().length,
      workflows: orchestrator.listWorkflows().length,
      transactions: orchestrator.listTransactions().length,
    });
  }

  if (path.startsWith("/api/functions") && method === "GET") {
    return jsonResponse(orchestrator.listFunctions());
  }

  if (path.startsWith("/api/functions/") && method === "GET") {
    const functionId = path.split("/").pop()!;
    try {
      return jsonResponse(orchestrator.getFunctionRegistry().get(functionId));
    } catch {
      return jsonResponse({ error: "Function not found" }, 404);
    }
  }

  if (path.startsWith("/api/functions/") && method === "POST") {
    const functionId = path.split("/").pop()!;
    try {
      const body = await request.json();
      const result = await orchestrator.invokeFunction(functionId, body.payload ?? {}, body.metadata ?? {});
      return jsonResponse(result);
    } catch (error) {
      return jsonResponse(
        { error: error instanceof Error ? error.message : String(error) },
        500,
      );
    }
  }

  if (path.startsWith("/api/workflows") && method === "GET") {
    return jsonResponse(orchestrator.listWorkflows());
  }

  if (path.startsWith("/api/workflows/") && method === "GET") {
    const workflowId = path.split("/").pop()!;
    try {
      return jsonResponse(orchestrator.getWorkflowRegistry().get(workflowId));
    } catch {
      return jsonResponse({ error: "Workflow not found" }, 404);
    }
  }

  if (path.startsWith("/api/workflows/") && method === "POST") {
    const workflowId = path.split("/").pop()!;
    try {
      const body = await request.json();
      const result = await orchestrator.invokeWorkflow(workflowId, body ?? {});
      return jsonResponse({
        transactionId: result.id,
        status: result.status,
        results: result.results,
        compensationResults: result.compensationResults,
        error: result.error,
      });
    } catch (error) {
      return jsonResponse(
        { error: error instanceof Error ? error.message : String(error) },
        500,
      );
    }
  }

  if (path.startsWith("/api/transactions/") && method === "GET") {
    const transactionId = path.split("/").pop()!;
    const tx = orchestrator.getTransaction(transactionId);
    if (tx) {
      return jsonResponse(tx);
    }
    return jsonResponse({ error: "Transaction not found" }, 404);
  }

  if (path.startsWith("/api/transactions/") && method === "POST") {
    const parts = path.split("/");
    const transactionId = parts[parts.length - 2];
    const action = parts[parts.length - 1];

    if (action === "rollback") {
      try {
        const result = await orchestrator.rollbackTransaction(transactionId);
        return jsonResponse({
          transactionId: result.id,
          status: result.status,
          compensationResults: result.compensationResults,
        });
      } catch (error) {
        return jsonResponse(
          { error: error instanceof Error ? error.message : String(error) },
          500,
        );
      }
    }
  }

  if (path.startsWith("/api/transactions") && method === "GET") {
    return jsonResponse(orchestrator.listTransactions());
  }

  return jsonResponse({ error: "Not found" }, 404);
}

function jsonResponse(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
