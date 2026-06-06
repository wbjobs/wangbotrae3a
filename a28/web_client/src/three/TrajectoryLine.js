import { useMemo, useEffect, useRef } from 'react';
import * as THREE from 'three';

export function TrajectoryLine({ points, maxPoints = 1000 }) {
  const lineRef = useRef();

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(maxPoints * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setDrawRange(0, 0);
    return geo;
  }, [maxPoints]);

  useEffect(() => {
    if (!geometry || points.length === 0) return;

    const positions = geometry.attributes.position.array;
    const count = Math.min(points.length, maxPoints);

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      positions[idx] = -points[i].y;
      positions[idx + 1] = 0.01;
      positions[idx + 2] = -points[i].x;
    }

    geometry.attributes.position.needsUpdate = true;
    geometry.setDrawRange(0, count);
    geometry.computeBoundingSphere();
  }, [points, geometry, maxPoints]);

  return (
    <line ref={lineRef} geometry={geometry}>
      <lineBasicMaterial color="#00d4ff" linewidth={2} transparent opacity={0.8} />
    </line>
  );
}
