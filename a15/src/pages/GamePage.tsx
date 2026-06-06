import { useEffect, useRef, useCallback } from 'react';
import { create } from 'zustand';
import { Game, GameState } from '@/game/Game';

interface GameStore {
  playerX: number;
  playerY: number;
  floor: number;
  steps: number;
  setState: (state: GameState) => void;
}

const useGameStore = create<GameStore>((set) => ({
  playerX: 0,
  playerY: 0,
  floor: 1,
  steps: 0,
  setState: (state: GameState) =>
    set({
      playerX: state.playerX,
      playerY: state.playerY,
      floor: state.floor,
      steps: state.steps,
    }),
}));

export default function GamePage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const { playerX, playerY, floor, steps, setState } = useGameStore();

  const handleResize = useCallback(() => {
    const canvas = canvasRef.current;
    const game = gameRef.current;
    if (!canvas || !game) return;

    game.resize(canvas);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;

    const game = new Game();
    gameRef.current = game;
    game.setOnStateChange(setState);
    game.init(canvas);
    game.start();

    window.addEventListener('resize', handleResize);

    return () => {
      game.stop();
      window.removeEventListener('resize', handleResize);
    };
  }, [handleResize, setState]);

  return (
    <div className="flex h-screen w-screen overflow-hidden" style={{ background: '#0a0a0f' }}>
      <div ref={containerRef} className="relative flex-1">
        <canvas
          ref={canvasRef}
          className="block w-full h-full"
          style={{ imageRendering: 'pixelated' }}
        />

        <div
          className="absolute top-4 left-4 rounded-lg border px-4 py-3"
          style={{
            background: 'rgba(10, 10, 15, 0.88)',
            borderColor: '#c8a84e33',
            backdropFilter: 'blur(8px)',
            boxShadow: '0 0 20px rgba(200, 168, 78, 0.08)',
          }}
        >
          <div className="text-xs tracking-widest mb-2" style={{ color: '#c8a84e', fontFamily: '"Press Start 2P", monospace' }}>
            DUNGEON
          </div>
          <div className="space-y-1" style={{ fontFamily: '"Fira Code", monospace', fontSize: '12px' }}>
            <div className="flex justify-between gap-6">
              <span style={{ color: '#6a6a7a' }}>楼层</span>
              <span style={{ color: '#e0d0a0' }}>{floor}F</span>
            </div>
            <div className="flex justify-between gap-6">
              <span style={{ color: '#6a6a7a' }}>坐标</span>
              <span style={{ color: '#e0d0a0' }}>({playerX}, {playerY})</span>
            </div>
            <div className="flex justify-between gap-6">
              <span style={{ color: '#6a6a7a' }}>步数</span>
              <span style={{ color: '#e0d0a0' }}>{steps}</span>
            </div>
          </div>
        </div>

        <div
          className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-lg border px-5 py-2.5"
          style={{
            background: 'rgba(10, 10, 15, 0.88)',
            borderColor: '#c8a84e22',
            backdropFilter: 'blur(8px)',
            fontFamily: '"Fira Code", monospace',
            fontSize: '11px',
            color: '#6a6a7a',
          }}
        >
          <span style={{ color: '#c8a84e' }}>WASD</span> / <span style={{ color: '#c8a84e' }}>方向键</span> 移动
          <span className="mx-3" style={{ color: '#3a3a4a' }}>|</span>
          <span style={{ color: '#c8a84e' }}>R</span> 重新生成
          <span className="mx-3" style={{ color: '#3a3a4a' }}>|</span>
          找到 <span style={{ color: '#4aea4a' }}>&gt;</span> 进入下一层
        </div>
      </div>
    </div>
  );
}
