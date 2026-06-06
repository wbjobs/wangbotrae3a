import { SandboxConfig } from "../common/types.ts";
import { WasiSyscallTracer } from "./tracing.ts";

export interface WasiResult<T> {
  success: boolean;
  value?: T;
  error?: string;
  errno?: number;
}

export class WasiPreview2 {
  private stdinBuffer: Uint8Array = new Uint8Array(0);
  private stdoutBuffer: Uint8Array = new Uint8Array(0);
  private stderrBuffer: Uint8Array = new Uint8Array(0);
  private stdinOffset: number = 0;
  private env: Record<string, string>;
  private args: string[];
  private allowedPaths: string[];
  private tracer?: WasiSyscallTracer;

  constructor(config: SandboxConfig, tracer?: WasiSyscallTracer) {
    this.env = config.envVars ?? {};
    this.args = [];
    this.allowedPaths = config.allowedPaths ?? [];
    this.tracer = tracer;
  }

  setTracer(tracer: WasiSyscallTracer): void {
    this.tracer = tracer;
  }

  getTracer(): WasiSyscallTracer | undefined {
    return this.tracer;
  }

  setStdin(data: Uint8Array): void {
    this.stdinBuffer = data;
    this.stdinOffset = 0;
  }

  getStdout(): Uint8Array {
    return this.stdoutBuffer;
  }

  getStderr(): Uint8Array {
    return this.stderrBuffer;
  }

  clearBuffers(): void {
    this.stdinBuffer = new Uint8Array(0);
    this.stdoutBuffer = new Uint8Array(0);
    this.stderrBuffer = new Uint8Array(0);
    this.stdinOffset = 0;
  }

  private wrapWithTrace<T extends (...args: unknown[]) => unknown>(
    module: string,
    functionName: string,
    fn: T,
  ): T {
    if (!this.tracer || !this.tracer.isEnabled()) {
      return fn;
    }
    return this.tracer.wrap(module, functionName, fn) as T;
  }

