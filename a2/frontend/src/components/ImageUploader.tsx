import { useState, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Upload, Image as ImageIcon, X, CheckCircle, AlertCircle } from 'lucide-react';
import { validateImageFile } from '../utils/imageProcessor';

interface ImageUploaderProps {
  onImageSelect: (file: File) => void;
  previewUrl?: string;
  isProcessing: boolean;
}

export function ImageUploader({ onImageSelect, previewUrl, isProcessing }: ImageUploaderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    (file: File) => {
      const validation = validateImageFile(file);
      if (!validation.valid) {
        setError(validation.error || '无效的图片文件');
        return;
      }
      setError(null);
      onImageSelect(file);
    },
    [onImageSelect]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      
      const files = e.dataTransfer.files;
      if (files.length > 0) {
        handleFile(files[0]);
      }
    },
    [handleFile]
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        handleFile(files[0]);
      }
    },
    [handleFile]
  );

  const handleClear = useCallback(() => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    onImageSelect(null as unknown as File);
    setError(null);
  }, [onImageSelect]);

  const handleClick = () => {
    if (!previewUrl && !isProcessing) {
      fileInputRef.current?.click();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.1 }}
      className="space-y-3"
    >
      <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
        <ImageIcon className="w-4 h-4 text-cyan-400" />
        选择图片
      </label>

      <div
        onClick={handleClick}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative rounded-2xl border-2 border-dashed transition-all duration-300 cursor-pointer overflow-hidden
          ${isDragging
            ? 'border-cyan-400 bg-cyan-500/10 scale-[1.02]'
            : previewUrl
            ? 'border-emerald-500/30 bg-emerald-500/5'
            : 'border-slate-600/50 bg-slate-800/30 hover:border-cyan-500/50 hover:bg-slate-800/50'
          }
          ${isProcessing ? 'pointer-events-none opacity-60' : ''}
        `}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/bmp,image/webp"
          onChange={handleInputChange}
          className="hidden"
          disabled={isProcessing}
        />

        {previewUrl ? (
          <div className="relative">
            <img
              src={previewUrl}
              alt="预览"
              className="w-full h-64 object-contain p-4"
            />
            {!isProcessing && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleClear();
                }}
                className="absolute top-3 right-3 p-2 rounded-full bg-red-500/90 text-white hover:bg-red-600 transition-colors shadow-lg"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-slate-900/80 to-transparent">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-emerald-400" />
                <span className="text-sm text-emerald-300">图片已加载</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-16 px-8 text-center">
            <motion.div
              animate={isDragging ? { scale: 1.1 } : { scale: 1 }}
              className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 mb-4"
            >
              <Upload className="w-8 h-8 text-cyan-400" />
            </motion.div>
            <p className="text-slate-300 font-medium mb-1">
              {isDragging ? '释放以上传图片' : '拖拽图片到此处，或点击选择'}
            </p>
            <p className="text-sm text-slate-500">
              支持 JPG、PNG、BMP、WebP 格式，最大 10MB
            </p>
          </div>
        )}
      </div>

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm"
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {error}
        </motion.div>
      )}
    </motion.div>
  );
}
