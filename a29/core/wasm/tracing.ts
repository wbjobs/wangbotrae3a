

export type WasiSyscallType =
  | "fd_write"
  | "fd_read"
  | "fd_close"
  | "fd_seek"
  | "fd_sync"
  | "fd_fdstat_get"
  | "fd_fdstat_set_flags"
  | "fd_filestat_get"
  | "fd_filestat_set_size"
  | "fd_filestat_set_times"
  | "path_open"
  | "path_readlink"
  | "path_symlink"
  | "path_link"
  | "path_unlink_file"
  | "path_remove_directory"
  | "path_rename"
  | "path_create_directory"
  | "path_link_at"
  | "path_open_at"
  | "path_unlink_file_at"
  | "path_remove_directory_at"
  | "path_rename_at"
  | "path_create_directory_at"
  | "path_readlink_at"
  | "path_symlink_at"
  | "path_link"
  | "environ_get"
  | "environ_sizes_get"
  | "args_get"
  | "args_sizes_get"
  | "clock_time_get"
  | "clock_res_get"
  | "poll_oneoff"
  | "sock_accept"
  | "sock_recv"
  | "sock_send"
  | "sock_shutdown"
  | "random_get"
  | "stream_write"
  | "stream_read"
  | "stream_flush"
  | "stream_check_write"
  | "unknown";

export interface WasiSyscallEvent {
  timestamp: Date;
  type: WasiSyscallType;
  module: string;
  functionName: string;
  args: unknown[];
  result?: unknown;
  error?: string;
  durationMs?: number;
  durationNs?: number;
  executionId: string;
  functionId: string;
}

export interface TraceConfig {
  enabled: boolean;
  includeArgs?: boolean;
  includeResult?: boolean;
  filter?: WasiSyscallType[];
  filterPattern?: string;
  output?: "console" | "file" | "both";
  outputFile?: string;
  outputToConsole?: boolean;
  outputToFile?: boolean;
  outputFilePath?: string;
  includeTimestamps?: boolean;
  colorOutput?: boolean;
}

export type SyscallListener = (event: WasiSyscallEvent) => void;

export class WasiSyscallTracer {
  private listeners: Set<SyscallListener> = new Set();
  private config: TraceConfig;
  private events: WasiSyscallEvent[] = [];
  private functionId: string = "";
  private executionId: string = "";
  private maxEvents: number = 10000;

  constructor(config?: Partial<TraceConfig>) {
    this.config = {
      enabled: config?.enabled ?? false,
      includeArgs: config?.includeArgs ?? true,
      includeResult: config?.includeResult ?? true,
      filter: config?.filter,
      filterPattern: config?.filterPattern,
      output: config?.output ?? "console",
      outputFile: config?.outputFile ?? config?.outputFilePath,
      outputToConsole: config?.outputToConsole,
      outputToFile: config?.outputToFile,
      outputFilePath: config?.outputFilePath ?? config?.outputFile,
      includeTimestamps: config?.includeTimestamps ?? true,
      colorOutput: config?.colorOutput ?? true,
    };
  }

  setFunctionContext(functionId: string, executionId: string): void {
    this.functionId = functionId;
    this.executionId = executionId;
  }

  addListener(listener: SyscallListener): void {
    this.listeners.add(listener);
  }

  removeListener(listener: SyscallListener): void {
    this.listeners.delete(listener);
  }

  enable(): void {
    this.config.enabled = true;
  }

