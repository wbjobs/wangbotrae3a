@external("env", "sdk_malloc")
export declare function sdk_malloc(size: usize): usize;

@external("env", "sdk_free")
export declare function sdk_free(ptr: usize): void;

@external("env", "sdk_read_input")
export declare function sdk_read_input(ptr: usize, len: usize): usize;

@external("env", "sdk_write_output")
export declare function sdk_write_output(ptr: usize, len: usize): void;

@external("env", "sdk_log")
export declare function sdk_log(level: i32, ptr: usize, len: usize): void;

@external("env", "sdk_set_compensation_data")
export declare function sdk_set_compensation_data(ptr: usize, len: usize): void;

export function writeBytesToMemory(bytes: Uint8Array): usize {
  const len = bytes.length;
  const ptr = sdk_malloc(len);
  const view = new Uint8Array(memory.buffer, ptr, len);
  view.set(bytes);
  return ptr;
}

export function readBytesFromMemory(ptr: usize, len: usize): Uint8Array {
  return new Uint8Array(memory.buffer, ptr, len);
}

export function log(level: i32, message: string): void {
  const bytes = String.UTF8.encode(message);
  const ptr = writeBytesToMemory(bytes);
  sdk_log(level, ptr, bytes.length);
  sdk_free(ptr);
}

export function logDebug(message: string): void {
  log(0, message);
}

export function logInfo(message: string): void {
  log(1, message);
}

export function logWarn(message: string): void {
  log(2, message);
}

export function logError(message: string): void {
  log(3, message);
}

export function writeOutput(bytes: Uint8Array): void {
  const ptr = writeBytesToMemory(bytes);
  sdk_write_output(ptr, bytes.length);
  sdk_free(ptr);
}

export function readInput(): Uint8Array {
  const initialLen: usize = 4096;
  const ptr = sdk_malloc(initialLen);
  const bytesRead = sdk_read_input(ptr, initialLen);
  const result = new Uint8Array(bytesRead);
  const view = new Uint8Array(memory.buffer, ptr, bytesRead);
  result.set(view);
  sdk_free(ptr);
  return result;
}

export function setCompensationData(bytes: Uint8Array): void {
  const ptr = writeBytesToMemory(bytes);
  sdk_set_compensation_data(ptr, bytes.length);
  sdk_free(ptr);
}

export function allocateOutputStructure(len: usize, dataPtr: usize): usize {
  const structSize: usize = 8;
  const ptr = sdk_malloc(structSize);
  const view = new DataView(memory.buffer, ptr, structSize);
  view.setUint32(0, <u32>len, true);
  view.setUint32(4, <u32>dataPtr, true);
  return ptr;
}
