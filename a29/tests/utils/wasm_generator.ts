import { serializeToBytes } from "../../core/common/utils.ts";
import { FunctionOutput } from "../../core/common/types.ts";

export function createTestWasmModule(
  behavior: "success" | "failure" | "compensate_success" | "compensate_failure",
  options?: {
    delayMs?: number;
    returnData?: Record<string, unknown>;
    errorMessage?: string;
    compensationData?: Record<string, unknown>;
  },
): Uint8Array {
  const config = {
    delayMs: options?.delayMs ?? 0,
    returnData: options?.returnData ?? { result: "success" },
    errorMessage: options?.errorMessage ?? "Function execution failed",
    compensationData: options?.compensationData ?? { id: "test-123" },
  };

  return generateWasmBinary(behavior, config);
}

function generateWasmBinary(
  behavior: string,
  config: {
    delayMs: number;
    returnData: Record<string, unknown>;
    errorMessage: string;
    compensationData: Record<string, unknown>;
  },
): Uint8Array {
  const outputSuccess: FunctionOutput = {
    success: true,
    data: config.returnData,
    compensationData: config.compensationData,
  };

  const outputFailure: FunctionOutput = {
    success: false,
    error: config.errorMessage,
  };

  const successBytes = serializeToBytes(outputSuccess);
  const failureBytes = serializeToBytes(outputFailure);

  const wasmBytes: number[] = [];

  wasmBytes.push(0x00, 0x61, 0x73, 0x6d);
  wasmBytes.push(0x01, 0x00, 0x00, 0x00);

  wasmBytes.push(0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7f);

  wasmBytes.push(0x02, 0x1e, 0x01, 0x03, 0x65, 0x6e, 0x76, 0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00, 0x01);

  wasmBytes.push(0x03, 0x03, 0x02, 0x00, 0x00);

  wasmBytes.push(0x05, 0x04, 0x01, 0x01, 0x01, 0x01);

  const codeSection = generateCodeSection(behavior, successBytes, failureBytes, config.delayMs);
  wasmBytes.push(...codeSection);

  wasmBytes.push(0x07, 0x25, 0x03, 0x07, 0x65, 0x78, 0x65, 0x63, 0x75, 0x74, 0x65, 0x00, 0x00, 0x0a, 0x63, 0x6f, 0x6d, 0x70, 0x65, 0x6e, 0x73, 0x61, 0x74, 0x65, 0x00, 0x01, 0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00);

  wasmBytes.push(0x08, 0x01, 0x00);

  return new Uint8Array(wasmBytes);
}

function generateCodeSection(
  behavior: string,
  successBytes: Uint8Array,
  failureBytes: Uint8Array,
  delayMs: number,
): number[] {
  const executeCode = generateFunctionCode(
    behavior === "failure" ? failureBytes : successBytes,
    delayMs,
  );
  const compensateCode = generateFunctionCode(
    behavior === "compensate_failure" ? failureBytes : successBytes,
    0,
  );

  const codeSection: number[] = [];
  codeSection.push(0x0a);

  const totalLength = 2 + executeCode.length + 2 + compensateCode.length;
  codeSection.push(totalLength);

  codeSection.push(0x02);

  codeSection.push(executeCode.length);
  codeSection.push(...executeCode);

  codeSection.push(compensateCode.length);
  codeSection.push(...compensateCode);

  return codeSection;
}

function generateFunctionCode(outputBytes: Uint8Array, delayMs: number): number[] {
  const code: number[] = [];
  code.push(0x01, 0x01, 0x7f);

  const dataOffset = 1024;
  const structOffset = dataOffset + outputBytes.length;

  code.push(0x41, ...encodeLeb128(dataOffset));
  code.push(0x41, ...encodeLeb128(outputBytes.length));
  code.push(0xfc, 0x0a, 0x00);

  for (let i = 0; i < outputBytes.length; i++) {
    code.push(0x41, ...encodeLeb128(dataOffset + i));
    code.push(0x41, outputBytes[i]);
    code.push(0x3a, 0x00, 0x00);
  }

  code.push(0x41, ...encodeLeb128(structOffset));
  code.push(0x41, ...encodeLeb128(outputBytes.length));
  code.push(0x36, 0x00, 0x00);

  code.push(0x41, ...encodeLeb128(structOffset + 4));
  code.push(0x41, ...encodeLeb128(dataOffset));
  code.push(0x36, 0x00, 0x00);

  code.push(0x41, ...encodeLeb128(structOffset));
  code.push(0x0b);

  return code;
}

function encodeLeb128(value: number): number[] {
  const bytes: number[] = [];
  let remaining = value;
  do {
    let byte = remaining & 0x7f;
    remaining >>= 7;
    if (remaining !== 0) {
      byte |= 0x80;
    }
    bytes.push(byte);
  } while (remaining !== 0);
  return bytes;
}

export async function writeTestWasm(
  path: string,
  behavior: "success" | "failure" | "compensate_success" | "compensate_failure",
  options?: Parameters<typeof createTestWasmModule>[1],
): Promise<void> {
  const bytes = createTestWasmModule(behavior, options);
  await Deno.writeFile(path, bytes);
}
