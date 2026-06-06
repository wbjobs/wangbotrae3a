import { motion } from 'framer-motion';
import { Shield, Cpu, Info } from 'lucide-react';
import { WasmLoadStatus } from '../utils/wasmTypes';

interface HeaderProps {
  wasmStatus: WasmLoadStatus;
}

export function Header({ wasmStatus }: HeaderProps) {
  const statusConfig = {
    loading: { color: 'bg-yellow-400', text: '加载中', pulse: true },
    ready: { color: 'bg-emerald-400', text: '就绪', pulse: false },
    error: { color: 'bg-red-400', text: '错误', pulse: false },
  };

  const status = statusConfig[wasmStatus];

  return (
    <motion.header
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: 'easeOut' }}
      className="relative z-10 mb-12"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-400 to-violet-500 flex items-center justify-center shadow-lg shadow-cyan-500/30">
              <Shield className="w-7 h-7 text-white" />
            </div>
            <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-indigo-950 flex items-center justify-center">
              <Cpu className="w-3 h-3 text-cyan-400" />
            </div>
          </div>
          <div>
            <h1 className="text-3xl font-bold bg-gradient-to-r from-cyan-300 via-violet-300 to-cyan-300 bg-clip-text text-transparent tracking-tight">
              LSB 隐写术编辑器
            </h1>
            <p className="text-sm text-slate-400 mt-0.5 font-mono">
              WebAssembly × Rust × 客户端加密
            </p>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800/50 border border-slate-700/50 backdrop-blur-sm">
            <div className="flex items-center gap-2">
              <div
                className={`w-2.5 h-2.5 rounded-full ${status.color} ${
                  status.pulse ? 'animate-pulse' : ''
                }`}
              />
              <span className="text-sm text-slate-300 font-mono">
                WASM: {status.text}
              </span>
            </div>
          </div>
          <button
            className="p-2.5 rounded-xl bg-slate-800/50 border border-slate-700/50 text-slate-400 hover:text-cyan-400 hover:border-cyan-500/50 transition-all duration-300"
            title="关于"
          >
            <Info className="w-5 h-5" />
          </button>
        </div>
      </div>
    </motion.header>
  );
}
