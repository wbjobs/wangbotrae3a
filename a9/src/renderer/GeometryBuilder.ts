import * as THREE from 'three';
import type { GerberPrimitive, DrillHole, Point, Aperture } from '../types';

export class GeometryBuilder {
  private scale: number;

  constructor(scale: number = 1) {
    this.scale = scale;
  }

  public buildBoardShape(width: number, height: number): THREE.Shape {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(width * this.scale, 0);
    shape.lineTo(width * this.scale, height * this.scale);
    shape.lineTo(0, height * this.scale);
    shape.lineTo(0, 0);
    return shape;
  }

  public buildBoardGeometry(
    width: number,
    height: number,
    thickness: number = 1.6,
    holes: DrillHole[] = [],
  ): THREE.BufferGeometry {
    const shape = this.buildBoardShape(width, height);

    holes.forEach((hole) => {
      const holePath = new THREE.Path();
      const x = (hole.x + width / 2) * this.scale;
      const y = (hole.y + height / 2) * this.scale;
      const radius = (hole.diameter / 2) * this.scale;
      holePath.absarc(x, y, radius, 0, Math.PI * 2, true);
      shape.holes.push(holePath);
    });

    const extrudeSettings = {
      depth: thickness * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  public buildCopperGeometry(
    primitives: GerberPrimitive[],
    boardWidth: number,
    boardHeight: number,
  ): THREE.BufferGeometry[] {
    const geometries: THREE.BufferGeometry[] = [];

    primitives.forEach((primitive) => {
      switch (primitive.type) {
        case 'line':
          geometries.push(this.buildLineGeometry(primitive, boardWidth, boardHeight));
          break;
        case 'flash':
          geometries.push(this.buildFlashGeometry(primitive, boardWidth, boardHeight));
          break;
        case 'region':
          geometries.push(this.buildRegionGeometry(primitive, boardWidth, boardHeight));
          break;
        case 'arc':
          geometries.push(this.buildArcGeometry(primitive, boardWidth, boardHeight));
          break;
      }
    });

    return geometries;
  }

  public toWorld(p: Point, boardWidth: number, boardHeight: number): [number, number] {
    return [(p.x + boardWidth / 2) * this.scale, (p.y + boardHeight / 2) * this.scale];
  }

  private buildLineGeometry(
    primitive: GerberPrimitive,
    boardWidth: number,
    boardHeight: number,
  ): THREE.BufferGeometry {
    if (primitive.points.length < 2) {
      return new THREE.BufferGeometry();
    }

    const [x1, y1] = this.toWorld(primitive.points[0], boardWidth, boardHeight);
    const [x2, y2] = this.toWorld(primitive.points[1], boardWidth, boardHeight);

    const apertureSize = this.getApertureSize(primitive.aperture);

    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (length < 0.0001) {
      return this.createCircleGeometry(x1, y1, apertureSize / 2);
    }

    const shape = new THREE.Shape();
    const halfWidth = apertureSize / 2;

    const nx = -dy / length * halfWidth;
    const ny = dx / length * halfWidth;

    shape.moveTo(x1 + nx, y1 + ny);
    shape.lineTo(x2 + nx, y2 + ny);
    shape.absarc(x2, y2, halfWidth, Math.atan2(nx, ny), Math.atan2(-nx, -ny), false);
    shape.lineTo(x1 - nx, y1 - ny);
    shape.absarc(x1, y1, halfWidth, Math.atan2(-nx, -ny), Math.atan2(nx, ny), false);
    shape.lineTo(x1 + nx, y1 + ny);

    const extrudeSettings = {
      depth: 0.035 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  private buildFlashGeometry(
    primitive: GerberPrimitive,
    boardWidth: number,
    boardHeight: number,
  ): THREE.BufferGeometry {
    if (primitive.points.length < 1 || !primitive.aperture) {
      return new THREE.BufferGeometry();
    }

    const [x, y] = this.toWorld(primitive.points[0], boardWidth, boardHeight);

    const aperture = primitive.aperture;
    const size = this.getApertureSize(aperture);

    switch (aperture.type) {
      case 'circle':
        return this.createCircleGeometry(x, y, size / 2);
      case 'rectangle':
        return this.createRectangleGeometry(x, y, aperture.size as [number, number]);
      case 'obround':
        return this.createObroundGeometry(x, y, aperture.size as [number, number]);
      case 'polygon':
        return this.createPolygonGeometry(x, y, size as number);
      default:
        return this.createCircleGeometry(x, y, size / 2);
    }
  }

  private buildRegionGeometry(
    primitive: GerberPrimitive,
    boardWidth: number,
    boardHeight: number,
  ): THREE.BufferGeometry {
    if (primitive.points.length < 3) {
      return new THREE.BufferGeometry();
    }

    const shape = new THREE.Shape();
    const [fx, fy] = this.toWorld(primitive.points[0], boardWidth, boardHeight);
    shape.moveTo(fx, fy);

    for (let i = 1; i < primitive.points.length; i++) {
      const [px, py] = this.toWorld(primitive.points[i], boardWidth, boardHeight);
      shape.lineTo(px, py);
    }

    shape.lineTo(fx, fy);

    const extrudeSettings = {
      depth: 0.035 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  private computeArcAngles(
    startX: number, startY: number,
    endX: number, endY: number,
    cx: number, cy: number,
    clockwise: boolean,
    quadrantMode?: string,
  ): { startAngle: number; endAngle: number; radius: number } {
    const radius = Math.sqrt((startX - cx) * (startX - cx) + (startY - cy) * (startY - cy));

    let startAngle = Math.atan2(startY - cy, startX - cx);
    let endAngle = Math.atan2(endY - cy, endX - cx);

    if (quadrantMode === 'single') {
      if (clockwise) {
        if (endAngle >= startAngle) {
          endAngle -= Math.PI * 2;
        }
      } else {
        if (endAngle <= startAngle) {
          endAngle += Math.PI * 2;
        }
      }
    } else {
      if (clockwise) {
        while (endAngle > startAngle) {
          endAngle -= Math.PI * 2;
        }
        if (Math.abs(endAngle - startAngle) < 1e-10) {
          endAngle -= Math.PI * 2;
        }
      } else {
        while (endAngle < startAngle) {
          endAngle += Math.PI * 2;
        }
        if (Math.abs(endAngle - startAngle) < 1e-10) {
          endAngle += Math.PI * 2;
        }
      }
    }

    return { startAngle, endAngle, radius };
  }

  private buildArcGeometry(
    primitive: GerberPrimitive,
    boardWidth: number,
    boardHeight: number,
  ): THREE.BufferGeometry {
    if (primitive.points.length < 2 || !primitive.center) {
      return new THREE.BufferGeometry();
    }

    const [startX, startY] = this.toWorld(primitive.points[0], boardWidth, boardHeight);
    const [endX, endY] = this.toWorld(primitive.points[1], boardWidth, boardHeight);
    const [cx, cy] = this.toWorld(primitive.center, boardWidth, boardHeight);

    const clockwise = primitive.interpolation === 'clockwise';

    const { startAngle, endAngle, radius } = this.computeArcAngles(
      startX, startY, endX, endY, cx, cy,
      clockwise, primitive.quadrantMode,
    );

    if (radius < 1e-6) {
      return new THREE.BufferGeometry();
    }

    const arcSegments = Math.max(64, Math.ceil(Math.abs(endAngle - startAngle) / (Math.PI / 64)));
    const curve = new THREE.EllipseCurve(
      cx, cy,
      radius, radius,
      startAngle, endAngle,
      clockwise,
      0,
    );

    const arcPoints = curve.getPoints(arcSegments);

    const apertureSize = this.getApertureSize(primitive.aperture);
    const halfWidth = apertureSize / 2;

    if (halfWidth < 1e-6) {
      return new THREE.BufferGeometry();
    }

    const shape = new THREE.Shape();

    for (let i = 0; i < arcPoints.length; i++) {
      const pt = arcPoints[i];
      const angle = Math.atan2(pt.y - cy, pt.x - cx);
      const perpAngle = clockwise ? angle - Math.PI / 2 : angle + Math.PI / 2;
      const ox = Math.cos(perpAngle) * halfWidth;
      const oy = Math.sin(perpAngle) * halfWidth;

      if (i === 0) {
        shape.moveTo(pt.x + ox, pt.y + oy);
      } else {
        shape.lineTo(pt.x + ox, pt.y + oy);
      }
    }

    shape.absarc(endX, endY, halfWidth,
      Math.atan2(arcPoints[arcPoints.length - 1].y - cy, arcPoints[arcPoints.length - 1].x - cx) + (clockwise ? -Math.PI / 2 : Math.PI / 2),
      Math.atan2(endY - cy, endX - cx) + (clockwise ? Math.PI / 2 : -Math.PI / 2),
      !clockwise,
    );

    for (let i = arcPoints.length - 1; i >= 0; i--) {
      const pt = arcPoints[i];
      const angle = Math.atan2(pt.y - cy, pt.x - cx);
      const perpAngle = clockwise ? angle - Math.PI / 2 : angle + Math.PI / 2;
      const ox = Math.cos(perpAngle) * halfWidth;
      const oy = Math.sin(perpAngle) * halfWidth;

      shape.lineTo(pt.x - ox, pt.y - oy);
    }

    shape.absarc(startX, startY, halfWidth,
      Math.atan2(startY - cy, startX - cx) + (clockwise ? Math.PI / 2 : -Math.PI / 2),
      Math.atan2(arcPoints[0].y - cy, arcPoints[0].x - cx) + (clockwise ? -Math.PI / 2 : Math.PI / 2),
      clockwise,
    );

    shape.closePath();

    const extrudeSettings = {
      depth: 0.035 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  private createCircleGeometry(x: number, y: number, radius: number): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.absarc(x, y, radius, 0, Math.PI * 2, false);

    const extrudeSettings = {
      depth: 0.035 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  private createRectangleGeometry(
    x: number,
    y: number,
    size: [number, number],
  ): THREE.BufferGeometry {
    const width = size[0] * this.scale;
    const height = size[1] * this.scale;

    const shape = new THREE.Shape();
    shape.moveTo(x - width / 2, y - height / 2);
    shape.lineTo(x + width / 2, y - height / 2);
    shape.lineTo(x + width / 2, y + height / 2);
    shape.lineTo(x - width / 2, y + height / 2);
    shape.lineTo(x - width / 2, y - height / 2);

    const extrudeSettings = {
      depth: 0.035 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  private createObroundGeometry(
    x: number,
    y: number,
    size: [number, number],
  ): THREE.BufferGeometry {
    const width = size[0] * this.scale;
    const height = size[1] * this.scale;
    const radius = Math.min(width, height) / 2;

    const shape = new THREE.Shape();

    if (width >= height) {
      shape.absarc(x - width / 2 + radius, y, radius, Math.PI / 2, -Math.PI / 2, true);
      shape.absarc(x + width / 2 - radius, y, radius, -Math.PI / 2, Math.PI / 2, true);
    } else {
      shape.absarc(x, y - height / 2 + radius, radius, Math.PI, 0, true);
      shape.absarc(x, y + height / 2 - radius, radius, 0, Math.PI, true);
    }

    shape.closePath();

    const extrudeSettings = {
      depth: 0.035 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  private createPolygonGeometry(x: number, y: number, size: number): THREE.BufferGeometry {
    const radius = (size / 2) * this.scale;
    const sides = 6;

    const shape = new THREE.Shape();
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * Math.PI * 2 - Math.PI / 2;
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (i === 0) {
        shape.moveTo(px, py);
      } else {
        shape.lineTo(px, py);
      }
    }
    shape.closePath();

    const extrudeSettings = {
      depth: 0.035 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  private getApertureSize(aperture?: Aperture): number {
    if (!aperture) return 0.2;

    if (typeof aperture.size === 'number') {
      return aperture.size * this.scale;
    }

    return Math.min(aperture.size[0], aperture.size[1]) * this.scale;
  }

  public buildSilkscreenGeometry(
    primitives: GerberPrimitive[],
    boardWidth: number,
    boardHeight: number,
  ): THREE.BufferGeometry[] {
    return this.buildCopperGeometry(primitives, boardWidth, boardHeight);
  }

  public buildSolderMaskGeometry(
    width: number,
    height: number,
    thickness: number = 1.6,
  ): THREE.BufferGeometry {
    const shape = this.buildBoardShape(width, height);

    const extrudeSettings = {
      depth: 0.01 * this.scale,
      bevelEnabled: false,
    };

    return new THREE.ExtrudeGeometry(shape, extrudeSettings);
  }

  public buildHoleGeometry(hole: DrillHole, boardWidth: number, boardHeight: number): THREE.BufferGeometry {
    const radius = (hole.diameter / 2) * this.scale;

    return new THREE.CylinderGeometry(radius, radius, 1.6 * this.scale, 32);
  }
}
