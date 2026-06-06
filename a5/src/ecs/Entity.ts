import { Component } from './Component';

export class Entity {
  public readonly id: number;
  private components: Map<string, Component> = new Map();

  constructor(id: number) {
    this.id = id;
  }

  addComponent(component: Component): void {
    this.components.set(component.type, component);
  }

  removeComponent(componentType: string): void {
    this.components.delete(componentType);
  }

  getComponent<T extends Component>(componentType: string): T | undefined {
    return this.components.get(componentType) as T | undefined;
  }

  hasComponent(componentType: string): boolean {
    return this.components.has(componentType);
  }

  hasComponents(componentTypes: string[]): boolean {
    return componentTypes.every(type => this.components.has(type));
  }

  getAllComponents(): Component[] {
    return Array.from(this.components.values());
  }
}
