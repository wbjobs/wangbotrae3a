import { useState } from 'react';
import { motion } from 'framer-motion';
import { Key, Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  isProcessing?: boolean;
  placeholder?: string;
  label?: string;
}

export function PasswordInput({
  value,
  onChange,
  disabled,
  isProcessing,
  placeholder = "输入密码以加密/解密...",
  label = "加密密码"
}: PasswordInputProps) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.25 }}
      className="space-y-2"
    >
      <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
        <Key className="w-4 h-4 text-cyan-400" />
        {label}
      </label>

      <div className="relative">
        <input
          type={showPassword ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={isProcessing || disabled}
          className={`w-full px-4 py-3 rounded-xl bg-slate-800/50 border-2 text-slate-200 placeholder-slate-500
            font-mono text-sm transition-all duration-300 pr-12
            focus:outline-none focus:ring-0
            border-slate-600/50 focus:border-cyan-400/70
            ${isProcessing || disabled ? 'opacity-50 cursor-not-allowed' : ''}
          `}
        />
        <button
          type="button"
          onClick={() => setShowPassword(!showPassword)}
          className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/50 transition-all"
          disabled={isProcessing || disabled}
        >
          {showPassword ? (
            <EyeOff className="w-4 h-4" />
          ) : (
            <Eye className="w-4 h-4" />
          )}
        </button>
      </div>

      <p className="text-xs text-slate-500">
        使用 AES-256-GCM 加密保护，只有输入相同密码才能提取文本
      </p>
    </motion.div>
  );
}
