import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export function RobotModel({ position, rotation = 0, pose }) {
  const groupRef = useRef();
  const wheelRefs = useRef([]);
  const laserBeamRef = useRef();

  useFrame((state, delta) => {
    if (groupRef.current) {
      groupRef.current.position.x = position.y;
      groupRef.current.position.y = position.z || 0;
      groupRef.current.position.z = -position.x;

      groupRef.current.rotation.y = -rotation;

      if (pose) {
        groupRef.current.rotation.x = -pose.roll || 0;
        groupRef.current.rotation.z = pose.pitch || 0;
      }
    }

    wheelRefs.current.forEach((wheel) => {
      if (wheel) {
        wheel.rotation.x += delta * 5;
      }
    });

    if (laserBeamRef.current && laserBeamRef.current.userData.visible) {
      const scale = 0.2 + 0.1 * Math.sin(state.clock.elapsedTime * 10);
      laserBeamRef.current.scale.set(scale, scale, 1);
    }
  });

  return (
    <group ref={groupRef}>
      <mesh position={[0, 0.15, 0]} castShadow>
        <boxGeometry args={[0.4, 0.3, 0.5]} />
        <meshStandardMaterial color="#3b82f6" metalness={0.3} roughness={0.5} />
      </mesh>

      <mesh position={[0, 0.35, 0.1]} castShadow>
        <cylinderGeometry args={[0.08, 0.08, 0.1, 16]} />
        <meshStandardMaterial color="#60a5fa" metalness={0.5} roughness={0.3} />
      </mesh>

      <mesh position={[0, 0.4, 0.15]} castShadow>
        <boxGeometry args={[0.02, 0.15, 0.02]} />
        <meshStandardMaterial color="#94a3b8" />
      </mesh>

      <mesh ref={(el) => (wheelRefs.current[0] = el)} position={[0.2, 0.05, 0.18]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.05, 0.05, 0.04, 16]} />
        <meshStandardMaterial color="#1f2937" />
      </mesh>

      <mesh ref={(el) => (wheelRefs.current[1] = el)} position={[-0.2, 0.05, 0.18]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.05, 0.05, 0.04, 16]} />
        <meshStandardMaterial color="#1f2937" />
      </mesh>

      <mesh ref={(el) => (wheelRefs.current[2] = el)} position={[0.2, 0.05, -0.18]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.05, 0.05, 0.04, 16]} />
        <meshStandardMaterial color="#1f2937" />
      </mesh>

      <mesh ref={(el) => (wheelRefs.current[3] = el)} position={[-0.2, 0.05, -0.18]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.05, 0.05, 0.04, 16]} />
        <meshStandardMaterial color="#1f2937" />
      </mesh>

      <mesh position={[0, 0.5, 0]}>
        <pointLight color="#60a5fa" intensity={2} distance={3} />
      </mesh>
    </group>
  );
}
