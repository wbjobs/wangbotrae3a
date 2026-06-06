export class PointCloudDecoder {
  constructor() {
    this.MAGIC_NUMBER = 0x52544F50;
    this.HEADER_SIZE_V1 = 36;
    this.HEADER_BASE_V2 = 32;
    this.POINT_STRIDE = 12;
    this.VOXEL_STRIDE = 16;
    this.REMOVED_VOXEL_STRIDE = 6;
  }

  decode(data) {
    if (data.length < 8) {
      return null;
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 0;

    const magic = view.getUint32(offset, true);
    offset += 4;

    if (magic !== this.MAGIC_NUMBER) {
      console.warn('[PointCloudDecoder] Invalid magic number');
      return null;
    }

    const version = view.getUint8(offset++);
    const type = view.getUint8(offset++);

    if (version === 3 && type === 2) {
      return this.decodeVoxelFrame(data, view, offset);
    }

    return this.decodePointFrame(data, view, offset, version, type);
  }

  decodePointFrame(data, view, offset, version, type) {
    let robotX = 0, robotY = 0, robotZ = 0;
    let qx = 0, qy = 0, qz = 0, qw = 1;
    let roll = 0, pitch = 0, yaw = 0;
    let frameId = '';
    let pointCount = 0;
    let timestamp = 0;

    if (version === 1) {
      if (data.length < this.HEADER_SIZE_V1) {
        return null;
      }
      offset += 6;
      timestamp = Number(view.getBigUint64(offset, true));
      offset += 8;
      pointCount = view.getUint32(offset, true);
      offset += 4;
      robotX = view.getFloat64(offset, true);
      offset += 8;
      robotY = view.getFloat64(offset, true);
      offset += 8;
    } else if (version === 2) {
      const frameIdLen = view.getUint8(offset++);
      if (frameIdLen > 0) {
        frameId = String.fromCharCode(...new Uint8Array(
          data.buffer, data.byteOffset + offset, frameIdLen
        ));
        offset += frameIdLen;
      }
      timestamp = Number(view.getBigUint64(offset, true));
      offset += 8;
      pointCount = view.getUint32(offset, true);
      offset += 4;
      robotX = view.getFloat64(offset, true);
      offset += 8;
      robotY = view.getFloat64(offset, true);
      offset += 8;
      robotZ = view.getFloat64(offset, true);
      offset += 8;
      qx = view.getFloat64(offset, true);
      offset += 8;
      qy = view.getFloat64(offset, true);
      offset += 8;
      qz = view.getFloat64(offset, true);
      offset += 8;
      qw = view.getFloat64(offset, true);
      offset += 8;
      roll = view.getFloat64(offset, true);
      offset += 8;
      pitch = view.getFloat64(offset, true);
      offset += 8;
      yaw = view.getFloat64(offset, true);
      offset += 8;
    } else {
      console.warn(`[PointCloudDecoder] Unsupported version: ${version}`);
      return null;
    }

    const headerSize = offset;
    const expectedSize = headerSize + pointCount * this.POINT_STRIDE;
    if (data.length < expectedSize) {
      return null;
    }

    const positions = new Float32Array(pointCount * 3);
    const colors = new Float32Array(pointCount * 3);
    const distances = new Float32Array(pointCount);

    let minDist = Infinity;
    let maxDist = -Infinity;

    for (let i = 0; i < pointCount; i++) {
      const x = view.getFloat32(offset, true);
      offset += 4;
      const y = view.getFloat32(offset, true);
      offset += 4;
      const z = view.getFloat32(offset, true);
      offset += 4;

      const idx = i * 3;
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;

      const dx = x - robotX;
      const dy = y - robotY;
      const dz = z - robotZ;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      distances[i] = distance;

      if (distance < minDist) minDist = distance;
      if (distance > maxDist) maxDist = distance;
    }

    const minRange = Math.max(0.1, minDist);
    const maxRange = Math.min(30.0, maxDist > minRange ? maxDist : minRange + 1.0);

    for (let i = 0; i < pointCount; i++) {
      const color = this.distanceToColor(distances[i], minRange, maxRange);
      const idx = i * 3;
      colors[idx] = color.r;
      colors[idx + 1] = color.g;
      colors[idx + 2] = color.b;
    }

    return {
      version,
      type,
      timestamp,
      pointCount,
      frameId,
      pose: {
        position: { x: robotX, y: robotY, z: robotZ },
        orientation: { x: qx, y: qy, z: qz, w: qw },
        roll,
        pitch,
        yaw,
      },
      positions,
      colors,
      minRange,
      maxRange,
      isVoxel: false,
    };
  }

  decodeVoxelFrame(data, view, offset) {
    let frameId = '';
    const frameIdLen = view.getUint8(offset++);
    if (frameIdLen > 0) {
      frameId = String.fromCharCode(...new Uint8Array(
        data.buffer, data.byteOffset + offset, frameIdLen
      ));
      offset += frameIdLen;
    }

    const timestamp = Number(view.getBigUint64(offset, true));
    offset += 8;

    const addedCount = view.getUint32(offset, true);
    offset += 4;

    const resolution = view.getFloat32(offset, true);
    offset += 4;

    const originX = view.getFloat32(offset, true);
    offset += 4;
    const originY = view.getFloat32(offset, true);
    offset += 4;
    const originZ = view.getFloat32(offset, true);
    offset += 4;

    const robotX = view.getFloat64(offset, true);
    offset += 8;
    const robotY = view.getFloat64(offset, true);
    offset += 8;
    const robotZ = view.getFloat64(offset, true);
    offset += 8;

    const qx = view.getFloat64(offset, true);
    offset += 8;
    const qy = view.getFloat64(offset, true);
    offset += 8;
    const qz = view.getFloat64(offset, true);
    offset += 8;
    const qw = view.getFloat64(offset, true);
    offset += 8;

    const roll = view.getFloat64(offset, true);
    offset += 8;
    const pitch = view.getFloat64(offset, true);
    offset += 8;
    const yaw = view.getFloat64(offset, true);
    offset += 8;

    const isFullUpdate = view.getUint8(offset++) === 1;
    const totalVoxels = view.getUint32(offset, true);
    offset += 4;
    const removedCount = view.getUint16(offset, true);
    offset += 2;

    const addedVoxels = [];
    let minDist = Infinity;
    let maxDist = -Infinity;

    for (let i = 0; i < addedCount; i++) {
      const cx = view.getFloat32(offset, true);
      offset += 4;
      const cy = view.getFloat32(offset, true);
      offset += 4;
      const cz = view.getFloat32(offset, true);
      offset += 4;
      const occupancy = view.getFloat32(offset, true);
      offset += 4;

      const dx = cx - robotX;
      const dy = cy - robotY;
      const dz = cz - robotZ;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

      if (distance < minDist) minDist = distance;
      if (distance > maxDist) maxDist = distance;

      addedVoxels.push({ cx, cy, cz, occupancy, distance });
    }

    const removedVoxels = [];
    for (let i = 0; i < removedCount; i++) {
      const ix = view.getInt16(offset, true);
      offset += 2;
      const iy = view.getInt16(offset, true);
      offset += 2;
      const iz = view.getInt16(offset, true);
      offset += 2;
      removedVoxels.push({ ix, iy, iz });
    }

    const minRange = Math.max(0.1, minDist === Infinity ? 0.1 : minDist);
    const maxRange = Math.min(30.0, maxDist === -Infinity ? 1.0 : maxDist);

    const positions = new Float32Array(addedCount * 3);
    const colors = new Float32Array(addedCount * 3);

    for (let i = 0; i < addedCount; i++) {
      const v = addedVoxels[i];
      positions[i * 3] = v.cx;
      positions[i * 3 + 1] = v.cy;
      positions[i * 3 + 2] = v.cz;

      const color = this.distanceToColor(v.distance, minRange, maxRange);
      colors[i * 3] = color.r * v.occupancy;
      colors[i * 3 + 1] = color.g * v.occupancy;
      colors[i * 3 + 2] = color.b * v.occupancy;
    }

    return {
      version: 3,
      type: 2,
      timestamp,
      pointCount: addedCount,
      frameId,
      pose: {
        position: { x: robotX, y: robotY, z: robotZ },
        orientation: { x: qx, y: qy, z: qz, w: qw },
        roll,
        pitch,
        yaw,
      },
      positions,
      colors,
      minRange,
      maxRange,
      isVoxel: true,
      voxelData: {
        added: addedVoxels,
        removed: removedVoxels,
        resolution,
        origin: { x: originX, y: originY, z: originZ },
        isFullUpdate,
        totalVoxels,
      },
    };
  }

  distanceToColor(distance, minDist = 0.1, maxDist = 30.0) {
    if (maxDist <= minDist) {
      maxDist = minDist + 1.0;
    }

    const normalized = Math.max(0, Math.min(1, (distance - minDist) / (maxDist - minDist)));

    if (normalized < 0.25) {
      const t = normalized / 0.25;
      return { r: 0, g: t, b: 1 };
    } else if (normalized < 0.5) {
      const t = (normalized - 0.25) / 0.25;
      return { r: 0, g: 1, b: 1 - t };
    } else if (normalized < 0.75) {
      const t = (normalized - 0.5) / 0.25;
      return { r: t, g: 1, b: 0 };
    } else {
      const t = (normalized - 0.75) / 0.25;
      return { r: 1, g: 1 - t, b: 0 };
    }
  }

  decodeTwistCommand(data) {
    if (data.length < 16) {
      return null;
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const linearX = view.getFloat64(0, true);
    const angularZ = view.getFloat64(8, true);
    return { linearX, angularZ };
  }

  encodeTwistCommand(linearX, angularZ) {
    const buffer = new ArrayBuffer(16);
    const view = new DataView(buffer);
    view.setFloat64(0, linearX, true);
    view.setFloat64(8, angularZ, true);
    return new Uint8Array(buffer);
  }
}

export const pointCloudDecoder = new PointCloudDecoder();
