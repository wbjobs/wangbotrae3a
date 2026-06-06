import { motion } from 'framer-motion';
import { Type, X, AlertTriangle } from 'lucide-react';

interface TextInputProps {
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  isProcessing: boolean;
  disabled?: boolean;
}

export function TextInput({ value, onChange, maxLength, isProcessing, disabled }: TextInputProps) {
  const currentLength = value.length;
  const isNearLimit = currentLength > maxLength * 0.8;
  const isOverLimit = currentLength > maxLength;
  const progressPercentage = maxLength > 0 ? Math.min((currentLength / maxLength) * 100, 100) : 0;

  const handleClear = () => {
    onChange('');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.2 }}
      className="space-y-3"
    >
      <label className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-300">
          <Type className="w-4 h-4 text-violet-400" />
          秘密文本
        </div>
        <div className={`flex items-center gap-1.5 text-xs font-mono ${
          isOverLimit ? 'text-red-400' : isNearLimit ? 'text-yellow-400' : 'text-slate-400'
        }`}>
          {isOverLimit && <AlertTriangle className="w-3.5 h-3.5" />}
          {currentLength} / {maxLength}
        </div>
      </label>

      <div className="relative">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="输入要隐藏的秘密文本..."
          disabled={isProcessing || disabled}
          rows={6}
          className={`w-full px-4 py-3 rounded-xl bg-slate-800/50 border-2 text-slate-200 placeholder-slate-500
            font-mono text-sm resize-none transition-all duration-300
            focus:outline-none focus:ring-0
            ${isOverLimit
              ? 'border-red-500/50 focus:border-red-400'
              : isNearLimit
              ? 'border-yellow-500/30 focus:border-yellow-400/70'
              : 'border-slate-600/50 focus:border-cyan-400/70'
            }
            ${isProcessing || disabled ? 'opacity-50 cursor-not-allowed' : ''}
          `}
        />
        {value && !isProcessing && !disabled && (
          <button
            onClick={handleClear}
            className="absolute top-3 right-3 p-1.5 rounded-lg bg-slate-700/50 text-slate-400 hover:text-white hover:bg-slate-600/50 transition-all"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="h-1.5 rounded-full bg-slate-700/50 overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${progressPercentage}%` }}
          transition={{ duration: 0.3 }}
          className={`h-full rounded-full ${
            isOverLimit
              ? 'bg-gradient-to-r from-red-500 to-red-400'
              : isNearLimit
              ? 'bg-gradient-to-r from-yellow-500 to-orange-400'
              : 'bg-gradient-to-r from-cyan-500 to-violet-500'
          }`}
        />
      </div>

      {isOverLimit && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-xs text-red-400 flex items-center gap-1"
        >
          <AlertTriangle className="w-3 h-3" />
          文本过长，请减少 {currentLength - maxLength} 个字符
        </motion.p>
      )}

      {maxLength === 0 && !disabled && (
        <p className="text-xs text-slate-500">
          请先上传图片以确定可隐藏的最大文本长度
        </p>
      )}
    </motion.div>
  );
}
