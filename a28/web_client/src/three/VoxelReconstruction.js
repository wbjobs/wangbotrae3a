import { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const MAX_VOXELS = 100000;

export function VoxelReconstruction({ frame }) {
  const meshRef = useRef();
  const voxelMapRef = useRef(new Map());
  const dummyRef = useRef(new THREE.Object3D());
  const countRef = useRef(0);
  const colorArrayRef = useRef(null);

  const geometry = useMemo(() => {
    return new THREE.BoxGeometry(1, 1, 1);
  }, []);

  const material = useMemo(() => {
    return new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
    });
  }, []);

  useEffect(() => {
    if (!frame || !frame.isVoxel || !frame.voxelData) return;

    const { voxelData, pose } = frame;
    const mesh = meshRef.current;
    if (!mesh) return;

    const dummy = dummyRef.current;

    if (voxelData.isFullUpdate) {
      voxelMapRef.current.clear();
      countRef.current = 0;
    }

    if (voxelData.removed && voxelData.removed.length > 0) {
      const resolution = voxelData.resolution;
      for (const rv of voxelData.removed) {
        const key = `${rv.ix},${rv.iy},${rv.iz}`;
        const existingIdx = voxelMapRef.current.get(key);
        if (existingIdx !== undefined) {
          voxelMapRef.current.delete(key);
          countRef.current--;
          for (const [k, v] of voxelMapRef.current) {
            if (v > existingIdx) {
              voxelMapRef.current.set(k, v - 1);
            }
          }
        }
      }
    }

    if (voxelData.added && voxelData.added.length > 0) {
      for (const voxel of voxelData.added) {
        const key = `${voxel.cx.toFixed(4)},${voxel.cy.toFixed(4)},${voxel.cz.toFixed(4)}`;

        if (voxelMapRef.current.has(key)) {
          const idx = voxelMapRef.current.get(key);
          const rosX = voxel.cx;
          const rosY = voxel.cy;
          const rosZ = voxel.cz;

          dummy.position.set(-rosY, rosZ, -rosX);
          dummy.scale.set(voxelData.resolution, voxelData.resolution, voxelData.resolution);
          dummy.updateMatrix();
          mesh.setMatrixAt(idx, dummy.matrix);

          if (colorArrayRef.current) {
            const occupancy = voxel.occupancy;
            const r = occupancy * 0.2;
            const g = occupancy * 0.8;
            const b = occupancy * 0.3;
            colorArrayRef.current[idx * 3] = r;
            colorArrayRef.current[idx * 3 + 1] = g;
            colorArrayRef.current[idx * 3 + 2] = b;
          }
        } else {
          const idx = countRef.current;
          if (idx >= MAX_VOXELS) continue;

          const rosX = voxel.cx;
          const rosY = voxel.cy;
          const rosZ = voxel.cz;

          dummy.position.set(-rosY, rosZ, -rosX);
          dummy.scale.set(voxelData.resolution, voxelData.resolution, voxelData.resolution);
          dummy.updateMatrix();
          mesh.setMatrixAt(idx, dummy.matrix);

          if (colorArrayRef.current) {
            const occupancy = voxel.occupancy;
            const r = occupancy * 0.2;
            const g = occupancy * 0.8;
            const b = occupancy * 0.3;
            colorArrayRef.current[idx * 3] = r;
            colorArrayRef.current[idx * 3 + 1] = g;
            colorArrayRef.current[idx * 3 + 2] = b;
          }

          voxelMapRef.current.set(key, idx);
          countRef.current++;
        }
      }
    }

    mesh.count = countRef.current;
    mesh.instanceMatrix.needsUpdate = true;

    if (colorArrayRef.current) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(colorArrayRef.current.buffer, 0, countRef.current * 3),
        3
      );
      mesh.instanceColor.needsUpdate = true;
    }
  }, [frame]);

  useEffect(() => {
    colorArrayRef.current = new Float32Array(MAX_VOXELS * 3);
    for (let i = 0; i < MAX_VOXELS; i++) {
      colorArrayRef.current[i * 3] = 0.2;
      colorArrayRef.current[i * 3 + 1] = 0.8;
      colorArrayRef.current[i * 3 + 2] = 0.3;
    }
  }, []);

  useFrame(() => {
    if (meshRef.current && countRef.current > 0) {
      meshRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, MAX_VOXELS]}
      frustumCulled={false}
      count={0}
    />
  );
}