  disable(): void {
    this.config.enabled = false;
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  private matchesFilter(module: string, functionName: string): boolean {
    if (this.config.filterPattern) {
      const pattern = this.config.filterPattern.toLowerCase();
      return module.toLowerCase().includes(pattern) ||
             functionName.toLowerCase().includes(pattern);
    }
    if (this.config.filter) {
      const syscallType = this.getSyscallType(module, functionName);
      return this.config.filter.includes(syscallType);
    }
    return true;
  }

  wrap<T extends (...args: unknown[]) => unknown>(
    module: string,
    functionName: string,
    fn: T,
  ): (...args: Parameters<T>) => ReturnType<T> {
    const self = this;
    return function (...args: Parameters<T>): ReturnType<T> {
      if (!self.config.enabled) {
        return fn(...args) as ReturnType<T>;
      }

      if (!self.matchesFilter(module, functionName)) {
        return fn(...args) as ReturnType<T>;
      }

      const syscallType = self.getSyscallType(module, functionName);
      const startTime = performance.now();
      const event: WasiSyscallEvent = {
        timestamp: new Date(),
        type: syscallType,
        module,
        functionName,
        args: self.config.includeArgs ? args : [],
        executionId: self.executionId,
        functionId: self.functionId,
      };

      try {
        const result = fn(...args) as ReturnType<T>;
        const durationMs = performance.now() - startTime;

        event.result = self.config.includeResult ? result : undefined;
        event.durationMs = durationMs;
        event.durationNs = Math.round(durationMs * 1000000);

        self.emitEvent(event);
        return result;
      } catch (error) {
        const durationMs = performance.now() - startTime;
        event.error = error instanceof Error ? error.message : String(error);
        event.durationMs = durationMs;
        event.durationNs = Math.round(durationMs * 1000000);

        self.emitEvent(event);
        throw error;
      }
    };
  }

  wrapAsync<T extends (...args: unknown[]) => Promise<unknown>>(
    module: string,
    functionName: string,
    fn: T,
  ): (...args: Parameters<T>) => Promise<ReturnType<T>> {
    const self = this;
    return async function (...args: Parameters<T>): Promise<ReturnType<T>> {
      if (!self.config.enabled) {
        return fn(...args) as ReturnType<T>;
      }

      if (!self.matchesFilter(module, functionName)) {
        return fn(...args) as ReturnType<T>;
      }

      const syscallType = self.getSyscallType(module, functionName);
      const startTime = performance.now();
      const event: WasiSyscallEvent = {
        timestamp: new Date(),
        type: syscallType,
        module,
        functionName,
        args: self.config.includeArgs ? args : [],
        executionId: self.executionId,
        functionId: self.functionId,
      };

      try {
        const result = await fn(...args) as ReturnType<T>;
        const durationMs = performance.now() - startTime;

        event.result = self.config.includeResult ? result : undefined;
        event.durationMs = durationMs;
        event.durationNs = Math.round(durationMs * 1000000);

        self.emitEvent(event);
        return result;
      } catch (error) {
        const durationMs = performance.now() - startTime;
        event.error = error instanceof Error ? error.message : String(error);
        event.durationMs = durationMs;
        event.durationNs = Math.round(durationMs * 1000000);

        self.emitEvent(event);
        throw error;
      }
    };
  }

  private getSyscallType(module: string, functionName: string): WasiSyscallType {
    const mappings: Record<string, WasiSyscallType> = {
      "wasi:io/streams@0.2.0:write": "stream_write",
      "wasi:io/streams@0.2.0:read": "stream_read",
      "wasi:io/streams@0.2.0:flush": "stream_flush",
      "wasi:io/streams@0.2.0:check-write": "stream_check_write",
      "wasi:io/streams@0.2.0:cancel": "fd_close",
      "wasi:io/poll@0.2.0:poll-oneoff": "poll_oneoff",
      "wasi:filesystem/types@0.2.0:open-at": "path_open_at",
      "wasi:filesystem/types@0.2.0:read-dir": "path_readlink_at",
      "wasi:filesystem/types@0.2.0:readlink-at": "path_readlink_at",
      "wasi:filesystem/types@0.2.0:symlink-at": "path_symlink_at",
      "wasi:filesystem/types@0.2.0:link-at": "path_link_at",
      "wasi:filesystem/types@0.2.0:remove-directory-at": "path_remove_directory_at",
      "wasi:filesystem/types@0.2.0:unlink-file-at": "path_unlink_file_at",
      "wasi:filesystem/types@0.2.0:rename-at": "path_rename_at",
      "wasi:filesystem/types@0.2.0:create-directory-at": "path_create_directory_at",
      "wasi:filesystem/types@0.2.0:change-file-permissions-at": "fd_filestat_set_times",
      "wasi:filesystem/types@0.2.0:change-directory-permissions-at": "fd_filestat_set_times",
      "wasi:filesystem/types@0.2.0:get-flags": "fd_fdstat_get",
      "wasi:filesystem/types@0.2.0:set-flags": "fd_fdstat_set_flags",
      "wasi:filesystem/types@0.2.0:get-type": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:set-times": "fd_filestat_set_times",
      "wasi:filesystem/types@0.2.0:set-times-at": "fd_filestat_set_times",
      "wasi:filesystem/types@0.2.0:advise": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:allocate": "fd_filestat_set_size",
      "wasi:filesystem/types@0.2.0:read-via-stream": "stream_read",
      "wasi:filesystem/types@0.2.0:write-via-stream": "stream_write",
      "wasi:filesystem/types@0.2.0:append-via-stream": "stream_write",
      "wasi:filesystem/types@0.2.0:is-same-object": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:metadata-hash": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:metadata-hash-at": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:modtime": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:has-size": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:size": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:has-modtime": "fd_filestat_get",
      "wasi:filesystem/types@0.2.0:drop-descriptor": "fd_close",
      "wasi:filesystem/types@0.2.0:drop-directory-entry-stream": "fd_close",
      "wasi:random/random@0.2.0:get-random-bytes": "random_get",
      "wasi:random/random@0.2.0:get-random-u64": "random_get",
      "wasi:random/random@0.2.0:fill-buffer": "random_get",
      "wasi:cli/stdout@0.2.0:get-stdout": "fd_write",
      "wasi:cli/stderr@0.2.0:get-stderr": "fd_write",
      "wasi:cli/stdin@0.2.0:get-stdin": "fd_read",
      "wasi:cli/environment@0.2.0:get-environment": "environ_get",
      "wasi:cli/environment@0.2.0:get-arguments": "args_get",
      "wasi:clocks/monotonic-clock@0.2.0:now": "clock_time_get",
      "wasi:clocks/monotonic-clock@0.2.0:resolution": "clock_res_get",
      "wasi:clocks/wall-clock@0.2.0:now": "clock_time_get",
      "wasi:clocks/wall-clock@0.2.0:resolution": "clock_res_get",
    };

    const key = `${module}:${functionName}`;
    return mappings[key] ?? "unknown";
  }

  private emitEvent(event: WasiSyscallEvent): void {
    this.events.push(event);

    if (this.events.length > this.maxEvents) {
      this.events.shift();
    }

    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error("Error in WASI syscall listener:", error);
      }
    }

