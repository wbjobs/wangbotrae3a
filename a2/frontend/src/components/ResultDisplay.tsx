import { motion, AnimatePresence } from 'framer-motion';
import { Download, Eye, EyeOff, CheckCircle2, AlertCircle, Clock, Unlock, Copy, Check } from 'lucide-react';
import { useState } from 'react';
import type { OperationMode } from './ModeToggle';

interface ResultDisplayProps {
  originalUrl?: string;
  processedUrl?: string;
  extractedText?: string;
  showComparison: boolean;
  onToggleComparison: () => void;
  onDownload: () => void;
  isProcessing: boolean;
  processingTime?: number;
  error?: string;
  mode: OperationMode;
}

export function ResultDisplay({
  originalUrl,
  processedUrl,
  extractedText,
  showComparison,
  onToggleComparison,
  onDownload,
  isProcessing,
  processingTime,
  error,
  mode,
}: ResultDisplayProps) {
  const [copied, setCopied] = useState(false);
  
  const hasEmbedResult = mode === 'embed' && processedUrl && !isProcessing;
  const hasExtractResult = mode === 'extract' && extractedText !== undefined && !isProcessing;
  const hasResult = hasEmbedResult || hasExtractResult;

  const handleCopy = async () => {
    if (extractedText) {
      await navigator.clipboard.writeText(extractedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.3 }}
      className="space-y-3"
    >
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
          <Eye className="w-4 h-4 text-emerald-400" />
          处理结果
        </label>
        {hasEmbedResult && (
          <button
            onClick={onToggleComparison}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-cyan-400 transition-colors"
          >
            {showComparison ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showComparison ? '隐藏对比' : '显示对比'}
          </button>
        )}
      </div>

      <div className="relative rounded-2xl border border-slate-600/50 bg-slate-800/30 overflow-hidden min-h-[320px]">
        {isProcessing && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 backdrop-blur-sm z-10">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
              className="w-12 h-12 border-2 border-cyan-400/30 border-t-cyan-400 rounded-full mb-4"
            />
            <p className="text-slate-300 font-medium">
              {mode === 'embed' ? '正在加密嵌入秘密信息...' : '正在解密提取隐藏信息...'}
            </p>
            <p className="text-xs text-slate-500 mt-1 font-mono">WASM 模块执行 AES-256-GCM + LSB 算法中</p>
            <div className="mt-4 w-48 h-1.5 bg-slate-700 rounded-full overflow-hidden">
              <motion.div
                animate={{ x: ['-100%', '100%'] }}
                transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                className="h-full w-1/2 bg-gradient-to-r from-cyan-500 to-violet-500 rounded-full"
              />
            </div>
          </div>
        )}

        <AnimatePresence mode="wait">
          {error ? (
            <motion.div
              key="error"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center py-16 px-8 text-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-red-500/10 flex items-center justify-center mb-4">
                <AlertCircle className="w-7 h-7 text-red-400" />
              </div>
              <p className="text-red-400 font-medium">处理失败</p>
              <p className="text-sm text-slate-500 mt-1 max-w-xs">{error}</p>
              {mode === 'extract' && (
                <p className="text-xs text-slate-600 mt-2">
                  请确认密码是否正确，或图片是否包含隐藏信息
                </p>
              )}
            </motion.div>
          ) : hasExtractResult ? (
            <motion.div
              key="extract-result"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="p-6"
            >
              <div className="flex flex-col items-center">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 flex items-center justify-center mb-4">
                  <Unlock className="w-7 h-7 text-emerald-400" />
                </div>
                <p className="text-emerald-400 font-medium mb-1">提取成功！</p>
                <p className="text-xs text-slate-500 mb-4">以下是从图片中解密的隐藏文本</p>

                <div className="w-full rounded-xl bg-slate-900/50 border border-emerald-500/20 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-slate-400 font-mono">提取的秘密文本</span>
                    <button
                      onClick={handleCopy}
                      className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 transition-colors"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? '已复制' : '复制'}
                    </button>
                  </div>
                  <div className="font-mono text-sm text-slate-300 whitespace-pre-wrap break-all max-h-48 overflow-y-auto">
                    {extractedText || '(空文本)'}
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-700/50 text-xs text-slate-500 font-mono">
                    文本长度: {extractedText?.length || 0} 字符
                  </div>
                </div>
              </div>

              {processingTime !== undefined && (
                <div className="flex items-center justify-center gap-2 mt-4 text-xs text-slate-400 font-mono">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  解密耗时: {processingTime.toFixed(2)} ms
                </div>
              )}
            </motion.div>
          ) : hasEmbedResult ? (
            <motion.div
              key="embed-result"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="p-4"
            >
              {showComparison && originalUrl ? (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <span className="text-xs text-slate-400 font-mono block text-center">原图</span>
                    <div className="relative rounded-xl overflow-hidden border border-slate-600/30">
                      <img
                        src={originalUrl}
                        alt="原图"
                        className="w-full h-52 object-contain bg-slate-900/50"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <span className="text-xs text-emerald-400 font-mono block text-center">
                      含隐藏信息
                    </span>
                    <div className="relative rounded-xl overflow-hidden border border-emerald-500/30">
                      <motion.img
                        initial={{ filter: 'blur(8px)', opacity: 0 }}
                        animate={{ filter: 'blur(0)', opacity: 1 }}
                        transition={{ duration: 0.5 }}
                        src={processedUrl}
                        alt="处理结果"
                        className="w-full h-52 object-contain bg-slate-900/50"
                      />
                      <div className="absolute top-2 right-2">
                        <div className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/30 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                          <span className="text-xs text-emerald-400 font-mono">AES+LSB</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative">
                  <motion.img
                    initial={{ filter: 'blur(8px)', opacity: 0 }}
                    animate={{ filter: 'blur(0)', opacity: 1 }}
                    transition={{ duration: 0.5 }}
                    src={processedUrl}
                    alt="处理结果"
                    className="w-full h-64 object-contain bg-slate-900/30 rounded-xl"
                  />
                </div>
              )}

              {processingTime !== undefined && (
                <div className="flex items-center justify-center gap-2 mt-4 text-xs text-slate-400 font-mono">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  加密嵌入耗时: {processingTime.toFixed(2)} ms
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center py-16 px-8 text-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-slate-700/30 flex items-center justify-center mb-4">
                <Eye className="w-7 h-7 text-slate-500" />
              </div>
              <p className="text-slate-500">处理结果将在这里显示</p>
              <p className="text-xs text-slate-600 mt-1">
                {mode === 'embed'
                  ? '上传图片、输入密码和文本后点击"开始嵌入"'
                  : '上传图片、输入密码后点击"开始提取"'}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {hasEmbedResult && (
        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          onClick={onDownload}
          className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 text-white font-medium
            flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25
            hover:shadow-emerald-500/40 hover:scale-[1.02] active:scale-[0.98] transition-all duration-300"
        >
          <Download className="w-5 h-5" />
          下载含隐藏信息的 PNG 图片
        </motion.button>
      )}
    </motion.div>
  );
}
