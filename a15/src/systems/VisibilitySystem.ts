import { System, ComponentManager, SystemPhase } from '../ecs';
import { PositionComponent, VisionComponent, PlayerComponent } from '../components';
import { DungeonGrid, TileType } from '../map';

const RAY_COUNT = 720;
const STEP_SIZE = 0.2;

export class VisibilitySystem extends System {
  readonly phase = SystemPhase.Collision;
  readonly order = 50;
  private dungeon: DungeonGrid | null = null;

  setDungeon(dungeon: DungeonGrid): void {
    this.dungeon = dungeon;
  }

  update(_dt: number, componentManager: ComponentManager): void {
    if (!this.dungeon) return;

    const entities = componentManager.getEntitiesWith([
      PositionComponent.TYPE,
      VisionComponent.TYPE,
    ]);

    for (const entityId of entities) {
      const pos = componentManager.get<PositionComponent>(entityId, PositionComponent.TYPE);
      const vision = componentManager.get<VisionComponent>(entityId, VisionComponent.TYPE);
      if (!pos || !vision) continue;

      this.clearVisible();
      this.castRays(pos.x + 0.5, pos.y + 0.5, vision.radius);
    }
  }

  private clearVisible(): void {
    if (!this.dungeon) return;
    for (let y = 0; y < this.dungeon.height; y++) {
      for (let x = 0; x < this.dungeon.width; x++) {
        this.dungeon.visible[y][x] = false;
      }
    }
  }

  private castRays(originX: number, originY: number, radius: number): void {
    if (!this.dungeon) return;

    for (let i = 0; i < RAY_COUNT; i++) {
      const angle = (i / RAY_COUNT) * Math.PI * 2;
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);
      this.castSingleRay(originX, originY, dirX, dirY, radius);
    }
  }

  private castSingleRay(
    originX: number,
    originY: number,
    dirX: number,
    dirY: number,
    radius: number
  ): void {
    if (!this.dungeon) return;

    const maxDist = radius * radius;
    let x = originX;
    let y = originY;

    const dx = dirX * STEP_SIZE;
    const dy = dirY * STEP_SIZE;

    while (true) {
      const tileX = Math.floor(x);
      const tileY = Math.floor(y);

      if (tileX < 0 || tileX >= this.dungeon.width || tileY < 0 || tileY >= this.dungeon.height) {
        break;
      }

      const distSq = (x - originX) * (x - originX) + (y - originY) * (y - originY);
      if (distSq > maxDist) {
        break;
      }

      this.dungeon.visible[tileY][tileX] = true;
      this.dungeon.explored[tileY][tileX] = true;

      if (this.dungeon.tiles[tileY][tileX] === TileType.Wall) {
        break;
      }

      x += dx;
      y += dy;
    }
  }
}
