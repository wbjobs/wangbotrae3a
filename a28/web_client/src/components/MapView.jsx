import { Canvas } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { useRobotStore } from '../store/useRobotStore';
import { PointCloud } from '../three/PointCloud';
import { VoxelReconstruction } from '../three/VoxelReconstruction';
import { RobotModel } from '../three/RobotModel';
import { TrajectoryLine } from '../three/TrajectoryLine';
import { GridFloor, OriginAxes } from '../three/GridFloor';

export function MapView() {
  const { currentFrame, robotPosition, robotRotation, robotPose, trajectory } = useRobotStore();

  const isVoxelFrame = currentFrame && currentFrame.isVoxel;

  return (
    <div className="w-full h-full relative">
      <Canvas
        shadows
        gl={{ antialias: true, alpha: false }}
        style={{ background: '#0a0a0f' }}
      >
        <PerspectiveCamera
          makeDefault
          position={[8, 6, 8]}
          fov={60}
          near={0.1}
          far={1000}
        />

        <OrbitControls
          enableDamping
          dampingFactor={0.05}
          minDistance={1}
          maxDistance={50}
          maxPolarAngle={Math.PI / 2.1}
        />

        <ambientLight intensity={0.4} />
        <directionalLight
          position={[10, 20, 10]}
          intensity={1}
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
        />

        <GridFloor size={50} divisions={100} />
        <OriginAxes size={2} />

        {currentFrame && !isVoxelFrame && <PointCloud frame={currentFrame} />}
        {currentFrame && isVoxelFrame && <VoxelReconstruction frame={currentFrame} />}

        {trajectory.length > 1 && <TrajectoryLine points={trajectory} />}

        <RobotModel
          position={robotPosition}
          rotation={robotRotation}
          pose={robotPose}
        />

        <fog attach="fog" args={['#0a0a0f', 20, 60]} />
      </Canvas>
    </div>
  );
}
