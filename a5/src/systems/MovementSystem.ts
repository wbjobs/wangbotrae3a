import { System, World, Entity } from '../ecs';
import { PositionComponent, VelocityComponent, RenderComponent } from '../components';

export class MovementSystem extends System {
  protected requiredComponents = ['Position', 'Velocity'];

  private canvasWidth: number;
  private canvasHeight: number;

  constructor(world: World, canvasWidth: number, canvasHeight: number) {
    super(world);
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
  }

  update(deltaTime: number): void {
    const entities = this.getMatchingEntities();

    for (const entity of entities) {
      if (this.world.isEntityMarkedForRemoval(entity.id)) {
        continue;
      }

      const position = entity.getComponent<PositionComponent>('Position');
      const velocity = entity.getComponent<VelocityComponent>('Velocity');

      if (position && velocity) {
        position.x += velocity.vx * deltaTime;
        position.y += velocity.vy * deltaTime;

        this.clampPosition(position, entity);
      }
    }
  }

  private clampPosition(position: PositionComponent, entity: Entity): void {
    if (entity.hasComponent('Player')) {
      const render = entity.getComponent<RenderComponent>('Render');
      if (render) {
        position.x = Math.max(render.width / 2, Math.min(this.canvasWidth - render.width / 2, position.x));
        position.y = Math.max(render.height / 2, Math.min(this.canvasHeight - render.height / 2, position.y));
      }
    }
  }
}
