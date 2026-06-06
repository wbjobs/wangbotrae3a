import { motion } from 'framer-motion';
import { Lock, Unlock } from 'lucide-react';

export type OperationMode = 'embed' | 'extract';

interface ModeToggleProps {
  mode: OperationMode;
  onModeChange: (mode: OperationMode) => void;
  disabled?: boolean;
}

export function ModeToggle({ mode, onModeChange, disabled }: ModeToggleProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="flex p-1 rounded-xl bg-slate-800/50 border border-slate-700/50"
    >
      <button
        onClick={() => onModeChange('embed')}
        disabled={disabled}
        className={`relative flex-1 py-2.5 px-4 rounded-lg font-medium text-sm flex items-center justify-center gap-2 transition-all duration-300
          ${mode === 'embed'
            ? 'text-white'
            : 'text-slate-400 hover:text-slate-300'
          }
          ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
        `}
      >
        {mode === 'embed' && (
          <motion.div
            layoutId="activeMode"
            className="absolute inset-0 rounded-lg bg-gradient-to-r from-cyan-500/20 to-violet-500/20 border border-cyan-400/30"
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          />
        )}
        <Lock className="w-4 h-4 relative z-10" />
        <span className="relative z-10">嵌入文本</span>
      </button>

      <button
        onClick={() => onModeChange('extract')}
        disabled={disabled}
        className={`relative flex-1 py-2.5 px-4 rounded-lg font-medium text-sm flex items-center justify-center gap-2 transition-all duration-300
          ${mode === 'extract'
            ? 'text-white'
            : 'text-slate-400 hover:text-slate-300'
          }
          ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
        `}
      >
        {mode === 'extract' && (
          <motion.div
            layoutId="activeMode"
            className="absolute inset-0 rounded-lg bg-gradient-to-r from-violet-500/20 to-cyan-500/20 border border-violet-400/30"
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          />
        )}
        <Unlock className="w-4 h-4 relative z-10" />
        <span className="relative z-10">提取文本</span>
      </button>
    </motion.div>
  );
}
