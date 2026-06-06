export type ComponentType = string;

export abstract class Component {
  static readonly TYPE: ComponentType = 'Component';
  readonly type: ComponentType;

  constructor() {
    this.type = (this.constructor as typeof Component).TYPE;
  }
}

export class ComponentManager {
  private components: Map<number, Map<ComponentType, Component>> = new Map();

  add(entityId: number, component: Component): void {
    if (!this.components.has(entityId)) {
      this.components.set(entityId, new Map());
    }
    this.components.get(entityId)!.set(component.type, component);
  }

  get<T extends Component>(entityId: number, type: ComponentType): T | undefined {
    return this.components.get(entityId)?.get(type) as T | undefined;
  }

  remove(entityId: number, type: ComponentType): void {
    this.components.get(entityId)?.delete(type);
  }

  removeAll(entityId: number): void {
    this.components.delete(entityId);
  }

  has(entityId: number, type: ComponentType): boolean {
    return this.components.get(entityId)?.has(type) ?? false;
  }

  queryAll(type: ComponentType): Array<{ entityId: number; component: Component }> {
    const result: Array<{ entityId: number; component: Component }> = [];
    for (const [entityId, componentMap] of this.components) {
      const component = componentMap.get(type);
      if (component) {
        result.push({ entityId, component });
      }
    }
    return result;
  }

  queryTypes(entityId: number, types: ComponentType[]): Component[] | null {
    const entityComponents = this.components.get(entityId);
    if (!entityComponents) return null;
    const result: Component[] = [];
    for (const type of types) {
      const comp = entityComponents.get(type);
      if (!comp) return null;
      result.push(comp);
    }
    return result;
  }

  getEntitiesWith(types: ComponentType[]): number[] {
    const result: number[] = [];
    for (const [entityId] of this.components) {
      const comps = this.queryTypes(entityId, types);
      if (comps) result.push(entityId);
    }
    return result;
  }
}
