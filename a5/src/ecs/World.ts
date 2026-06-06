import { Entity } from './Entity';
import { System } from './System';
import { Component } from './Component';

export class World {
  private entities: Map<number, Entity> = new Map();
  private systems: System[] = [];
  private nextEntityId: number = 1;
  private entitiesToRemove: Set<number> = new Set();

  createEntity(): Entity {
    const entity = new Entity(this.nextEntityId++);
    this.entities.set(entity.id, entity);
    return entity;
  }

  removeEntity(entityId: number): void {
    this.entitiesToRemove.add(entityId);
  }

  removeEntityImmediate(entityId: number): void {
    this.entities.delete(entityId);
    this.entitiesToRemove.delete(entityId);
  }

  isEntityMarkedForRemoval(entityId: number): boolean {
    return this.entitiesToRemove.has(entityId);
  }

  private processRemovedEntities(): void {
    for (const entityId of this.entitiesToRemove) {
      this.entities.delete(entityId);
    }
    this.entitiesToRemove.clear();
  }

  getEntity(entityId: number): Entity | undefined {
    if (this.entitiesToRemove.has(entityId)) {
      return undefined;
    }
    return this.entities.get(entityId);
  }

  getAllEntities(): Entity[] {
    return Array.from(this.entities.values()).filter(
      entity => !this.entitiesToRemove.has(entity.id)
    );
  }

  getEntitiesWithComponents(componentTypes: string[]): Entity[] {
    return this.getAllEntities().filter(entity =>
      entity.hasComponents(componentTypes)
    );
  }

  addSystem(system: System): void {
    this.systems.push(system);
  }

  removeSystem(system: System): void {
    const index = this.systems.indexOf(system);
    if (index > -1) {
      this.systems.splice(index, 1);
    }
  }

  getAllSystems(): System[] {
    return this.systems;
  }

  update(deltaTime: number): void {
    for (const system of this.systems) {
      system.update(deltaTime);
    }
    this.processRemovedEntities();
  }

  clear(): void {
    this.entities.clear();
    this.entitiesToRemove.clear();
    this.systems = [];
    this.nextEntityId = 1;
  }

  getEntityCount(): number {
    return this.entities.size - this.entitiesToRemove.size;
  }
}
