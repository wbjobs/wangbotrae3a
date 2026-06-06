import { System, World, Entity } from '../ecs';
import { EnemyComponent, VelocityComponent, PositionComponent } from '../components';

export class EnemyAISystem extends System {
  protected requiredComponents = ['Enemy', 'Position', 'Velocity'];
  private canvasHeight: number;
  private moveTimer: number = 0;
  private moveDirection: number = 1;

  constructor(world: World, canvasHeight: number) {
    super(world);
    this.canvasHeight = canvasHeight;
  }

  update(deltaTime: number): void {
    const entities = this.getMatchingEntities();

    this.moveTimer += deltaTime;
    if (this.moveTimer > 2) {
      this.moveTimer = 0;
      this.moveDirection *= -1;
    }

    for (const entity of entities) {
      if (this.world.isEntityMarkedForRemoval(entity.id)) {
        continue;
      }

      const velocity = entity.getComponent<VelocityComponent>('Velocity');
      const position = entity.getComponent<PositionComponent>('Position');

      if (velocity && position) {
        velocity.vx = 80 * this.moveDirection;
        velocity.vy = 20;

        if (position.y > this.canvasHeight + 50) {
          this.world.removeEntity(entity.id);
        }
      }
    }
  }
}
