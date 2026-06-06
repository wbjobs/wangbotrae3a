import { useState, useCallback, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Lock, Unlock, RotateCcw } from 'lucide-react';
import { Header } from '../components/Header';
import { ImageUploader } from '../components/ImageUploader';
import { TextInput } from '../components/TextInput';
import { PasswordInput } from '../components/PasswordInput';
import { ModeToggle, OperationMode } from '../components/ModeToggle';
import { ResultDisplay } from '../components/ResultDisplay';
import { TechInfo } from '../components/TechInfo';
import { useWasm } from '../hooks/useWasm';
import {
  getImageData,
  createImageFromPixelData,
  downloadImage,
  calculateMaxTextLength,
} from '../utils/imageProcessor';
import type { ImageInfo } from '../utils/wasmTypes';

export default function Home() {
  const { status, isReady, embedText, extractText, getMaxTextLength } = useWasm();
  const [mode, setMode] = useState<OperationMode>('embed');
  const [imageInfo, setImageInfo] = useState<ImageInfo | null>(null);
  const [secretText, setSecretText] = useState('');
  const [password, setPassword] = useState('');
  const [extractedText, setExtractedText] = useState<string | null>(null);
  const [processedImageUrl, setProcessedImageUrl] = useState<string | null>(null);
  const [showComparison, setShowComparison] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingTime, setProcessingTime] = useState<number | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [maxTextLength, setMaxTextLength] = useState(0);

  useEffect(() => {
    if (imageInfo && isReady) {
      const wasmMaxLength = getMaxTextLength(imageInfo.width, imageInfo.height);
      const jsMaxLength = calculateMaxTextLength(imageInfo.width, imageInfo.height);
      setMaxTextLength(Math.min(wasmMaxLength, jsMaxLength));
    } else if (imageInfo) {
      setMaxTextLength(calculateMaxTextLength(imageInfo.width, imageInfo.height));
    } else {
      setMaxTextLength(0);
    }
  }, [imageInfo, isReady, getMaxTextLength]);

  useEffect(() => {
    setExtractedText(null);
    setProcessedImageUrl(null);
    setError(undefined);
    setProcessingTime(undefined);
  }, [mode]);

  const handleImageSelect = useCallback(async (file: File | null) => {
    if (!file) {
      setImageInfo(null);
      setProcessedImageUrl(null);
      setExtractedText(null);
      setError(undefined);
      return;
    }

    try {
      const { imageData, width, height } = await getImageData(file);
      const url = URL.createObjectURL(file);
      
      setImageInfo({
        file,
        url,
        width,
        height,
        pixelData: imageData,
      });
      setProcessedImageUrl(null);
      setExtractedText(null);
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载图片失败');
    }
  }, []);

  const handleModeChange = useCallback((newMode: OperationMode) => {
    setMode(newMode);
  }, []);

  const handleEmbed = useCallback(async () => {
    if (!imageInfo?.pixelData || !secretText || !password) return;
    if (!isReady) {
      setError('WASM 模块尚未加载完成，请稍候...');
      return;
    }
    if (secretText.length > maxTextLength) {
      setError('文本过长，超出图片可容纳的最大长度');
      return;
    }

    setIsProcessing(true);
    setError(undefined);
    setProcessedImageUrl(null);
    setExtractedText(null);

    try {
      await new Promise((resolve) => setTimeout(resolve, 100));

      const result = embedText(
        imageInfo.pixelData.data,
        imageInfo.width,
        imageInfo.height,
        secretText,
        password
      );

      if (result.success && result.data) {
        const dataUrl = createImageFromPixelData(
          result.data,
          imageInfo.width,
          imageInfo.height
        );
        setProcessedImageUrl(dataUrl);
        setProcessingTime(result.processingTime);
      } else {
        setError(result.error || '嵌入失败');
        setProcessingTime(result.processingTime);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '处理过程中发生未知错误');
    } finally {
      setIsProcessing(false);
    }
  }, [imageInfo, secretText, password, isReady, maxTextLength, embedText]);

  const handleExtract = useCallback(async () => {
    if (!imageInfo?.pixelData || !password) return;
    if (!isReady) {
      setError('WASM 模块尚未加载完成，请稍候...');
      return;
    }

    setIsProcessing(true);
    setError(undefined);
    setExtractedText(null);
    setProcessedImageUrl(null);

    try {
      await new Promise((resolve) => setTimeout(resolve, 100));

      const result = extractText(
        imageInfo.pixelData.data,
        imageInfo.width,
        imageInfo.height,
        password
      );

      if (result.success && result.extractedText !== undefined) {
        setExtractedText(result.extractedText);
        setProcessingTime(result.processingTime);
      } else {
        setError(result.error || '提取失败，请确认密码是否正确');
        setProcessingTime(result.processingTime);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '处理过程中发生未知错误');
    } finally {
      setIsProcessing(false);
    }
  }, [imageInfo, password, isReady, extractText]);

  const handleDownload = useCallback(() => {
    if (!processedImageUrl) return;
    
    const timestamp = new Date().toISOString().slice(0, 10);
    const filename = `steganography-${timestamp}.png`;
    downloadImage(processedImageUrl, filename);
  }, [processedImageUrl]);

  const handleReset = useCallback(() => {
    handleImageSelect(null);
    setSecretText('');
    setPassword('');
    setExtractedText(null);
    setProcessingTime(undefined);
  }, [handleImageSelect]);

  const canEmbed = mode === 'embed' && imageInfo && secretText && password && secretText.length <= maxTextLength && isReady && !isProcessing;
  const canExtract = mode === 'extract' && imageInfo && password && isReady && !isProcessing;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 relative overflow-hidden">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/20 via-transparent to-transparent" />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: `
              linear-gradient(to right, #22d3ee 1px, transparent 1px),
              linear-gradient(to bottom, #22d3ee 1px, transparent 1px)
            `,
            backgroundSize: '64px 64px',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-slate-950" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 py-8 sm:px-6 lg:px-8">
        <Header wasmStatus={status} />

        <div className="mb-6 max-w-md mx-auto lg:mx-0">
          <ModeToggle mode={mode} onModeChange={handleModeChange} disabled={isProcessing} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <motion.div
            className="lg:col-span-3 space-y-6"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
          >
            <div className="p-6 rounded-2xl bg-slate-900/50 border border-slate-800/50 backdrop-blur-sm">
              <ImageUploader
                onImageSelect={handleImageSelect}
                previewUrl={imageInfo?.url}
                isProcessing={isProcessing}
              />

              <div className="mt-6">
                <PasswordInput
                  value={password}
                  onChange={setPassword}
                  disabled={!imageInfo}
                  isProcessing={isProcessing}
                  label={mode === 'embed' ? '加密密码' : '解密密码'}
                  placeholder={mode === 'embed' ? '设置密码以加密隐藏文本...' : '输入密码以解密隐藏文本...'}
                />
              </div>

              {mode === 'embed' && (
                <div className="mt-6">
                  <TextInput
                    value={secretText}
                    onChange={setSecretText}
                    maxLength={maxTextLength}
                    isProcessing={isProcessing}
                    disabled={!imageInfo}
                  />
                </div>
              )}

              <div className="mt-6 flex gap-3">
                <motion.button
                  whileHover={canEmbed || canExtract ? { scale: 1.02 } : {}}
                  whileTap={canEmbed || canExtract ? { scale: 0.98 } : {}}
                  onClick={mode === 'embed' ? handleEmbed : handleExtract}
                  disabled={!(canEmbed || canExtract)}
                  className={`flex-1 py-3.5 px-6 rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-300
                    ${(canEmbed || canExtract)
                      ? 'bg-gradient-to-r from-cyan-500 to-violet-500 text-white shadow-lg shadow-cyan-500/25 hover:shadow-cyan-500/40'
                      : 'bg-slate-800/50 text-slate-500 cursor-not-allowed border border-slate-700/50'
                    }
                  `}
                >
                  {mode === 'embed' ? (
                    <><Lock className="w-5 h-5" /> {isProcessing ? '加密嵌入中...' : '开始嵌入'}</>
                  ) : (
                    <><Unlock className="w-5 h-5" /> {isProcessing ? '解密提取中...' : '开始提取'}</>
                  )}
                </motion.button>

                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={handleReset}
                  disabled={isProcessing}
                  className="px-6 py-3.5 rounded-xl font-semibold bg-slate-800/50 border border-slate-700/50 text-slate-400
                    hover:bg-slate-700/50 hover:text-slate-300 hover:border-slate-600/50 transition-all duration-300
                    disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-5 h-5" />
                </motion.button>
              </div>
            </div>
          </motion.div>

          <motion.div
            className="lg:col-span-2"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.2 }}
          >
            <div className="p-6 rounded-2xl bg-slate-900/50 border border-slate-800/50 backdrop-blur-sm sticky top-8">
              <ResultDisplay
                originalUrl={imageInfo?.url}
                processedUrl={processedImageUrl ?? undefined}
                extractedText={extractedText ?? undefined}
                showComparison={showComparison}
                onToggleComparison={() => setShowComparison(!showComparison)}
                onDownload={handleDownload}
                isProcessing={isProcessing}
                processingTime={processingTime}
                error={error}
                mode={mode}
              />
            </div>
          </motion.div>
        </div>

        <TechInfo
          wasmStatus={status}
          imageWidth={imageInfo?.width}
          imageHeight={imageInfo?.height}
          maxTextLength={maxTextLength}
          processingTime={processingTime}
        />
      </div>
    </div>
  );
}
