import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Grid, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import { LODScheduler } from '../core/LODScheduler';
import { BIMComponent, SceneGraph, FrustumCullResult } from '../types/bim';

interface BIMSceneProps {
  sceneGraph: SceneGraph | null;
  onComponentSelect?: (componentId: string | null) => void;
  selectedComponentId?: string | null;
}

function BIMSceneContent({ 
  sceneGraph, 
  onComponentSelect,
  selectedComponentId 
}: BIMSceneProps) {
  const groupRef = useRef<THREE.Group>(null);
  const { camera, gl } = useThree();
  const lodScheduler = useRef<LODScheduler>(new LODScheduler());
  const [meshes, setMeshes] = useState<Map<string, THREE.Mesh>>(new Map());
  const [cullResults, setCullResults] = useState<Map<string, FrustumCullResult>>(new Map());
  const lastCullTime = useRef<number>(0);
  const raycaster = useRef<THREE.Raycaster>(new THREE.Raycaster());
  const mouse = useRef<THREE.Vector2>(new THREE.Vector2());

  useEffect(() => {
    lodScheduler.current.setOnLoadCallback((result) => {
      if (result.mesh) {
        setMeshes(prev => {
          const newMap = new Map(prev);
          newMap.set(`${result.componentId}-${result.lodLevel}`, result.mesh!);
          return newMap;
        });
      }
    });
  }, []);

  useFrame((state) => {
    const now = Date.now();
    if (now - lastCullTime.current > 100 && sceneGraph) {
      lastCullTime.current = now;
      
      lodScheduler.current.updateCamera(camera);
      
      const components = Object.values(sceneGraph.nodes).filter(c => c.type !== 'root');
      const cameraPos = new THREE.Vector3();
      camera.getWorldPosition(cameraPos);
      
      const results = lodScheduler.current.cullAndSchedule(components, cameraPos);
      
      const newCullResults = new Map<string, FrustumCullResult>();
      results.forEach(r => newCullResults.set(r.componentId, r));
      setCullResults(newCullResults);
    }
  });

  const handleClick = useCallback((event: any) => {
    event.stopPropagation();
    
    const rect = gl.domElement.getBoundingClientRect();
    mouse.current.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.current.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.current.setFromCamera(mouse.current, camera);
    
    const allMeshes: THREE.Mesh[] = [];
    if (groupRef.current) {
      groupRef.current.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          allMeshes.push(obj);
        }
      });
    }

    const intersects = raycaster.current.intersectObjects(allMeshes);
    
    if (intersects.length > 0) {
      const clickedMesh = intersects[0].object as THREE.Mesh;
      const componentId = clickedMesh.userData.componentId;
      if (onComponentSelect) {
        onComponentSelect(componentId);
      }
    } else {
      if (onComponentSelect) {
        onComponentSelect(null);
      }
    }
  }, [camera, gl, onComponentSelect]);

  if (!sceneGraph) return null;

  return (
    <group ref={groupRef} onClick={handleClick}>
      {Object.values(sceneGraph.nodes)
        .filter(component => component.type !== 'root' && component.visible)
        .map(component => {
          const cullResult = cullResults.get(component.id);
          
          if (!cullResult || !cullResult.isVisible) {
            return null;
          }

          const mesh = lodScheduler.current.getBestAvailableMesh(component.id);
          
          if (!mesh) {
            const mat = sceneGraph.materials[component.materialId];
            return (
              <mesh
                key={component.id}
                position={component.transform.position as [number, number, number]}
                rotation={component.transform.rotation as [number, number, number]}
                scale={component.transform.scale as [number, number, number]}
                userData={{ componentId: component.id }}
              >
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial
                  color={mat ? new THREE.Color(mat.color[0], mat.color[1], mat.color[2]) : 0x888888}
                  metalness={mat?.metallic || 0.3}
                  roughness={mat?.roughness || 0.7}
                  transparent
                  opacity={0.3}
                />
              </mesh>
            );
          }

          mesh.position.set(...component.transform.position);
          mesh.scale.set(...component.transform.scale);
          mesh.userData.componentId = component.id;

          const isSelected = selectedComponentId === component.id;
          
          if (isSelected) {
            const mat = mesh.material as THREE.MeshStandardMaterial;
            mat.emissive = new THREE.Color(0x00ff00);
            mat.emissiveIntensity = 0.3;
          } else {
            const mat = mesh.material as THREE.MeshStandardMaterial;
            mat.emissive = new THREE.Color(0x000000);
            mat.emissiveIntensity = 0;
          }

          return <primitive key={component.id} object={mesh} />;
        })}
    </group>
  );
}

export function BIMScene(props: BIMSceneProps) {
  return (
    <Canvas shadows gl={{ antialias: true, alpha: false }}>
      <PerspectiveCamera makeDefault position={[50, 50, 50]} fov={60} />
      
      <ambientLight intensity={0.4} />
      <directionalLight
        position={[100, 100, 50]}
        intensity={1}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-far={500}
        shadow-camera-left={-100}
        shadow-camera-right={100}
        shadow-camera-top={100}
        shadow-camera-bottom={-100}
      />
      <directionalLight position={[-50, 50, -50]} intensity={0.5} />
      
      <BIMSceneContent {...props} />
      
      <Grid
        args={[200, 200]}
        cellSize={5}
        cellThickness={0.5}
        cellColor="#444444"
        sectionSize={25}
        sectionThickness={1}
        sectionColor="#666666"
        fadeDistance={300}
        fadeStrength={1}
        followCamera={false}
        infiniteGrid
      />
      
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.05}
        minDistance={5}
        maxDistance={500}
        maxPolarAngle={Math.PI / 2.1}
      />
    </Canvas>
  );
}

export default BIMScene;
