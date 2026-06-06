import { JSON } from "assemblyscript-json/assembly";

@json
export class ExecutionContext {
  functionId: string = "";
  executionId: string = "";
  transactionId: string = "";
  stepIndex: i32 = 0;
  metadata: Map<string, string> = new Map();

  static fromJSON(obj: JSON.Obj): ExecutionContext {
    const ctx = new ExecutionContext();
    ctx.functionId = obj.getString("functionId") || "";
    ctx.executionId = obj.getString("executionId") || "";
    ctx.transactionId = obj.getString("transactionId") || "";
    ctx.stepIndex = obj.getInteger("stepIndex")?.toI32() || 0;

    const metadataObj = obj.getObj("metadata");
    if (metadataObj) {
      const keys = metadataObj.keys;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const value = metadataObj.getString(key);
        if (value) {
          ctx.metadata.set(key, value);
        }
      }
    }

    return ctx;
  }
}

@json
export class FunctionInput {
  payload: JSON.Obj = new JSON.Obj();
  context: ExecutionContext = new ExecutionContext();

  static fromBytes(bytes: Uint8Array): FunctionInput {
    const input = new FunctionInput();
    const jsonStr = String.UTF8.decode(bytes.buffer, false);
    const parser = new JSON.Parser();
    const result = parser.parse(jsonStr);

    if (result instanceof JSON.Obj) {
      const payloadObj = result.getObj("payload");
      if (payloadObj) {
        input.payload = payloadObj;
      }

      const contextObj = result.getObj("context");
      if (contextObj) {
        input.context = ExecutionContext.fromJSON(contextObj);
      }
    }

    return input;
  }
}

@json
export class FunctionOutput {
  success: bool = false;
  data: JSON.Obj | null = null;
  error: string | null = null;
  compensationData: JSON.Obj | null = null;

  toBytes(): Uint8Array {
    const obj = new JSON.Obj();
    obj.set("success", this.success);

    if (this.data) {
      obj.set("data", this.data);
    }

    if (this.error) {
      obj.set("error", this.error!);
    }

    if (this.compensationData) {
      obj.set("compensationData", this.compensationData);
    }

    const jsonStr = obj.stringify();
    return String.UTF8.encode(jsonStr);
  }
}

@json
export class CompensationContext extends ExecutionContext {
  originalInput: JSON.Obj = new JSON.Obj();
  originalOutput: JSON.Obj | null = null;
  failureReason: string = "";
  failedStepIndex: i32 = 0;

  static fromJSON(obj: JSON.Obj): CompensationContext {
    const ctx = new CompensationContext();

    const executionCtx = ExecutionContext.fromJSON(obj);
    ctx.functionId = executionCtx.functionId;
    ctx.executionId = executionCtx.executionId;
    ctx.transactionId = executionCtx.transactionId;
    ctx.stepIndex = executionCtx.stepIndex;
    ctx.metadata = executionCtx.metadata;

    const originalInputObj = obj.getObj("originalInput");
    if (originalInputObj) {
      ctx.originalInput = originalInputObj;
    }

    const originalOutputObj = obj.getObj("originalOutput");
    if (originalOutputObj) {
      ctx.originalOutput = originalOutputObj;
    }

    ctx.failureReason = obj.getString("failureReason") || "";
    ctx.failedStepIndex = obj.getInteger("failedStepIndex")?.toI32() || 0;

    return ctx;
  }
}

@json
export class CompensationInput {
  payload: JSON.Obj = new JSON.Obj();
  context: CompensationContext = new CompensationContext();

  static fromBytes(bytes: Uint8Array): CompensationInput {
    const input = new CompensationInput();
    const jsonStr = String.UTF8.decode(bytes.buffer, false);
    const parser = new JSON.Parser();
    const result = parser.parse(jsonStr);

    if (result instanceof JSON.Obj) {
      const payloadObj = result.getObj("payload");
      if (payloadObj) {
        input.payload = payloadObj;
      }

      const contextObj = result.getObj("context");
      if (contextObj) {
        input.context = CompensationContext.fromJSON(contextObj);
      }
    }

    return input;
  }
}
