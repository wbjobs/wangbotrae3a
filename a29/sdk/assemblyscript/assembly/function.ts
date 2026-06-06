import { JSON } from "assemblyscript-json/assembly";
import {
  FunctionInput,
  FunctionOutput,
  CompensationInput,
  ExecutionContext,
  CompensationContext,
} from "./types.ts";
import {
  readInput,
  writeBytesToMemory,
  sdk_free,
  allocateOutputStructure,
  logInfo,
  logError,
} from "./host.ts";

export abstract class WasmFunction {
  abstract execute(input: JSON.Obj, context: ExecutionContext): FunctionOutput;
  abstract compensate(input: JSON.Obj, context: CompensationContext): FunctionOutput;
}

let functionImpl: WasmFunction | null = null;

export function registerFunction(fn: WasmFunction): void {
  functionImpl = fn;
}

export function getFunction(): WasmFunction | null {
  return functionImpl;
}

export function createSuccessOutput(data: JSON.Obj | null = null): FunctionOutput {
  const output = new FunctionOutput();
  output.success = true;
  output.data = data;
  return output;
}

export function createErrorOutput(error: string): FunctionOutput {
  const output = new FunctionOutput();
  output.success = false;
  output.error = error;
  return output;
}

export function setCompensationData(output: FunctionOutput, data: JSON.Obj): void {
  output.compensationData = data;
}

export function returnOutput(output: FunctionOutput): usize {
  const bytes = output.toBytes();
  const dataPtr = writeBytesToMemory(bytes);
  const structPtr = allocateOutputStructure(bytes.length, dataPtr);
  return structPtr;
}

export function handleExecute(): usize {
  const input = FunctionInput.fromBytes(readInput());
  const output = new FunctionOutput();

  try {
    if (!functionImpl) {
      output.success = false;
      output.error = "No function implementation registered. Call registerFunction() first.";
      return returnOutput(output);
    }

    logInfo(`Executing function: ${input.context.functionId}`);
    const result = functionImpl.execute(input.payload, input.context);
    return returnOutput(result);
  } catch (error) {
    logError(`Execution error: ${error.toString()}`);
    output.success = false;
    output.error = error.toString();
    return returnOutput(output);
  }
}

export function handleCompensate(): usize {
  const input = CompensationInput.fromBytes(readInput());
  const output = new FunctionOutput();

  try {
    if (!functionImpl) {
      output.success = false;
      output.error = "No function implementation registered. Call registerFunction() first.";
      return returnOutput(output);
    }

    logInfo(`Compensating function: ${input.context.functionId}`);
    const result = functionImpl.compensate(input.payload, input.context);
    return returnOutput(result);
  } catch (error) {
    logError(`Compensation error: ${error.toString()}`);
    output.success = false;
    output.error = error.toString();
    return returnOutput(output);
  }
}

export { readInput } from "./host.ts";
export { logDebug, logInfo, logWarn, logError } from "./host.ts";

@global
export function _start(): void {}

@global
export function _initialize(): void {}
