export enum TileType {
  Wall = 0,
  Floor = 1,
  Corridor = 2,
  Exit = 3,
}

export enum TileVisibility {
  Hidden = 0,
  Explored = 1,
  Visible = 2,
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Room {
  rect: Rect;
  centerX: number;
  centerY: number;
}

export interface DungeonGrid {
  width: number;
  height: number;
  tiles: TileType[][];
  visible: boolean[][];
  explored: boolean[][];
  rooms: Room[];
  startRoom: Room;
  exitRoom: Room;
}
