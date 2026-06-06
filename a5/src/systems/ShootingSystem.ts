import { System, World } from '../ecs';
import {
  PlayerComponent,
  PositionComponent,
  VelocityComponent,
  RenderComponent,
  BulletComponent,
  ColliderComponent
} from '../components';
import { PlayerControlSystem } from './PlayerControlSystem';

export class ShootingSystem extends System {
  protected requiredComponents = ['Player', 'Position'];
  private playerControlSystem: PlayerControlSystem;
  private gameTime: number = 0;

  constructor(world: World, playerControlSystem: PlayerControlSystem) {
    super(world);
    this.playerControlSystem = playerControlSystem;
  }

  update(deltaTime: number): void {
    this.gameTime += deltaTime;
    const entities = this.getMatchingEntities();

    for (const entity of entities) {
      if (this.world.isEntityMarkedForRemoval(entity.id)) {
        continue;
      }

      const player = entity.getComponent<PlayerComponent>('Player');
      const position = entity.getComponent<PositionComponent>('Position');

      if (player && position && player.isAlive) {
        if (this.playerControlSystem.isKeyPressed(' ') &&
            this.gameTime - player.lastShootTime >= player.shootCooldown) {
          this.createBullet(position.x, position.y);
          player.lastShootTime = this.gameTime;
        }
      }
    }
  }

  private createBullet(x: number, y: number): void {
    const bullet = this.world.createEntity();
    bullet.addComponent(new PositionComponent(x, y - 20));
    bullet.addComponent(new VelocityComponent(0, -500));
    bullet.addComponent(new RenderComponent('rectangle', 6, 12, '#ffdd00'));
    bullet.addComponent(new BulletComponent(1, 'player'));
    bullet.addComponent(new ColliderComponent(6, 12));
  }
}
