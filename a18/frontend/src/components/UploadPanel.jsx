import React, { useState, useCallback, useRef } from 'react';
import {
  Upload,
  Image as ImageIcon,
  X,
  Loader2,
  ChevronRight,
  Info
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store.js';

function UploadPanel() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);

  const {
    uploadedFiles,
    jobId,
    isUploading,
    error,
    setUploadedFiles,
    uploadImages
  } = useAppStore();

  const handleFiles = useCallback(async (files) => {
    const validFiles = Array.from(files).filter(f => f.type.startsWith('image/'));

    if (validFiles.length < 8) {
      alert(`请至少上传8张图片，当前选择了${validFiles.length}张`);
      return;
    }

    setUploadedFiles(validFiles);
  }, [setUploadedFiles]);

  const handleDrag = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  }, [handleFiles]);

  const handleUpload = async () => {
    try {
      await uploadImages(uploadedFiles);
    } catch (err) {
      console.error('Upload failed:', err);
    }
  };

  const removeFile = (index) => {
    const newFiles = [...uploadedFiles];
    newFiles.splice(index, 1);
    setUploadedFiles(newFiles);
  };

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-br from-slate-800 to-slate-800/50 rounded-xl border border-slate-700 p-6">
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 bg-blue-500/20 rounded-lg">
            <Info className="w-5 h-5 text-blue-400" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-200 mb-1">上传多视角照片</h2>
            <p className="text-sm text-slate-400">
              请上传至少8张不同视角的物体照片，确保光照条件一致，物体完整可见。
              建议使用均匀分布的视角（如围绕物体旋转拍摄）。
            </p>
          </div>
        </div>

        <div
          className={`relative border-2 border-dashed rounded-xl p-12 text-center transition-colors ${
            dragActive
              ? 'border-primary-500 bg-primary-500/10'
              : 'border-slate-600 hover:border-slate-500'
          }`}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />

          <div className="flex flex-col items-center">
            <div className={`p-4 rounded-full mb-4 ${
              dragActive ? 'bg-primary-500/20' : 'bg-slate-700'
            }`}>
              <Upload className={`w-8 h-8 ${
                dragActive ? 'text-primary-400' : 'text-slate-400'
              }`} />
            </div>
            <p className="text-lg font-medium text-slate-200 mb-2">
              {dragActive ? '释放文件以上传' : '拖拽图片到此处'}
            </p>
            <p className="text-sm text-slate-400 mb-4">
              或点击选择文件（至少8张）
            </p>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-6 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg font-medium transition-colors"
            >
              选择图片
            </button>
          </div>
        </div>
      </div>

      {uploadedFiles.length > 0 && (
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-slate-200 flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-primary-400" />
              已选择 {uploadedFiles.length} 张图片
            </h3>
            <span className={`px-3 py-1 rounded-full text-sm font-medium ${
              uploadedFiles.length >= 8
                ? 'bg-green-500/20 text-green-400'
                : 'bg-yellow-500/20 text-yellow-400'
            }`}>
              {uploadedFiles.length >= 8 ? '✓ 数量足够' : `还需 ${8 - uploadedFiles.length} 张`}
            </span>
          </div>

          <div className="grid grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3 mb-6">
            {uploadedFiles.map((file, index) => (
              <div key={index} className="relative group">
                <div className="aspect-square rounded-lg overflow-hidden bg-slate-700">
                  <img
                    src={URL.createObjectURL(file)}
                    alt={`View ${index + 1}`}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="absolute top-1 left-1 px-2 py-0.5 bg-black/60 rounded text-xs font-mono">
                  {index + 1}
                </div>
                <button
                  onClick={() => removeFile(index)}
                  className="absolute -top-1 -right-1 p-1 bg-red-500 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X className="w-3 h-3 text-white" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-between items-center">
            <div className="text-sm text-slate-400">
              {jobId ? (
                <span className="text-green-400">✓ 图片已上传，任务ID: {jobId.slice(0, 8)}...</span>
              ) : (
                <span>点击上传按钮将图片发送到服务器</span>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-sm transition-colors"
              >
                添加更多
              </button>

              {!jobId && (
                <button
                  onClick={handleUpload}
                  disabled={isUploading || uploadedFiles.length < 8}
                  className="px-6 py-2 bg-primary-600 hover:bg-primary-500 disabled:bg-slate-600 disabled:cursor-not-allowed text-white rounded-lg font-medium transition-colors flex items-center gap-2"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      上传中...
                    </>
                  ) : (
                    <>
                      上传图片
                      <ChevronRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              )}

              {jobId && (
                <button
                  onClick={() => navigate('/params')}
                  className="px-6 py-2 bg-green-600 hover:bg-green-500 text-white rounded-lg font-medium transition-colors flex items-center gap-2"
                >
                  配置参数
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default UploadPanel;
