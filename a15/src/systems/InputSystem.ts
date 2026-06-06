import { System, ComponentManager, SystemPhase } from '../ecs';

export type Direction = { dx: number; dy: number };

const MAX_QUEUE_SIZE = 8;

const inputQueue: Direction[] = [];

export function enqueueDirection(dir: Direction): void {
  if (inputQueue.length < MAX_QUEUE_SIZE) {
    inputQueue.push(dir);
  }
}

export function dequeueDirection(): Direction | null {
  return inputQueue.shift() ?? null;
}

export function clearInputQueue(): void {
  inputQueue.length = 0;
}

export function hasPendingInput(): boolean {
  return inputQueue.length > 0;
}

export class InputSystem extends System {
  readonly phase = SystemPhase.Input;
  readonly order = 0;

  update(_dt: number, _componentManager: ComponentManager): void {
  }
}
