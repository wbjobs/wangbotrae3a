import { System, ComponentManager, SystemPhase } from '../ecs';
import { PositionComponent, VelocityComponent, PlayerComponent } from '../components';
import { DungeonGrid, TileType } from '../map';

export class CollisionSystem extends System {
  readonly phase = SystemPhase.Collision;
  readonly order = 0;
  private dungeon: DungeonGrid | null = null;

  setDungeon(dungeon: DungeonGrid): void {
    this.dungeon = dungeon;
  }

  update(_dt: number, componentManager: ComponentManager): void {
    if (!this.dungeon) return;

    const movableEntities = componentManager.getEntitiesWith([
      PositionComponent.TYPE,
      VelocityComponent.TYPE,
    ]);

    for (const entityId of movableEntities) {
      const pos = componentManager.get<PositionComponent>(entityId, PositionComponent.TYPE);
      const vel = componentManager.get<VelocityComponent>(entityId, VelocityComponent.TYPE);
      if (!pos || !vel) continue;

      if (vel.dx === 0 && vel.dy === 0) continue;

      const finalX = this.resolveAxis(pos.x, vel.dx, pos.y, true);
      const finalY = this.resolveAxis(pos.y, vel.dy, finalX, false);

      if (finalX !== pos.x || finalY !== pos.y) {
        pos.x = finalX;
        pos.y = finalY;

        const player = componentManager.get<PlayerComponent>(entityId, PlayerComponent.TYPE);
        if (player) {
          player.steps++;
        }
      }

      vel.dx = 0;
      vel.dy = 0;
    }
  }

  private resolveAxis(current: number, delta: number, otherAxis: number, isX: boolean): number {
    if (!this.dungeon) return current;

    const step = delta > 0 ? 1 : -1;
    let pos = current;
    const target = current + delta;

    while (pos !== target) {
      const next = pos + step;
      const checkX = isX ? next : otherAxis;
      const checkY = isX ? otherAxis : next;

      if (this.isBlocked(checkX, checkY)) {
        break;
      }
      pos = next;
    }

    return pos;
  }

  private isBlocked(x: number, y: number): boolean {
    if (!this.dungeon) return true;
    if (x < 0 || x >= this.dungeon.width || y < 0 || y >= this.dungeon.height) return true;
    return this.dungeon.tiles[y][x] === TileType.Wall;
  }
}
