import { assertEquals, assertInstanceOf } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { WasiSyscallTracer, globalTracer, formatTraceSummary } from "../../core/wasm/tracing.ts";

Deno.test("WasiSyscallTracer - 基本包装和追踪", () => {
  const tracer = new WasiSyscallTracer({ enabled: true });
  
  function testFn(a: number, b: number): number {
    return a + b;
  }
  
  const wrappedFn = tracer.wrap("test:module", "testFn", testFn);
  const result = wrappedFn(2, 3);
  
  assertEquals(result, 5);
  
  const traces = tracer.getTraces();
  assertEquals(traces.length, 1);
  assertEquals(traces[0].module, "test:module");
  assertEquals(traces[0].functionName, "testFn");
  assertEquals(traces[0].args, [2, 3]);
  assertEquals(traces[0].result, 5);
});

Deno.test("WasiSyscallTracer - 异步函数包装", async () => {
  const tracer = new WasiSyscallTracer({ enabled: true });
  
  async function asyncFn(value: string): Promise<string> {
    return value.toUpperCase();
  }
  
  const wrappedFn = tracer.wrapAsync("test:module", "asyncFn", asyncFn);
  const result = await wrappedFn("hello");
  
  assertEquals(result, "HELLO");
  
  const traces = tracer.getTraces();
  assertEquals(traces.length, 1);
  assertEquals(traces[0].functionName, "asyncFn");
  assertEquals(traces[0].result, "HELLO");
});

Deno.test("WasiSyscallTracer - 错误追踪", () => {
  const tracer = new WasiSyscallTracer({ enabled: true });
  
  function errorFn(): void {
    throw new Error("test error");
  }
  
  const wrappedFn = tracer.wrap("test:module", "errorFn", errorFn);
  
  try {
    wrappedFn();
  } catch (_) {
    // expected
  }
  
  const traces = tracer.getTraces();
  assertEquals(traces.length, 1);
  assertEquals(traces[0].error, "test error");
});

Deno.test("WasiSyscallTracer - 过滤器模式", () => {
  const tracer = new WasiSyscallTracer({
    enabled: true,
    filterPattern: "stream",
  });
  
  const fn1 = tracer.wrap("wasi:io/streams", "write", () => {});
  const fn2 = tracer.wrap("wasi:filesystem/types", "open", () => {});
  
  fn1();
  fn2();
  
  const traces = tracer.getTraces();
  assertEquals(traces.length, 1);
  assertEquals(traces[0].module, "wasi:io/streams");
});

Deno.test("WasiSyscallTracer - 函数上下文设置", () => {
  const tracer = new WasiSyscallTracer({ enabled: true });
  tracer.setFunctionContext("fn-123", "exec-456");
  
  const fn = tracer.wrap("test:module", "test", () => {});
  fn();
  
  const traces = tracer.getTraces();
  assertEquals(traces[0].functionId, "fn-123");
  assertEquals(traces[0].executionId, "exec-456");
});

Deno.test("WasiSyscallTracer - 摘要统计", () => {
  const tracer = new WasiSyscallTracer({ enabled: true });
  
  tracer.wrap("wasi:io/streams", "write", () => {})();
  tracer.wrap("wasi:io/streams", "read", () => {})();
  tracer.wrap("wasi:filesystem/types", "open", () => {})();
  
  const summary = tracer.getTraceSummary();
  assertEquals(summary.totalCalls, 3);
  assertEquals(summary.moduleStats["wasi:io/streams"].callCount, 2);
  assertEquals(summary.moduleStats["wasi:filesystem/types"].callCount, 1);
});

Deno.test("WasiSyscallTracer - 启用/禁用", () => {
  const tracer = new WasiSyscallTracer({ enabled: false });
  
  const fn = tracer.wrap("test:module", "test", () => 42);
  const result = fn();
  
  assertEquals(result, 42);
  assertEquals(tracer.getTraces().length, 0);
  
  tracer.enable();
  fn();
  assertEquals(tracer.getTraces().length, 1);
  
  tracer.disable();
  fn();
  assertEquals(tracer.getTraces().length, 1);
});

Deno.test("globalTracer - 全局实例", () => {
  assertEquals(globalTracer, globalTracer);
  assertInstanceOf(globalTracer, WasiSyscallTracer);
});

Deno.test("formatTraceSummary - 摘要格式化", () => {
  const tracer = new WasiSyscallTracer({ enabled: true });
  tracer.wrap("wasi:io/streams", "write", () => {})();
  
  const summary = tracer.getTraceSummary();
  const formatted = formatTraceSummary(summary, false);
  
  assertEquals(typeof formatted, "string");
  assertEquals(formatted.includes("总系统调用次数: 1"), true);
});
