import { Entity } from '../ecs';
import { PositionComponent, ColliderComponent } from '../components';

interface GridCell {
  entities: Set<Entity>;
}

export class SpatialHashGrid {
  private cellSize: number;
  private width: number;
  private height: number;
  private cols: number;
  private rows: number;
  private grid: Map<string, GridCell> = new Map();
  private entityToCells: Map<Entity, Set<string>> = new Map();

  constructor(cellSize: number, width: number, height: number) {
    this.cellSize = cellSize;
    this.width = width;
    this.height = height;
    this.cols = Math.ceil(width / cellSize);
    this.rows = Math.ceil(height / cellSize);
  }

  private getCellKey(col: number, row: number): string {
    return `${col},${row}`;
  }

  private getOrCreateCell(key: string): GridCell {
    let cell = this.grid.get(key);
    if (!cell) {
      cell = { entities: new Set() };
      this.grid.set(key, cell);
    }
    return cell;
  }

  clear(): void {
    this.grid.clear();
    this.entityToCells.clear();
  }

  insert(entity: Entity): void {
    const position = entity.getComponent<PositionComponent>('Position');
    const collider = entity.getComponent<ColliderComponent>('Collider');

    if (!position || !collider) return;

    if (this.entityToCells.has(entity)) {
      this.remove(entity);
    }

    const minCol = Math.max(0, Math.floor((position.x - collider.width / 2) / this.cellSize));
    const maxCol = Math.min(this.cols - 1, Math.floor((position.x + collider.width / 2) / this.cellSize));
    const minRow = Math.max(0, Math.floor((position.y - collider.height / 2) / this.cellSize));
    const maxRow = Math.min(this.rows - 1, Math.floor((position.y + collider.height / 2) / this.cellSize));

    const cells = new Set<string>();

    for (let col = minCol; col <= maxCol; col++) {
      for (let row = minRow; row <= maxRow; row++) {
        const key = this.getCellKey(col, row);
        const cell = this.getOrCreateCell(key);
        cell.entities.add(entity);
        cells.add(key);
      }
    }

    this.entityToCells.set(entity, cells);
  }

  remove(entity: Entity): void {
    const cells = this.entityToCells.get(entity);
    if (!cells) return;

    for (const key of cells) {
      const cell = this.grid.get(key);
      if (cell) {
        cell.entities.delete(entity);
        if (cell.entities.size === 0) {
          this.grid.delete(key);
        }
      }
    }

    this.entityToCells.delete(entity);
  }

  query(entity: Entity): Entity[] {
    const position = entity.getComponent<PositionComponent>('Position');
    const collider = entity.getComponent<ColliderComponent>('Collider');

    if (!position || !collider) return [];

    const minCol = Math.max(0, Math.floor((position.x - collider.width / 2) / this.cellSize));
    const maxCol = Math.min(this.cols - 1, Math.floor((position.x + collider.width / 2) / this.cellSize));
    const minRow = Math.max(0, Math.floor((position.y - collider.height / 2) / this.cellSize));
    const maxRow = Math.min(this.rows - 1, Math.floor((position.y + collider.height / 2) / this.cellSize));

    const candidates = new Set<Entity>();

    for (let col = minCol; col <= maxCol; col++) {
      for (let row = minRow; row <= maxRow; row++) {
        const key = this.getCellKey(col, row);
        const cell = this.grid.get(key);
        if (cell) {
          for (const e of cell.entities) {
            if (e !== entity) {
              candidates.add(e);
            }
          }
        }
      }
    }

    return Array.from(candidates);
  }

  getCellSize(): number {
    return this.cellSize;
  }

  getStats(): { cellCount: number; entityCount: number } {
    return {
      cellCount: this.grid.size,
      entityCount: this.entityToCells.size
    };
  }
}
