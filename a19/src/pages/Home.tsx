import FluidCanvas from '@/components/FluidCanvas';
import ParamPanel from '@/components/ParamPanel';
import HUD from '@/components/HUD';

export default function Home() {
  return (
    <div className="relative w-full h-full">
      <FluidCanvas />
      <ParamPanel />
      <HUD />
    </div>
  );
}
