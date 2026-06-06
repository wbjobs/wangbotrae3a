import { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export function PointCloud({ frame, maxPoints = 50000 }) {
  const pointsRef = useRef();
  const geometryRef = useRef();
  const transformedPositions = useRef();

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(maxPoints * 3);
    const colors = new Float32Array(maxPoints * 3);

    transformedPositions.current = new Float32Array(maxPoints * 3);

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setDrawRange(0, 0);

    return geo;
  }, [maxPoints]);

  useEffect(() => {
    if (!frame || !geometry) return;

    const positions = geometry.attributes.position.array;
    const colors = geometry.attributes.color.array;
    const srcPositions = frame.positions;
    const pointCount = Math.min(frame.pointCount, maxPoints);

    const dst = transformedPositions.current;
    for (let i = 0; i < pointCount; i++) {
      const srcIdx = i * 3;
      const dstIdx = i * 3;

      const rosX = srcPositions[srcIdx];
      const rosY = srcPositions[srcIdx + 1];
      const rosZ = srcPositions[srcIdx + 2];

      dst[dstIdx] = -rosY;
      dst[dstIdx + 1] = rosZ;
      dst[dstIdx + 2] = -rosX;
    }

    positions.set(dst.slice(0, pointCount * 3));
    colors.set(frame.colors.slice(0, pointCount * 3));

    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    geometry.setDrawRange(0, pointCount);
    geometry.computeBoundingSphere();
  }, [frame, geometry, maxPoints]);

  useFrame((state) => {
    if (pointsRef.current) {
      pointsRef.current.rotation.y += 0;
    }
  });

  return (
    <points ref={pointsRef} geometry={geometry}>
      <pointsMaterial
        size={0.05}
        vertexColors
        sizeAttenuation
        transparent
        opacity={0.9}
      />
    </points>
  );
}
