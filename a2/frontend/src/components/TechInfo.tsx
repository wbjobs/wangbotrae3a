import { motion } from 'framer-motion';
import { Cpu, Lock, Zap, Shield } from 'lucide-react';
import { WasmLoadStatus } from '../utils/wasmTypes';

interface TechInfoProps {
  wasmStatus: WasmLoadStatus;
  imageWidth?: number;
  imageHeight?: number;
  maxTextLength?: number;
  processingTime?: number;
}

export function TechInfo({
  wasmStatus,
  imageWidth,
  imageHeight,
  maxTextLength,
  processingTime,
}: TechInfoProps) {
  const features = [
    {
      icon: Cpu,
      title: 'WebAssembly',
      description: 'Rust 编译的高性能 WASM 模块',
      color: 'from-cyan-400 to-blue-500',
    },
    {
      icon: Lock,
      title: 'LSB 算法',
      description: '最低有效位隐写，不可见水印',
      color: 'from-violet-400 to-purple-500',
    },
    {
      icon: Shield,
      title: '隐私保护',
      description: '所有计算在本地完成，数据不上传',
      color: 'from-emerald-400 to-green-500',
    },
    {
      icon: Zap,
      title: '高性能',
      description: '接近原生代码的执行速度',
      color: 'from-amber-400 to-orange-500',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.4 }}
      className="mt-8 space-y-6"
    >
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {features.map((feature, index) => (
          <motion.div
            key={feature.title}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.5 + index * 0.1 }}
            className="p-4 rounded-xl bg-slate-800/30 border border-slate-700/50 backdrop-blur-sm
              hover:border-slate-600/50 transition-all duration-300"
          >
            <div
              className={`w-10 h-10 rounded-lg bg-gradient-to-br ${feature.color} flex items-center justify-center mb-3 shadow-lg`}
            >
              <feature.icon className="w-5 h-5 text-white" />
            </div>
            <h3 className="text-sm font-semibold text-slate-200 mb-1">{feature.title}</h3>
            <p className="text-xs text-slate-500">{feature.description}</p>
          </motion.div>
        ))}
      </div>

      <div className="p-4 rounded-xl bg-slate-800/30 border border-slate-700/50 backdrop-blur-sm">
        <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
          技术指标
        </h4>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 font-mono text-xs">
          <div>
            <span className="text-slate-500">WASM 状态</span>
            <p
              className={`mt-1 font-semibold ${
                wasmStatus === 'ready'
                  ? 'text-emerald-400'
                  : wasmStatus === 'loading'
                  ? 'text-yellow-400'
                  : 'text-red-400'
              }`}
            >
              {wasmStatus === 'ready' ? '✓ 就绪' : wasmStatus === 'loading' ? '⟳ 加载中' : '✕ 错误'}
            </p>
          </div>
          <div>
            <span className="text-slate-500">图片尺寸</span>
            <p className="mt-1 font-semibold text-slate-300">
              {imageWidth && imageHeight ? `${imageWidth} × ${imageHeight}` : '—'}
            </p>
          </div>
          <div>
            <span className="text-slate-500">最大容量</span>
            <p className="mt-1 font-semibold text-cyan-400">
              {maxTextLength ? `${maxTextLength.toLocaleString()} 字符` : '—'}
            </p>
          </div>
          <div>
            <span className="text-slate-500">上次处理耗时</span>
            <p className="mt-1 font-semibold text-violet-400">
              {processingTime !== undefined ? `${processingTime.toFixed(2)} ms` : '—'}
            </p>
          </div>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-gradient-to-r from-cyan-500/5 to-violet-500/5 border border-cyan-500/10">
        <p className="text-xs text-slate-400 leading-relaxed">
          <span className="font-semibold text-cyan-400">LSB 隐写算法原理：</span>
          将秘密文本的每个比特位依次嵌入到图片像素 RGB 通道的最低有效位中。
          由于人眼无法察觉最低有效位的微小变化，处理后的图片在视觉上与原图完全一致，
          但却包含了隐藏的秘密信息。使用 4 字节头部存储文本长度，支持 UTF-8 编码的任意文本。
        </p>
      </div>
    </motion.div>
  );
}
