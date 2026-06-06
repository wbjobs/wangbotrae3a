import { System, World } from '../ecs';
import {
  PositionComponent,
  VelocityComponent,
  RenderComponent,
  EnemyComponent,
  ColliderComponent
} from '../components';

export class EnemySpawnSystem extends System {
  private canvasWidth: number;
  private spawnTimer: number = 0;
  private spawnInterval: number = 1.5;

  constructor(world: World, canvasWidth: number) {
    super(world);
    this.canvasWidth = canvasWidth;
  }

  update(deltaTime: number): void {
    this.spawnTimer += deltaTime;

    if (this.spawnTimer >= this.spawnInterval) {
      this.spawnTimer = 0;
      this.spawnEnemy();
      this.spawnInterval = Math.max(0.5, this.spawnInterval - 0.01);
    }
  }

  private spawnEnemy(): void {
    const x = Math.random() * (this.canvasWidth - 100) + 50;
    const y = -30;

    const enemy = this.world.createEntity();
    enemy.addComponent(new PositionComponent(x, y));
    enemy.addComponent(new VelocityComponent(0, 50));
    enemy.addComponent(new RenderComponent('rectangle', 30, 30, '#ff4444'));
    enemy.addComponent(new EnemyComponent(1, 100));
    enemy.addComponent(new ColliderComponent(30, 30));
  }
}
