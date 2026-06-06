import { handleExecute, handleCompensate } from "./function.ts";

export { execute, compensate };

@global
export function execute(): usize {
  return handleExecute();
}

@global
export function compensate(): usize {
  return handleCompensate();
}