    if (this.config.output === "console" || this.config.output === "both") {
      this.printEvent(event);
    }
  }

  private printEvent(event: WasiSyscallEvent): void {
    const timestamp = event.timestamp.toISOString();
    const duration = event.durationMs?.toFixed(3);
    const status = event.error ? "❌" : "✅";

    let message = `[${timestamp}] ${status} ${event.type}`;

    if (event.functionId) {
      message += ` [${event.functionId}]`;
    }

    if (event.args && event.args.length > 0) {
      const argsStr = this.formatArgs(event.args);
      message += `\n  ↳ args: ${argsStr}`;
    }

    if (event.result !== undefined) {
      message += `\n  ↳ result: ${this.formatValue(event.result)}`;
    }

    if (event.error) {
      message += `\n  ↳ error: ${event.error}`;
    }

    if (duration) {
      message += ` (${duration}ms)`;
    }

    console.log(message);
  }

  private formatArgs(args: unknown[]): string {
    return args.map((arg) => this.formatValue(arg)).join(", ");
  }

  private formatValue(value: unknown): string {
    if (typeof value === "string") {
      if (value.length > 100) {
        return `"${value.substring(0, 97)}..."`;
      }
      return `"${value}"`;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    if (value === null || value === undefined) {
      return String(value);
    }
    if (Array.isArray(value)) {
      return `[${value.map((v) => this.formatValue(v)).join(", ")}]`;
    }
    if (typeof value === "object") {
      try {
        const str = JSON.stringify(value);
        if (str.length > 200) {
          return str.substring(0, 197) + "...}";
        }
        return str;
      } catch {
        return "[Object]";
      }
    }
    return String(value);
  }

  getEvents(): WasiSyscallEvent[] {
    return [...this.events];
  }

  getEventsByType(type: WasiSyscallType): WasiSyscallEvent[] {
    return this.events.filter((e) => e.type === type);
  }

  getEventsByFunction(functionId: string): WasiSyscallEvent[] {
    return this.events.filter((e) => e.functionId === functionId);
  }

  clear(): void {
    this.events = [];
  }

  getEventCount(): number {
    return this.events.length;
  }

  getTraces(): WasiSyscallEvent[] {
    return [...this.events];
  }

  getOptions(): TraceConfig {
    return { ...this.config };
  }

  setOptions(options: Partial<TraceConfig>): void {
    this.config = { ...this.config, ...options };
  }

  getTraceSummary(): {
    totalCalls: number;
    totalDurationMs: number;
    errorCount: number;
    moduleStats: Record<string, { callCount: number; totalDurationMs: number }>;
    functionStats: Record<string, { callCount: number; totalDurationMs: number }>;
  } {
    const moduleStats: Record<string, { callCount: number; totalDurationMs: number }> = {};
    const functionStats: Record<string, { callCount: number; totalDurationMs: number }> = {};
    let totalDurationMs = 0;
    let errorCount = 0;

    for (const event of this.events) {
      const duration = event.durationMs ?? 0;
      totalDurationMs += duration;
      if (event.error) errorCount++;

      if (!moduleStats[event.module]) {
        moduleStats[event.module] = { callCount: 0, totalDurationMs: 0 };
      }
      moduleStats[event.module].callCount++;
      moduleStats[event.module].totalDurationMs += duration;

      const funcKey = `${event.module}:${event.functionName}`;
      if (!functionStats[funcKey]) {
        functionStats[funcKey] = { callCount: 0, totalDurationMs: 0 };
      }
      functionStats[funcKey].callCount++;
      functionStats[funcKey].totalDurationMs += duration;
    }

    return {
      totalCalls: this.events.length,
      totalDurationMs,
      errorCount,
      moduleStats,
      functionStats,
    };
  }
}

