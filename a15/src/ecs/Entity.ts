export class Entity {
  public readonly id: number;

  constructor(id: number) {
    this.id = id;
  }
}

let nextEntityId = 1;

export class EntityManager {
  private entities: Map<number, Entity> = new Map();

  create(): Entity {
    const id = nextEntityId++;
    const entity = new Entity(id);
    this.entities.set(id, entity);
    return entity;
  }

  get(id: number): Entity | undefined {
    return this.entities.get(id);
  }

  destroy(id: number): void {
    this.entities.delete(id);
  }

  all(): Entity[] {
    return Array.from(this.entities.values());
  }

  has(id: number): boolean {
    return this.entities.has(id);
  }

  reset(): void {
    this.entities.clear();
    nextEntityId = 1;
  }
}
