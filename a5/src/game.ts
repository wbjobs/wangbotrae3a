import { World } from './ecs';
import {
  PositionComponent,
  VelocityComponent,
  RenderComponent,
  PlayerComponent,
  ColliderComponent,
  EnemyComponent
} from './components';
import {
  MovementSystem,
  RenderSystem,
  PlayerControlSystem,
  EnemyAISystem,
  ShootingSystem,
  CollisionSystem,
  EnemySpawnSystem,
  SpatialHashSystem
} from './systems';
import { SpatialHashGrid } from './utils/SpatialHashGrid';

class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private world: World;
  private lastTime: number = 0;
  private score: number = 0;
  private gameOver: boolean = false;

  private playerControlSystem!: PlayerControlSystem;
  private renderSystem!: RenderSystem;
  private spatialHashSystem!: SpatialHashSystem;

  constructor() {
    this.canvas = document.getElementById('gameCanvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.world = new World();

    this.init();
  }

  private init(): void {
    this.setupSystems();
    this.createPlayer();
    this.createInitialEnemies();
    this.startGameLoop();
  }

  private setupSystems(): void {
    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;

    const cellSize = 50;
    const grid = new SpatialHashGrid(cellSize, canvasWidth, canvasHeight);
    this.spatialHashSystem = new SpatialHashSystem(this.world, grid);

    this.playerControlSystem = new PlayerControlSystem(this.world);
    const movementSystem = new MovementSystem(this.world, canvasWidth, canvasHeight);
    this.renderSystem = new RenderSystem(this.world, this.ctx);
    const enemyAISystem = new EnemyAISystem(this.world, canvasHeight);
    const shootingSystem = new ShootingSystem(this.world, this.playerControlSystem);
    const collisionSystem = new CollisionSystem(
      this.world,
      this.spatialHashSystem,
      (points: number) => this.onEnemyKilled(points),
      () => this.onPlayerHit()
    );
    const enemySpawnSystem = new EnemySpawnSystem(this.world, canvasWidth);

    this.world.addSystem(this.playerControlSystem);
    this.world.addSystem(movementSystem);
    this.world.addSystem(enemyAISystem);
    this.world.addSystem(shootingSystem);
    this.world.addSystem(enemySpawnSystem);
    this.world.addSystem(this.spatialHashSystem);
    this.world.addSystem(collisionSystem);
    this.world.addSystem(this.renderSystem);
  }

  private createPlayer(): void {
    const player = this.world.createEntity();
    player.addComponent(new PositionComponent(this.canvas.width / 2, this.canvas.height - 80));
    player.addComponent(new VelocityComponent(0, 0));
    player.addComponent(new RenderComponent('rectangle', 40, 40, '#00aaff'));
    player.addComponent(new PlayerComponent(350, 0.15, 0, true));
    player.addComponent(new ColliderComponent(30, 30));
  }

  private createInitialEnemies(): void {
    for (let i = 0; i < 5; i++) {
      const x = 100 + i * 140;
      const y = 80;

      const enemy = this.world.createEntity();
      enemy.addComponent(new PositionComponent(x, y));
      enemy.addComponent(new VelocityComponent(0, 30));
      enemy.addComponent(new RenderComponent('rectangle', 30, 30, '#ff4444'));
      enemy.addComponent(new ColliderComponent(30, 30));
      enemy.addComponent(new EnemyComponent(1, 100));
    }
  }

  private onEnemyKilled(points: number): void {
    this.score += points;
  }

  private onPlayerHit(): void {
    this.gameOver = true;
  }

  private startGameLoop(): void {
    this.lastTime = performance.now();
    requestAnimationFrame(() => this.gameLoop());
  }

  private gameLoop(): void {
    const currentTime = performance.now();
    const deltaTime = Math.min((currentTime - this.lastTime) / 1000, 0.1);
    this.lastTime = currentTime;

    if (!this.gameOver) {
      this.world.update(deltaTime);
    }

    this.render();

    requestAnimationFrame(() => this.gameLoop());
  }

  private render(): void {
    this.ctx.fillStyle = '#0f0f23';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    this.renderSystem.update(0);
    this.renderUI();

    if (this.gameOver) {
      this.renderGameOver();
    }
  }

  private renderUI(): void {
    this.ctx.fillStyle = '#00d4ff';
    this.ctx.font = 'bold 20px Arial';
    this.ctx.textAlign = 'left';
    this.ctx.fillText(`分数: ${this.score}`, 20, 35);

    this.ctx.fillStyle = '#666';
    this.ctx.font = '12px Arial';
    this.ctx.fillText(`实体数量: ${this.world.getEntityCount()}`, 20, 55);

    if (this.spatialHashSystem) {
      const stats = this.spatialHashSystem.getStats();
      this.ctx.fillStyle = '#4CAF50';
      this.ctx.fillText(`网格单元格: ${stats.cellCount}`, 20, 75);
    }
  }

  private renderGameOver(): void {
    this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    this.ctx.fillStyle = '#ff4444';
    this.ctx.font = 'bold 48px Arial';
    this.ctx.textAlign = 'center';
    this.ctx.fillText('游戏结束', this.canvas.width / 2, this.canvas.height / 2 - 40);

    this.ctx.fillStyle = '#fff';
    this.ctx.font = '24px Arial';
    this.ctx.fillText(`最终分数: ${this.score}`, this.canvas.width / 2, this.canvas.height / 2 + 10);

    this.ctx.fillStyle = '#00d4ff';
    this.ctx.font = '18px Arial';
    this.ctx.fillText('按 R 键重新开始', this.canvas.width / 2, this.canvas.height / 2 + 60);

    this.checkRestart();
  }

  private checkRestart(): void {
    if (this.playerControlSystem.isKeyPressed('r')) {
      this.restart();
    }
  }

  private restart(): void {
    this.world.clear();
    this.score = 0;
    this.gameOver = false;
    this.setupSystems();
    this.createPlayer();
    this.createInitialEnemies();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new Game();
});
