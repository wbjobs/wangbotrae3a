import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GerberPrimitive, DrillHole, Layer, PCBData, Aperture } from '../types';
import { GeometryBuilder } from './GeometryBuilder';

interface CircleFlashBatch {
  radius: number;
  depth: number;
  positions: Array<{ x: number; y: number }>;
}

interface RectFlashBatch {
  width: number;
  height: number;
  depth: number;
  positions: Array<{ x: number; y: number; rotation: number }>;
}

interface HoleBatch {
  radius: number;
  depth: number;
  positions: Array<{ x: number; y: number }>;
}

export class InstancedRenderer {
  private builder: GeometryBuilder;
  private scale: number;
  private group: THREE.Group;
  private boardWidth: number;
  private boardHeight: number;

  constructor(
    scale: number,
    group: THREE.Group,
    boardWidth: number,
    boardHeight: number,
  ) {
    this.builder = new GeometryBuilder(scale);
    this.scale = scale;
    this.group = group;
    this.boardWidth = boardWidth;
    this.boardHeight = boardHeight;
  }

  public renderBoard(pcbData: PCBData): void {
    const boardGeometry = this.builder.buildBoardGeometry(
      pcbData.width,
      pcbData.height,
      1.6,
      [],
    );
    const boardMaterial = new THREE.MeshStandardMaterial({
      color: 0x1a472a,
      roughness: 0.8,
      metalness: 0.1,
    });
    const boardMesh = new THREE.Mesh(boardGeometry, boardMaterial);
    boardMesh.position.set(
      -pcbData.width * this.scale / 2,
      0,
      -pcbData.height * this.scale / 2,
    );
    boardMesh.rotation.x = -Math.PI / 2;
    boardMesh.castShadow = true;
    boardMesh.receiveShadow = true;
    this.group.add(boardMesh);
  }

  public renderHoles(holes: DrillHole[]): void {
    const batches = new Map<string, HoleBatch>();

    holes.forEach((hole) => {
      const key = hole.diameter.toFixed(4);
      if (!batches.has(key)) {
        batches.set(key, {
          radius: (hole.diameter / 2) * this.scale,
          depth: 1.6 * this.scale,
          positions: [],
        });
      }
      batches.get(key)!.positions.push({ x: hole.x, y: hole.y });
    });

    const holeMaterial = new THREE.MeshStandardMaterial({
      color: 0x111111,
      roughness: 0.5,
      metalness: 0.8,
    });

    batches.forEach((batch) => {
      if (batch.positions.length === 0) return;

      const templateGeo = new THREE.CylinderGeometry(
        batch.radius,
        batch.radius,
        batch.depth,
        16,
      );

      if (batch.positions.length === 1) {
        const mesh = new THREE.Mesh(templateGeo, holeMaterial);
        mesh.position.set(
          batch.positions[0].x * this.scale,
          0.8 * this.scale,
          batch.positions[0].y * this.scale,
        );
        this.group.add(mesh);
        return;
      }

      const instancedMesh = new THREE.InstancedMesh(templateGeo, holeMaterial, batch.positions.length);
      const matrix = new THREE.Matrix4();

      batch.positions.forEach((pos, i) => {
        matrix.makeTranslation(
          pos.x * this.scale,
          0.8 * this.scale,
          pos.y * this.scale,
        );
        instancedMesh.setMatrixAt(i, matrix);
      });

      instancedMesh.instanceMatrix.needsUpdate = true;
      instancedMesh.castShadow = true;
      this.group.add(instancedMesh);
    });
  }

