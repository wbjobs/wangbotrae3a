import { EntityManager, ComponentManager, SystemManager } from '../ecs';
import { PositionComponent, RenderableComponent, PlayerComponent, CollidableComponent, VelocityComponent, VisionComponent } from '../components';
import { InputSystem, MovementSystem, CollisionSystem, VisibilitySystem, RenderSystem, enqueueDirection } from '../systems';
import { generateDungeon, DungeonGrid, TileType } from '../map';

export interface GameState {
  playerX: number;
  playerY: number;
  floor: number;
  steps: number;
}

export class Game {
  private entityManager: EntityManager;
  private componentManager: ComponentManager;
  private systemManager: SystemManager;
  private inputSystem: InputSystem;
  private movementSystem: MovementSystem;
  private collisionSystem: CollisionSystem;
  private visibilitySystem: VisibilitySystem;
  private renderSystem: RenderSystem;
  private dungeon: DungeonGrid | null = null;
  private playerEntityId: number = -1;
  private onStateChange: ((state: GameState) => void) | null = null;
  private running: boolean = false;
  private lastTime: number = 0;
  private animFrameId: number = 0;

  constructor() {
    this.entityManager = new EntityManager();
    this.componentManager = new ComponentManager();
    this.systemManager = new SystemManager(this.componentManager);

    this.inputSystem = new InputSystem();
    this.movementSystem = new MovementSystem();
    this.collisionSystem = new CollisionSystem();
    this.visibilitySystem = new VisibilitySystem();
    this.renderSystem = new RenderSystem();

    this.systemManager.register(this.inputSystem);
    this.systemManager.register(this.movementSystem);
    this.systemManager.register(this.collisionSystem);
    this.systemManager.register(this.visibilitySystem);
    this.systemManager.register(this.renderSystem);
  }

  init(canvas: HTMLCanvasElement): void {
    this.generateNewFloor();

    const ctx = canvas.getContext('2d');
    if (ctx) {
      this.renderSystem.setContext(ctx, canvas.width, canvas.height);
    }

    this.setupKeyboard();

    const order = this.systemManager.getExecutionOrder();
    console.log('[Game] System execution order:', order);
  }

  setOnStateChange(callback: (state: GameState) => void): void {
    this.onStateChange = callback;
  }

  private generateNewFloor(): void {
    this.dungeon = generateDungeon();

    this.collisionSystem.setDungeon(this.dungeon);
    this.visibilitySystem.setDungeon(this.dungeon);
    this.renderSystem.setDungeon(this.dungeon);

    if (this.playerEntityId > 0) {
      this.componentManager.removeAll(this.playerEntityId);
      this.entityManager.destroy(this.playerEntityId);
    }

    const player = this.entityManager.create();
    this.playerEntityId = player.id;

    this.componentManager.add(player.id, new PositionComponent(
      this.dungeon.startRoom.centerX,
      this.dungeon.startRoom.centerY
    ));
    this.componentManager.add(player.id, new RenderableComponent('@', '#c8a84e'));
    this.componentManager.add(player.id, new PlayerComponent());
    this.componentManager.add(player.id, new CollidableComponent(true));
    this.componentManager.add(player.id, new VelocityComponent(0, 0));
    this.componentManager.add(player.id, new VisionComponent(8));

    this.emitState();
    this.renderSystem.markDirty();
  }

  private setupKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      switch (e.key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
          e.preventDefault();
          enqueueDirection({ dx: 0, dy: -1 });
          this.renderSystem.markDirty();
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault();
          enqueueDirection({ dx: 0, dy: 1 });
          this.renderSystem.markDirty();
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          e.preventDefault();
          enqueueDirection({ dx: -1, dy: 0 });
          this.renderSystem.markDirty();
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          e.preventDefault();
          enqueueDirection({ dx: 1, dy: 0 });
          this.renderSystem.markDirty();
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          this.generateNewFloor();
          break;
      }
    });
  }

  start(): void {
    this.running = true;
    this.lastTime = performance.now();
    this.loop();
  }

  stop(): void {
    this.running = false;
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
    }
  }

  private loop = (): void => {
    if (!this.running) return;

    const now = performance.now();
    const dt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    this.systemManager.update(dt);

    this.checkExit();
    this.emitState();

    this.animFrameId = requestAnimationFrame(this.loop);
  };

  private checkExit(): void {
    if (!this.dungeon) return;

    const pos = this.componentManager.get<PositionComponent>(this.playerEntityId, PositionComponent.TYPE);
    if (!pos) return;

    if (this.dungeon.tiles[pos.y][pos.x] === TileType.Exit) {
      const player = this.componentManager.get<PlayerComponent>(this.playerEntityId, PlayerComponent.TYPE);
      const currentFloor = player ? player.floor + 1 : 1;

      this.generateNewFloor();

      const newPlayer = this.componentManager.get<PlayerComponent>(this.playerEntityId, PlayerComponent.TYPE);
      if (newPlayer) {
        newPlayer.floor = currentFloor;
      }

      this.emitState();
    }
  }

  private emitState(): void {
    if (!this.onStateChange) return;

    const pos = this.componentManager.get<PositionComponent>(this.playerEntityId, PositionComponent.TYPE);
    const player = this.componentManager.get<PlayerComponent>(this.playerEntityId, PlayerComponent.TYPE);

    this.onStateChange({
      playerX: pos?.x ?? 0,
      playerY: pos?.y ?? 0,
      floor: player?.floor ?? 1,
      steps: player?.steps ?? 0,
    });
  }

  resize(canvas: HTMLCanvasElement): void {
    const container = canvas.parentElement;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      this.renderSystem.setContext(ctx, canvas.width, canvas.height);
    }
    this.renderSystem.markDirty();
  }

  updateCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    this.renderSystem.setContext(ctx, width, height);
    this.renderSystem.markDirty();
  }
}
