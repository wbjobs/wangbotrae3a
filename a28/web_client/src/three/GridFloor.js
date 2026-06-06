import { useMemo } from 'react';
import * as THREE from 'three';

export function GridFloor({ size = 50, divisions = 100 }) {
  const gridHelper = useMemo(() => {
    return new THREE.GridHelper(size, divisions, 0x2a2a3e, 0x1a1a2e);
  }, [size, divisions]);

  return <primitive object={gridHelper} position={[0, 0, 0]} />;
}

export function OriginAxes({ size = 1 }) {
  const axesHelper = useMemo(() => {
    return new THREE.AxesHelper(size);
  }, [size]);

  return <primitive object={axesHelper} position={[0, 0.01, 0]} />;
}
