import { Entity } from './Entity';
import { World } from './World';

export abstract class System {
  protected world: World;
  protected requiredComponents: string[] = [];

  constructor(world: World) {
    this.world = world;
  }

  getRequiredComponents(): string[] {
    return this.requiredComponents;
  }

  getMatchingEntities(): Entity[] {
    return this.world.getEntitiesWithComponents(this.requiredComponents);
  }

  abstract update(deltaTime: number): void;
}