  getImports(): WebAssembly.ModuleImports {
    return {
      "wasi:cli/environment@0.2.0": {
        "get-environment": this.wrapReturningList(this.wrapWithTrace("wasi:cli/environment@0.2.0", "get-environment", this.getEnvironment.bind(this))),
        "get-arguments": this.wrapReturningList(this.wrapWithTrace("wasi:cli/environment@0.2.0", "get-arguments", this.getArguments.bind(this))),
        "initial-cwd": this.wrapOptional(this.wrapWithTrace("wasi:cli/environment@0.2.0", "initial-cwd", this.initialCwd.bind(this))),
      } as Record<string, unknown>,
      "wasi:cli/stdin@0.2.0": {
        "get-stdin": this.wrapWithTrace("wasi:cli/stdin@0.2.0", "get-stdin", () => 0),
      } as Record<string, unknown>,
      "wasi:cli/stdout@0.2.0": {
        "get-stdout": this.wrapWithTrace("wasi:cli/stdout@0.2.0", "get-stdout", () => 1),
      } as Record<string, unknown>,
      "wasi:cli/stderr@0.2.0": {
        "get-stderr": this.wrapWithTrace("wasi:cli/stderr@0.2.0", "get-stderr", () => 2),
      } as Record<string, unknown>,
      "wasi:clocks/monotonic-clock@0.2.0": {
        "now": this.wrapWithTrace("wasi:clocks/monotonic-clock@0.2.0", "now", this.now.bind(this)),
        "resolution": this.wrapWithTrace("wasi:clocks/monotonic-clock@0.2.0", "resolution", this.resolution.bind(this)),
        "subscribe-instant": this.wrapWithTrace("wasi:clocks/monotonic-clock@0.2.0", "subscribe-instant", this.subscribeInstant.bind(this)),
      } as Record<string, unknown>,
      "wasi:clocks/wall-clock@0.2.0": {
        "now": this.wrapWithTrace("wasi:clocks/wall-clock@0.2.0", "now", this.wallClockNow.bind(this)),
        "resolution": this.wrapWithTrace("wasi:clocks/wall-clock@0.2.0", "resolution", this.wallClockResolution.bind(this)),
      } as Record<string, unknown>,
      "wasi:io/streams@0.2.0": {
        "read": this.wrapWithTrace("wasi:io/streams@0.2.0", "read", this.read.bind(this)),
        "write": this.wrapWithTrace("wasi:io/streams@0.2.0", "write", this.write.bind(this)),
        "flush": this.wrapWithTrace("wasi:io/streams@0.2.0", "flush", this.flush.bind(this)),
        "check-write": this.wrapWithTrace("wasi:io/streams@0.2.0", "check-write", this.checkWrite.bind(this)),
        "splice": this.wrapWithTrace("wasi:io/streams@0.2.0", "splice", this.splice.bind(this)),
        "forward": this.wrapWithTrace("wasi:io/streams@0.2.0", "forward", this.forward.bind(this)),
        "cancel": this.wrapWithTrace("wasi:io/streams@0.2.0", "cancel", this.cancel.bind(this)),
        "create-output-stream": this.wrapWithTrace("wasi:io/streams@0.2.0", "create-output-stream", this.createOutputStream.bind(this)),
        "create-input-stream": this.wrapWithTrace("wasi:io/streams@0.2.0", "create-input-stream", this.createInputStream.bind(this)),
        "write-zeroes": this.wrapWithTrace("wasi:io/streams@0.2.0", "write-zeroes", this.writeZeroes.bind(this)),
        "splice-zeroes": this.wrapWithTrace("wasi:io/streams@0.2.0", "splice-zeroes", this.spliceZeroes.bind(this)),
        "skip": this.wrapWithTrace("wasi:io/streams@0.2.0", "skip", this.skip.bind(this)),
        "subscribe": this.wrapWithTrace("wasi:io/streams@0.2.0", "subscribe", this.subscribe.bind(this)),
        "drop-input-stream": this.wrapWithTrace("wasi:io/streams@0.2.0", "drop-input-stream", this.dropInputStream.bind(this)),
        "drop-output-stream": this.wrapWithTrace("wasi:io/streams@0.2.0", "drop-output-stream", this.dropOutputStream.bind(this)),
        "drop-pollable": this.wrapWithTrace("wasi:io/streams@0.2.0", "drop-pollable", this.dropPollable.bind(this)),
        "poll-oneoff": this.wrapWithTrace("wasi:io/streams@0.2.0", "poll-oneoff", this.pollOneoff.bind(this)),
      } as Record<string, unknown>,
      "wasi:io/poll@0.2.0": {
        "drop-pollable": this.wrapWithTrace("wasi:io/poll@0.2.0", "drop-pollable", this.dropPollable.bind(this)),
        "poll-oneoff": this.wrapWithTrace("wasi:io/poll@0.2.0", "poll-oneoff", this.pollOneoff.bind(this)),
      } as Record<string, unknown>,
      "wasi:filesystem/types@0.2.0": {
        "open-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "open-at", this.openAt.bind(this)),
        "read-dir": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "read-dir", this.readDir.bind(this)),
        "readlink-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "readlink-at", this.readlinkAt.bind(this)),
        "symlink-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "symlink-at", this.symlinkAt.bind(this)),
        "link-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "link-at", this.linkAt.bind(this)),
        "remove-directory-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "remove-directory-at", this.removeDirectoryAt.bind(this)),
        "unlink-file-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "unlink-file-at", this.unlinkFileAt.bind(this)),
        "rename-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "rename-at", this.renameAt.bind(this)),
        "access-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "access-at", this.accessAt.bind(this)),
        "change-file-permissions-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "change-file-permissions-at", this.changeFilePermissionsAt.bind(this)),
        "change-directory-permissions-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "change-directory-permissions-at", this.changeDirectoryPermissionsAt.bind(this)),
        "get-flags": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "get-flags", this.getFlags.bind(this)),
        "set-flags": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "set-flags", this.setFlags.bind(this)),
        "get-type": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "get-type", this.getType.bind(this)),
        "set-times": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "set-times", this.setTimes.bind(this)),
        "set-times-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "set-times-at", this.setTimesAt.bind(this)),
        "advise": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "advise", this.advise.bind(this)),
        "allocate": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "allocate", this.allocate.bind(this)),
        "read-via-stream": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "read-via-stream", this.readViaStream.bind(this)),
        "write-via-stream": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "write-via-stream", this.writeViaStream.bind(this)),
        "append-via-stream": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "append-via-stream", this.appendViaStream.bind(this)),
        "is-same-object": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "is-same-object", this.isSameObject.bind(this)),
        "metadata-hash": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "metadata-hash", this.metadataHash.bind(this)),
        "metadata-hash-at": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "metadata-hash-at", this.metadataHashAt.bind(this)),
        "modtime": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "modtime", this.modtime.bind(this)),
        "has-size": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "has-size", this.hasSize.bind(this)),
        "size": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "size", this.size.bind(this)),
        "has-modtime": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "has-modtime", this.hasModtime.bind(this)),
        "drop-descriptor": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "drop-descriptor", this.dropDescriptor.bind(this)),
        "drop-directory-entry-stream": this.wrapWithTrace("wasi:filesystem/types@0.2.0", "drop-directory-entry-stream", this.dropDirectoryEntryStream.bind(this)),
      } as Record<string, unknown>,
      "wasi:filesystem/preopens@0.2.0": {
        "get-directories": this.wrapWithTrace("wasi:filesystem/preopens@0.2.0", "get-directories", this.getDirectories.bind(this)),
      } as Record<string, unknown>,
      "wasi:random/random@0.2.0": {
        "get-random-bytes": this.wrapWithTrace("wasi:random/random@0.2.0", "get-random-bytes", this.getRandomBytes.bind(this)),
        "get-random-u64": this.wrapWithTrace("wasi:random/random@0.2.0", "get-random-u64", this.getRandomU64.bind(this)),
        "fill-buffer": this.wrapWithTrace("wasi:random/random@0.2.0", "fill-buffer", this.fillBuffer.bind(this)),
      } as Record<string, unknown>,
      "wasi:sockets/network@0.2.0": {
        "drop-network": this.wrapWithTrace("wasi:sockets/network@0.2.0", "drop-network", this.dropNetwork.bind(this)),
      } as Record<string, unknown>,
    } as unknown as WebAssembly.ModuleImports;
  }

  private wrapReturningList(fn: () => Array<[Uint8Array, Uint8Array] | Uint8Array>) {
    return () => {
      const items = fn();
      return {
        tag: "ok",
        val: items,
      };
    };
  }

  private wrapOptional(fn: () => Uint8Array | null) {
    return () => {
      const value = fn();
      if (value === null) {
        return { tag: "none" };
      }
      return { tag: "some", val: value };
    };
  }

  private getEnvironment(): Array<[Uint8Array, Uint8Array]> {
    return Object.entries(this.env).map(([key, value]) => [
      new TextEncoder().encode(key),
      new TextEncoder().encode(value),
    ]);
  }

  private getArguments(): Uint8Array[] {
    return this.args.map((arg) => new TextEncoder().encode(arg));
  }

  private initialCwd(): Uint8Array | null {
    return new TextEncoder().encode("/");
  }

  private now(): bigint {
    return BigInt(Date.now()) * BigInt(1000000);
  }

  private resolution(): bigint {
    return BigInt(1000000);
  }

  private subscribeInstant(_when: bigint): number {
    return 0;
  }

  private wallClockNow(): { seconds: bigint; nanoseconds: number } {
    const now = Date.now();
    return {
      seconds: BigInt(Math.floor(now / 1000)),
      nanoseconds: (now % 1000) * 1000000,
    };
  }

  private wallClockResolution(): { seconds: bigint; nanoseconds: number } {
    return { seconds: 0n, nanoseconds: 1000000 };
  }

  private read(fd: number, len: bigint): { tag: string; val?: Uint8Array; error?: string } {
    if (fd === 0) {
      const available = this.stdinBuffer.length - this.stdinOffset;
      const readLen = Math.min(Number(len), available);
      const data = this.stdinBuffer.slice(this.stdinOffset, this.stdinOffset + readLen);
      this.stdinOffset += readLen;
      return { tag: "ok", val: data };
    }
    return { tag: "error", error: "badf" };
  }

  private write(fd: number, buf: Uint8Array): { tag: string; val?: bigint; error?: string } {
    if (fd === 1) {
      const newBuffer = new Uint8Array(this.stdoutBuffer.length + buf.length);
      newBuffer.set(this.stdoutBuffer);
      newBuffer.set(buf, this.stdoutBuffer.length);
      this.stdoutBuffer = newBuffer;
      return { tag: "ok", val: BigInt(buf.length) };
    } else if (fd === 2) {
      const newBuffer = new Uint8Array(this.stderrBuffer.length + buf.length);
      newBuffer.set(this.stderrBuffer);
      newBuffer.set(buf, this.stderrBuffer.length);
      this.stderrBuffer = newBuffer;
      return { tag: "ok", val: BigInt(buf.length) };
    }
    return { tag: "error", error: "badf" };
  }

  private flush(_fd: number): { tag: string; error?: string } {
    return { tag: "ok" };
  }

  private checkWrite(_fd: number): { tag: string; val?: bigint; error?: string } {
    return { tag: "ok", val: BigInt(65536) };
  }

  private splice(_fd: number, _src: number, _len: bigint): { tag: string; val?: bigint; error?: string } {
    return { tag: "error", error: "nosys" };
  }

  private forward(_src: number, _dst: number): { tag: string; val?: bigint; error?: string } {
    return { tag: "error", error: "nosys" };
  }

  private cancel(_fd: number): { tag: string; error?: string } {
    return { tag: "ok" };
  }

  private createOutputStream(): number {
    return 1;
  }

  private createInputStream(): number {
    return 0;
  }

  private writeZeroes(_fd: number, _len: bigint): { tag: string; val?: bigint; error?: string } {
    return { tag: "error", error: "nosys" };
  }

  private spliceZeroes(_fd: number, _len: bigint): { tag: string; val?: bigint; error?: string } {
    return { tag: "error", error: "nosys" };
  }

  private skip(_fd: number, _len: bigint): { tag: string; val?: bigint; error?: string } {
    if (_fd === 0) {
      const available = this.stdinBuffer.length - this.stdinOffset;
      const skipLen = Math.min(Number(_len), available);
      this.stdinOffset += skipLen;
      return { tag: "ok", val: BigInt(skipLen) };
    }
    return { tag: "error", error: "badf" };
  }

  private subscribe(_fd: number): number {
    return _fd;
  }

  private dropInputStream(_fd: number): void {}

  private dropOutputStream(_fd: number): void {}

  private dropPollable(_p: number): void {}

  private pollOneoff(_pollables: number[]): boolean[] {
    return _pollables.map(() => true);
  }

  private openAt(
    _fd: number,
    _path: Uint8Array,
    _dirFlags: number,
    _oflags: number,
    _fsFlags: number,
    _rights: { read: boolean; write: boolean },
  ): { tag: string; val?: number; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private readDir(_fd: number): { tag: string; val?: number; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private readlinkAt(_fd: number, _path: Uint8Array): { tag: string; val?: Uint8Array; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private symlinkAt(
    _oldPath: Uint8Array,
    _fd: number,
    _newPath: Uint8Array,
  ): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private linkAt(
    _oldFd: number,
    _oldPath: Uint8Array,
    _lookupFlags: number,
    _newFd: number,
    _newPath: Uint8Array,
  ): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private removeDirectoryAt(_fd: number, _path: Uint8Array): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private unlinkFileAt(_fd: number, _path: Uint8Array): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private renameAt(
    _oldFd: number,
    _oldPath: Uint8Array,
    _newFd: number,
    _newPath: Uint8Array,
  ): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private accessAt(_fd: number, _path: Uint8Array, _am: number): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private changeFilePermissionsAt(
    _fd: number,
    _path: Uint8Array,
    _flags: number,
    _mode: number,
  ): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private changeDirectoryPermissionsAt(
    _fd: number,
    _path: Uint8Array,
    _flags: number,
    _mode: number,
  ): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private getFlags(_fd: number): { tag: string; val?: number; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private setFlags(_fd: number, _flags: number): { tag: string; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private getType(_fd: number): { tag: string; val?: number; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private setTimes(
    _fd: number,
    _atime: { tag: string; seconds?: bigint; nanoseconds?: number },
    _mtime: { tag: string; seconds?: bigint; nanoseconds?: number },
  ): { tag: string; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private setTimesAt(
    _fd: number,
    _path: Uint8Array,
    _atime: { tag: string; seconds?: bigint; nanoseconds?: number },
    _mtime: { tag: string; seconds?: bigint; nanoseconds?: number },
    _flags: number,
  ): { tag: string; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private advise(_fd: number, _offset: bigint, _length: bigint, _advice: number): { tag: string; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private allocate(_fd: number, _offset: bigint, _length: bigint): { tag: string; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private readViaStream(_fd: number, _offset: bigint): { tag: string; val?: number; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private writeViaStream(_fd: number, _offset: bigint): { tag: string; val?: number; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private appendViaStream(_fd: number): { tag: string; val?: number; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private isSameObject(_a: number, _b: number): boolean {
    return false;
  }

  private metadataHash(_fd: number): { tag: string; val?: { lower: bigint; upper: bigint }; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private metadataHashAt(
    _fd: number,
    _path: Uint8Array,
    _flags: number,
  ): { tag: string; val?: { lower: bigint; upper: bigint }; error?: string } {
    return { tag: "error", error: "notcapable" };
  }

  private modtime(_fd: number): { tag: string; val?: { seconds: bigint; nanoseconds: number }; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private hasSize(_fd: number): { tag: string; val?: boolean; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private size(_fd: number): { tag: string; val?: bigint; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private hasModtime(_fd: number): { tag: string; val?: boolean; error?: string } {
    return { tag: "error", error: "badf" };
  }

  private dropDescriptor(_fd: number): void {}

  private dropDirectoryEntryStream(_s: number): void {}

  private getDirectories(): Array<[number, Uint8Array]> {
    return [];
  }

  private getRandomBytes(len: bigint): { tag: string; val?: Uint8Array; error?: string } {
    const buf = new Uint8Array(Number(len));
    crypto.getRandomValues(buf);
    return { tag: "ok", val: buf };
  }

  private getRandomU64(): { tag: string; val?: bigint; error?: string } {
    const buf = new BigUint64Array(1);
    crypto.getRandomValues(buf);
    return { tag: "ok", val: buf[0] };
  }

  private fillBuffer(buf: Uint8Array): { tag: string; error?: string } {
    crypto.getRandomValues(buf);
    return { tag: "ok" };
  }

  private dropNetwork(_n: number): void {}
}
