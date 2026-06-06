import { System, World, Entity } from '../ecs';
import { SpatialHashGrid } from '../utils/SpatialHashGrid';
import { PositionComponent, ColliderComponent } from '../components';

export class SpatialHashSystem extends System {
  protected requiredComponents = ['Position', 'Collider'];
  private grid: SpatialHashGrid;

  constructor(world: World, grid: SpatialHashGrid) {
    super(world);
    this.grid = grid;
  }

  update(deltaTime: number): void {
    this.grid.clear();

    const entities = this.getMatchingEntities();

    for (const entity of entities) {
      if (this.world.isEntityMarkedForRemoval(entity.id)) {
        continue;
      }

      const position = entity.getComponent<PositionComponent>('Position');
      const collider = entity.getComponent<ColliderComponent>('Collider');

      if (position && collider && collider.isActive) {
        this.grid.insert(entity);
      }
    }
  }

  getGrid(): SpatialHashGrid {
    return this.grid;
  }

  query(entity: Entity): Entity[] {
    return this.grid.query(entity);
  }

  getStats(): { cellCount: number; entityCount: number } {
    return this.grid.getStats();
  }
}
