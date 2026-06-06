import { System, World, Entity } from '../ecs';
import { PlayerComponent, VelocityComponent, PositionComponent } from '../components';

export class PlayerControlSystem extends System {
  protected requiredComponents = ['Player', 'Position', 'Velocity'];
  private keys: Set<string> = new Set();

  constructor(world: World) {
    super(world);
    this.setupInputListeners();
  }

  private setupInputListeners(): void {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
  }

  isKeyPressed(key: string): boolean {
    return this.keys.has(key.toLowerCase());
  }

  update(deltaTime: number): void {
    const entities = this.getMatchingEntities();

    for (const entity of entities) {
      if (this.world.isEntityMarkedForRemoval(entity.id)) {
        continue;
      }

      const player = entity.getComponent<PlayerComponent>('Player');
      const velocity = entity.getComponent<VelocityComponent>('Velocity');

      if (player && velocity) {
        if (!player.isAlive) {
          velocity.vx = 0;
          velocity.vy = 0;
          continue;
        }

        let vx = 0;
        let vy = 0;

        if (this.isKeyPressed('w') || this.isKeyPressed('arrowup')) {
          vy = -player.speed;
        }
        if (this.isKeyPressed('s') || this.isKeyPressed('arrowdown')) {
          vy = player.speed;
        }
        if (this.isKeyPressed('a') || this.isKeyPressed('arrowleft')) {
          vx = -player.speed;
        }
        if (this.isKeyPressed('d') || this.isKeyPressed('arrowright')) {
          vx = player.speed;
        }

        if (vx !== 0 && vy !== 0) {
          const factor = 1 / Math.sqrt(2);
          vx *= factor;
          vy *= factor;
        }

        velocity.vx = vx;
        velocity.vy = vy;
      }
    }
  }
}
