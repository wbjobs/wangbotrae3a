import { TileType, DungeonGrid, Room } from './types';
import { BSPNode } from './BSPNode';

const MAP_WIDTH = 60;
const MAP_HEIGHT = 40;
const MIN_ROOM_SIZE = 5;
const BSP_MIN_SIZE = 8;
const MAX_SPLITS = 5;

export function generateDungeon(
  width: number = MAP_WIDTH,
  height: number = MAP_HEIGHT
): DungeonGrid {
  const tiles: TileType[][] = Array.from({ length: height }, () =>
    Array(width).fill(TileType.Wall)
  );

  const root = new BSPNode({ x: 0, y: 0, w: width, h: height });

  const queue: BSPNode[] = [root];
  let splits = 0;

  while (queue.length > 0 && splits < MAX_SPLITS) {
    const node = queue.shift()!;
    if (node.split(BSP_MIN_SIZE)) {
      queue.push(node.left!);
      queue.push(node.right!);
      splits++;
    }
  }

  root.createRooms(MIN_ROOM_SIZE);

  const rooms = root.getRooms();

  for (const room of rooms) {
    carveRoom(tiles, room);
  }

  connectRooms(tiles, root);

  const startRoom = rooms[0];
  const exitRoom = rooms[rooms.length - 1];

  tiles[exitRoom.centerY][exitRoom.centerX] = TileType.Exit;

  const visible: boolean[][] = Array.from({ length: height }, () =>
    Array(width).fill(false)
  );

  const explored: boolean[][] = Array.from({ length: height }, () =>
    Array(width).fill(false)
  );

  return {
    width,
    height,
    tiles,
    visible,
    explored,
    rooms,
    startRoom,
    exitRoom,
  };
}

function carveRoom(tiles: TileType[][], room: Room): void {
  for (let y = room.rect.y; y < room.rect.y + room.rect.h; y++) {
    for (let x = room.rect.x; x < room.rect.x + room.rect.w; x++) {
      tiles[y][x] = TileType.Floor;
    }
  }
}

function connectRooms(tiles: TileType[][], node: BSPNode): void {
  if (node.left && node.right) {
    connectRooms(tiles, node.left);
    connectRooms(tiles, node.right);

    const leftRoom = node.left.getRoom();
    const rightRoom = node.right.getRoom();

    if (leftRoom && rightRoom) {
      carveCorridor(tiles, leftRoom.centerX, leftRoom.centerY, rightRoom.centerX, rightRoom.centerY);
    }
  }
}

function carveCorridor(
  tiles: TileType[][],
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  let x = x1;
  let y = y1;

  while (x !== x2) {
    if (tiles[y][x] === TileType.Wall) {
      tiles[y][x] = TileType.Corridor;
    }
    x += x < x2 ? 1 : -1;
  }

  while (y !== y2) {
    if (tiles[y][x] === TileType.Wall) {
      tiles[y][x] = TileType.Corridor;
    }
    y += y < y2 ? 1 : -1;
  }
}