export const globalTracer = new WasiSyscallTracer();

export function createConsoleTracer(): WasiSyscallTracer {
  return new WasiSyscallTracer({
    enabled: true,
    includeArgs: true,
    includeResult: true,
    output: "console",
  });
}

export function createFileTracer(outputFile: string): WasiSyscallTracer {
  return new WasiSyscallTracer({
    enabled: true,
    includeArgs: true,
    includeResult: true,
    output: "file",
    outputFile,
  });
}

export function formatTraceSummary(
  summaryOrEvents: ReturnType<WasiSyscallTracer["getTraceSummary"]> | WasiSyscallEvent[],
  verbose: boolean = false,
): string {
  let summary: ReturnType<WasiSyscallTracer["getTraceSummary"]>;

  if (Array.isArray(summaryOrEvents)) {
    const typeCounts: Record<string, number> = {};
    let totalDuration = 0;
    let errorCount = 0;

    for (const event of summaryOrEvents) {
      typeCounts[event.type] = (typeCounts[event.type] ?? 0) + 1;
      totalDuration += event.durationMs ?? 0;
      if (event.error) {
        errorCount++;
      }
    }

    summary = {
      totalCalls: summaryOrEvents.length,
      totalDurationMs: totalDuration,
      errorCount,
      moduleStats: {},
      functionStats: {},
    };
  } else {
    summary = summaryOrEvents;
  }

  const lines = [
    "═".repeat(60),
    "WASI SYSCALL TRACE SUMMARY",
    "═".repeat(60),
    `总系统调用次数: ${summary.totalCalls}`,
    `总耗时: ${summary.totalDurationMs.toFixed(2)}ms`,
    `错误次数: ${summary.errorCount}`,
    "",
  ];

  if (verbose && Object.keys(summary.moduleStats).length > 0) {
    lines.push("模块统计:");
    for (const [module, stats] of Object.entries(summary.moduleStats)) {
      lines.push(`  ${module}: ${stats.callCount} 次调用, ${stats.totalDurationMs.toFixed(2)}ms`);
    }
    lines.push("");
  }

  lines.push("═".repeat(60));

  return lines.join("\n");
}
