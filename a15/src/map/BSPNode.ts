import { Rect, Room } from './types';

export class BSPNode {
  rect: Rect;
  left: BSPNode | null = null;
  right: BSPNode | null = null;
  room: Room | null = null;

  constructor(rect: Rect) {
    this.rect = rect;
  }

  split(minSize: number): boolean {
    if (this.left || this.right) return false;

    const splitH = Math.random() > 0.5;
    const max = (splitH ? this.rect.h : this.rect.w) - minSize;

    if (max <= minSize) return false;

    const split = Math.floor(Math.random() * (max - minSize)) + minSize;

    if (splitH) {
      this.left = new BSPNode({
        x: this.rect.x,
        y: this.rect.y,
        w: this.rect.w,
        h: split,
      });
      this.right = new BSPNode({
        x: this.rect.x,
        y: this.rect.y + split,
        w: this.rect.w,
        h: this.rect.h - split,
      });
    } else {
      this.left = new BSPNode({
        x: this.rect.x,
        y: this.rect.y,
        w: split,
        h: this.rect.h,
      });
      this.right = new BSPNode({
        x: this.rect.x + split,
        y: this.rect.y,
        w: this.rect.w - split,
        h: this.rect.h,
      });
    }

    return true;
  }

  createRooms(minRoomSize: number): void {
    if (this.left && this.right) {
      this.left.createRooms(minRoomSize);
      this.right.createRooms(minRoomSize);
    } else {
      const roomW = Math.floor(
        Math.random() * (this.rect.w - minRoomSize - 2) + minRoomSize
      );
      const roomH = Math.floor(
        Math.random() * (this.rect.h - minRoomSize - 2) + minRoomSize
      );
      const roomX = Math.floor(
        Math.random() * (this.rect.w - roomW - 2) + this.rect.x + 1
      );
      const roomY = Math.floor(
        Math.random() * (this.rect.h - roomH - 2) + this.rect.y + 1
      );

      this.room = {
        rect: { x: roomX, y: roomY, w: roomW, h: roomH },
        centerX: Math.floor(roomX + roomW / 2),
        centerY: Math.floor(roomY + roomH / 2),
      };
    }
  }

  getRoom(): Room | null {
    if (this.room) return this.room;

    const leftRoom = this.left?.getRoom();
    const rightRoom = this.right?.getRoom();

    if (!leftRoom) return rightRoom;
    if (!rightRoom) return leftRoom;

    return Math.random() > 0.5 ? leftRoom : rightRoom;
  }

  getRooms(): Room[] {
    if (this.room) return [this.room];
    const rooms: Room[] = [];
    if (this.left) rooms.push(...this.left.getRooms());
    if (this.right) rooms.push(...this.right.getRooms());
    return rooms;
  }
}
