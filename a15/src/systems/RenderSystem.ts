import { System, ComponentManager, SystemPhase } from '../ecs';
import { PositionComponent, RenderableComponent, PlayerComponent } from '../components';
import { DungeonGrid, TileType } from '../map';

const TILE_SIZE = 16;

const TILE_STYLES: Record<number, { bg: string; glyph: string; color: string }> = {
  [TileType.Wall]: { bg: '#28283e', glyph: '#', color: '#4a4a6e' },
  [TileType.Floor]: { bg: '#1e2e1e', glyph: '.', color: '#3a5a3a' },
  [TileType.Corridor]: { bg: '#2e1e1e', glyph: '.', color: '#5a4a3a' },
  [TileType.Exit]: { bg: '#1e3e1e', glyph: '>', color: '#4aea4a' },
};

function dimColor(hex: string, factor: number = 0.25): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  const dimR = Math.floor(r * factor);
  const dimG = Math.floor(g * factor);
  const dimB = Math.floor(b * factor);

  return `#${dimR.toString(16).padStart(2, '0')}${dimG.toString(16).padStart(2, '0')}${dimB.toString(16).padStart(2, '0')}`;
}

export class RenderSystem extends System {
  readonly phase = SystemPhase.Render;
  readonly order = 0;
  private dungeon: DungeonGrid | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private canvasWidth: number = 0;
  private canvasHeight: number = 0;
  private needsRender: boolean = true;

  setDungeon(dungeon: DungeonGrid): void {
    this.dungeon = dungeon;
    this.needsRender = true;
  }

  setContext(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    this.ctx = ctx;
    this.canvasWidth = width;
    this.canvasHeight = height;
    this.needsRender = true;
  }

  markDirty(): void {
    this.needsRender = true;
  }

  update(_dt: number, componentManager: ComponentManager): void {
    if (!this.ctx || !this.dungeon || !this.needsRender) return;

    const ctx = this.ctx;
    const dungeon = this.dungeon;

    const playerEntities = componentManager.getEntitiesWith([
      PositionComponent.TYPE,
      PlayerComponent.TYPE,
    ]);

    let playerX = 0;
    let playerY = 0;
    if (playerEntities.length > 0) {
      const pos = componentManager.get<PositionComponent>(playerEntities[0], PositionComponent.TYPE);
      if (pos) {
        playerX = pos.x;
        playerY = pos.y;
      }
    }

    const viewCols = Math.ceil(this.canvasWidth / TILE_SIZE) + 1;
    const viewRows = Math.ceil(this.canvasHeight / TILE_SIZE) + 1;

    const camX = Math.max(0, Math.min(playerX - Math.floor(viewCols / 2), dungeon.width - viewCols));
    const camY = Math.max(0, Math.min(playerY - Math.floor(viewRows / 2), dungeon.height - viewRows));

    ctx.fillStyle = '#050508';
    ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);

    ctx.font = `bold ${TILE_SIZE - 2}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let row = 0; row < viewRows; row++) {
      for (let col = 0; col < viewCols; col++) {
        const mapX = camX + col;
        const mapY = camY + row;

        if (mapX < 0 || mapX >= dungeon.width || mapY < 0 || mapY >= dungeon.height) continue;

        const visible = dungeon.visible[mapY][mapX];
        const explored = dungeon.explored[mapY][mapX];

        const screenX = col * TILE_SIZE;
        const screenY = row * TILE_SIZE;

        if (!visible && !explored) {
          ctx.fillStyle = '#050508';
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          continue;
        }

        const tile = dungeon.tiles[mapY][mapX];
        const style = TILE_STYLES[tile];
        if (!style) continue;

        if (visible) {
          ctx.fillStyle = style.bg;
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = style.color;
          ctx.fillText(style.glyph, screenX + TILE_SIZE / 2, screenY + TILE_SIZE / 2);
        } else if (explored) {
          const dimBg = dimColor(style.bg, 0.35);
          const dimGlyph = dimColor(style.color, 0.3);
          ctx.fillStyle = dimBg;
          ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = dimGlyph;
          ctx.fillText(style.glyph, screenX + TILE_SIZE / 2, screenY + TILE_SIZE / 2);
        }
      }
    }

    const renderableEntities = componentManager.getEntitiesWith([
      PositionComponent.TYPE,
      RenderableComponent.TYPE,
    ]);

    for (const entityId of renderableEntities) {
      const pos = componentManager.get<PositionComponent>(entityId, PositionComponent.TYPE);
      const renderable = componentManager.get<RenderableComponent>(entityId, RenderableComponent.TYPE);
      const isPlayer = componentManager.has(entityId, PlayerComponent.TYPE);
      if (!pos || !renderable) continue;

      const screenCol = pos.x - camX;
      const screenRow = pos.y - camY;

      if (screenCol < 0 || screenCol >= viewCols || screenRow < 0 || screenRow >= viewRows) continue;

      const mapX = camX + screenCol;
      const mapY = camY + screenRow;

      const visible = dungeon.visible[mapY]?.[mapX] ?? false;
      const explored = dungeon.explored[mapY]?.[mapX] ?? false;

      if (!visible && !isPlayer) {
        continue;
      }

      const screenX = screenCol * TILE_SIZE;
      const screenY = screenRow * TILE_SIZE;

      if (mapX >= 0 && mapX < dungeon.width && mapY >= 0 && mapY < dungeon.height) {
        const underTile = dungeon.tiles[mapY][mapX];
        const underStyle = TILE_STYLES[underTile];
        if (underStyle) {
          if (visible) {
            ctx.fillStyle = underStyle.bg;
            ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          } else if (explored && isPlayer) {
            const dimBg = dimColor(underStyle.bg, 0.35);
            ctx.fillStyle = dimBg;
            ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
          }
        }
      }

      if (visible) {
        ctx.fillStyle = renderable.color;
      } else if (explored && isPlayer) {
        ctx.fillStyle = dimColor(renderable.color, 0.5);
      } else {
        continue;
      }

      ctx.font = `bold ${TILE_SIZE - 2}px monospace`;
      ctx.fillText(renderable.glyph, screenX + TILE_SIZE / 2, screenY + TILE_SIZE / 2);
    }

    this.needsRender = false;
  }
}