  public renderLayer(layer: Layer, pcbData: PCBData): void {
    if (!layer.visible) return;

    let material: THREE.MeshStandardMaterial;
    let zOffset: number;

    switch (layer.type) {
      case 'copper':
        material = new THREE.MeshStandardMaterial({
          color: 0xffd700,
          roughness: 0.3,
          metalness: 0.9,
          transparent: layer.opacity < 1,
          opacity: layer.opacity,
        });
        zOffset = 1.6 * this.scale + 0.035;
        break;
      case 'silkscreen':
        material = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.9,
          metalness: 0,
          transparent: layer.opacity < 1,
          opacity: layer.opacity,
        });
        zOffset = 1.6 * this.scale + 0.07;
        break;
      case 'solder_mask':
        material = new THREE.MeshStandardMaterial({
          color: 0x228b22,
          roughness: 0.7,
          metalness: 0.1,
          transparent: layer.opacity < 1,
          opacity: layer.opacity,
        });
        zOffset = 1.6 * this.scale + 0.05;
        break;
      default:
        material = new THREE.MeshStandardMaterial({
          color: 0x888888,
          roughness: 0.5,
          metalness: 0.3,
        });
        zOffset = 1.6 * this.scale + 0.035;
    }

    const { circleFlashes, rectFlashes, uniqueGeometries } = this.classifyPrimitives(layer.primitives);

    this.renderCircleFlashes(circleFlashes, material, zOffset);
    this.renderRectFlashes(rectFlashes, material, zOffset);
    this.renderMergedGeometries(uniqueGeometries, material, zOffset);
  }

  private classifyPrimitives(primitives: GerberPrimitive[]): {
    circleFlashes: Map<string, CircleFlashBatch>;
    rectFlashes: Map<string, RectFlashBatch>;
    uniqueGeometries: THREE.BufferGeometry[];
  } {
    const circleFlashes = new Map<string, CircleFlashBatch>();
    const rectFlashes = new Map<string, RectFlashBatch>();
    const uniqueGeometries: THREE.BufferGeometry[] = [];

    primitives.forEach((primitive) => {
      if (primitive.type === 'flash' && primitive.aperture) {
        const apt = primitive.aperture;
        const pos = primitive.points[0];
        const [wx, wy] = this.builder.toWorld(pos, this.boardWidth, this.boardHeight);

        if (apt.type === 'circle' && typeof apt.size === 'number') {
          const key = `c_${apt.size.toFixed(6)}`;
          if (!circleFlashes.has(key)) {
            circleFlashes.set(key, {
              radius: (apt.size / 2) * this.scale,
              depth: 0.035 * this.scale,
              positions: [],
            });
          }
          circleFlashes.get(key)!.positions.push({ x: wx, y: wy });
        } else if (apt.type === 'rectangle' && Array.isArray(apt.size)) {
          const key = `r_${apt.size[0].toFixed(6)}_${apt.size[1].toFixed(6)}`;
          if (!rectFlashes.has(key)) {
            rectFlashes.set(key, {
              width: apt.size[0] * this.scale,
              height: apt.size[1] * this.scale,
              depth: 0.035 * this.scale,
              positions: [],
            });
          }
          rectFlashes.get(key)!.positions.push({
            x: wx,
            y: wy,
            rotation: apt.rotation || 0,
          });
        } else {
          const geo = this.builder.buildCopperGeometry(
            [primitive],
            this.boardWidth,
            this.boardHeight,
          );
          uniqueGeometries.push(...geo);
        }
      } else {
        const geo = this.builder.buildCopperGeometry(
          [primitive],
          this.boardWidth,
          this.boardHeight,
        );
        uniqueGeometries.push(...geo);
      }
    });

    return { circleFlashes, rectFlashes, uniqueGeometries };
  }

  private renderCircleFlashes(
    batches: Map<string, CircleFlashBatch>,
    material: THREE.MeshStandardMaterial,
    zOffset: number,
  ): void {
    batches.forEach((batch) => {
      if (batch.positions.length === 0) return;

      const templateGeo = new THREE.CylinderGeometry(
        batch.radius,
        batch.radius,
        batch.depth,
        16,
      );

      if (batch.positions.length === 1) {
        const mesh = new THREE.Mesh(templateGeo, material);
        mesh.position.set(batch.positions[0].x, zOffset, batch.positions[0].y);
        mesh.rotation.x = Math.PI / 2;
        this.group.add(mesh);
        return;
      }

      const instancedMesh = new THREE.InstancedMesh(templateGeo, material, batch.positions.length);
      const matrix = new THREE.Matrix4();
      const rotation = new THREE.Matrix4();
      const translation = new THREE.Matrix4();

      batch.positions.forEach((pos, i) => {
        translation.makeTranslation(pos.x, zOffset, pos.y);
        rotation.makeRotationX(Math.PI / 2);
        matrix.multiplyMatrices(translation, rotation);
        instancedMesh.setMatrixAt(i, matrix);
      });

      instancedMesh.instanceMatrix.needsUpdate = true;
      this.group.add(instancedMesh);
    });
  }

  private renderRectFlashes(
    batches: Map<string, RectFlashBatch>,
    material: THREE.MeshStandardMaterial,
    zOffset: number,
  ): void {
    batches.forEach((batch) => {
      if (batch.positions.length === 0) return;

      const templateGeo = new THREE.BoxGeometry(batch.width, batch.depth, batch.height);

      if (batch.positions.length === 1) {
        const mesh = new THREE.Mesh(templateGeo, material);
        mesh.position.set(batch.positions[0].x, zOffset, batch.positions[0].y);
        if (batch.positions[0].rotation) {
          mesh.rotation.z = batch.positions[0].rotation;
        }
        this.group.add(mesh);
        return;
      }

      const instancedMesh = new THREE.InstancedMesh(templateGeo, material, batch.positions.length);
      const matrix = new THREE.Matrix4();
      const rotZ = new THREE.Matrix4();
      const rotX = new THREE.Matrix4();
      const translation = new THREE.Matrix4();
      const temp = new THREE.Matrix4();

      batch.positions.forEach((pos, i) => {
        translation.makeTranslation(pos.x, zOffset, pos.y);
        rotX.makeRotationX(-Math.PI / 2);
        if (pos.rotation) {
          rotZ.makeRotationZ(pos.rotation);
          temp.multiplyMatrices(rotX, rotZ);
        } else {
          temp.copy(rotX);
        }
        matrix.multiplyMatrices(translation, temp);
        instancedMesh.setMatrixAt(i, matrix);
      });

      instancedMesh.instanceMatrix.needsUpdate = true;
      this.group.add(instancedMesh);
    });
  }

  private renderMergedGeometries(
    geometries: THREE.BufferGeometry[],
    material: THREE.MeshStandardMaterial,
    zOffset: number,
  ): void {
    const validGeos = geometries.filter((g) => {
      const pos = g.getAttribute('position');
      return pos && pos.count > 0;
    });

    if (validGeos.length === 0) return;

    const applyTransform = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
      const transformed = geo.clone();
      const pos = transformed.getAttribute('position') as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;

      for (let i = 0; i < pos.count; i++) {
        const x = arr[i * 3];
        const y = arr[i * 3 + 1];
        const z = arr[i * 3 + 2];
        arr[i * 3] = x;
        arr[i * 3 + 1] = z;
        arr[i * 3 + 2] = y;
      }

      pos.needsUpdate = true;
      transformed.computeVertexNormals();

      const offsetPos = transformed.getAttribute('position') as THREE.BufferAttribute;
      const offsetArr = offsetPos.array as Float32Array;
      for (let i = 0; i < offsetPos.count; i++) {
        offsetArr[i * 3 + 1] += zOffset;
      }
      offsetPos.needsUpdate = true;

      return transformed;
    };

    if (validGeos.length === 1) {
      const mesh = new THREE.Mesh(applyTransform(validGeos[0]), material);
      this.group.add(mesh);
      return;
    }

    const transformedGeos = validGeos.map(applyTransform);
    const merged = mergeGeometries(transformedGeos, false);

    if (merged) {
      const mesh = new THREE.Mesh(merged, material);
      this.group.add(mesh);
    }

    transformedGeos.forEach((g) => g.dispose());
  }
}
