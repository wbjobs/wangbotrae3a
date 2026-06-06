import { ComponentManager } from './Component';

export enum SystemPhase {
  Input = 0,
  Logic = 100,
  Physics = 200,
  Collision = 300,
  Render = 1000,
}

export abstract class System {
  abstract readonly phase: SystemPhase;
  abstract readonly order: number;
  abstract update(dt: number, componentManager: ComponentManager): void;

  get priority(): number {
    return this.phase + this.order;
  }
}

export class SystemManager {
  private systems: System[] = [];
  private sorted: boolean = false;
  private componentManager: ComponentManager;

  constructor(componentManager: ComponentManager) {
    this.componentManager = componentManager;
  }

  register(system: System): void {
    this.validatePhase(system);
    this.systems.push(system);
    this.sorted = false;
  }

  unregister(system: System): void {
    const idx = this.systems.indexOf(system);
    if (idx !== -1) {
      this.systems.splice(idx, 1);
      this.sorted = false;
    }
  }

  update(dt: number): void {
    if (!this.sorted) {
      this.systems.sort((a, b) => a.priority - b.priority);
      this.sorted = true;
    }

    for (const system of this.systems) {
      system.update(dt, this.componentManager);
    }
  }

  getExecutionOrder(): Array<{ name: string; phase: string; priority: number }> {
    if (!this.sorted) {
      this.systems.sort((a, b) => a.priority - b.priority);
      this.sorted = true;
    }

    return this.systems.map((s) => ({
      name: s.constructor.name,
      phase: SystemPhase[s.phase],
      priority: s.priority,
    }));
  }

  clear(): void {
    this.systems = [];
    this.sorted = false;
  }

  private validatePhase(system: System): void {
    const existing = this.systems.find(
      (s) => s.constructor.name === system.constructor.name
    );
    if (existing) {
      console.warn(
        `[SystemManager] Duplicate system registration: ${system.constructor.name}`
      );
    }
  }
}
