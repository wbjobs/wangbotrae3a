import React, { useCallback, useState } from 'react';
import { Upload, Folder, FileText, AlertCircle, CheckCircle, Archive } from 'lucide-react';
import JSZip from 'jszip';
import { GerberParser, detectLayerType } from '../parser/GerberParser';
import { ExcellonParser } from '../parser/ExcellonParser';
import type { Layer, LayerType, PCBData } from '../types';
import { usePCBStore } from '../store/usePCBStore';

const FileUpload: React.FC = () => {
  const [isDragging, setIsDragging] = useState(false);
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ name: string; status: 'uploading' | 'success' | 'error' }>>([]);
  const { setPCBData, setLoading, setError } = usePCBStore();

  const processFiles = useCallback(async (files: File[]) => {
    setLoading(true);
    setError(null);

    const newUploadedFiles = files.map((f) => ({ name: f.name, status: 'uploading' as const }));
    setUploadedFiles(newUploadedFiles);

    try {
      const gerberFiles: Array<{ name: string; content: string; type: LayerType }> = [];
      let drillData: Array<{ x: number; y: number; diameter: number }> = [];

      for (const file of files) {
        if (file.name.toLowerCase().endsWith('.zip')) {
          const zip = await JSZip.loadAsync(file);
          for (const [filename, zipEntry] of Object.entries(zip.files)) {
            if (!zipEntry.dir) {
              const content = await zipEntry.async('string');
              const lowerName = filename.toLowerCase();
              if (lowerName.endsWith('.gbr') || lowerName.endsWith('.drl') || lowerName.match(/\.(g[tb][mlos])|gm1$/)) {
                const layerType = detectLayerType(filename);
                gerberFiles.push({ name: filename, content, type: layerType });
              }
            }
          }
        } else {
          const content = await file.text();
          const lowerName = file.name.toLowerCase();
          if (lowerName.endsWith('.drl') || lowerName.includes('drill')) {
            const drillParser = new ExcellonParser(content);
            const result = drillParser.parse();
            drillData = result.holes;
          } else {
            const layerType = detectLayerType(file.name);
            gerberFiles.push({ name: file.name, content, type: layerType });
          }
        }
      }

      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;

      const layers: Layer[] = [];

      for (const gerberFile of gerberFiles) {
        const parser = new GerberParser(gerberFile.content);
        const result = parser.parse();

        if (result.bounds.min.x < minX) minX = result.bounds.min.x;
        if (result.bounds.min.y < minY) minY = result.bounds.min.y;
        if (result.bounds.max.x > maxX) maxX = result.bounds.max.x;
        if (result.bounds.max.y > maxY) maxY = result.bounds.max.y;

        layers.push({
          id: `layer-${layers.length}`,
          name: gerberFile.name,
          type: gerberFile.type,
          side: gerberFile.name.toLowerCase().includes('bot') || gerberFile.name.toLowerCase().includes('gbl') ? 'bottom' : 'top',
          visible: true,
          opacity: 1,
          zIndex: layers.length,
          primitives: result.primitives,
        });
      }

      const width = maxX - minX;
      const height = maxY - minY;

      const pcbData: PCBData = {
        width,
        height,
        origin: { x: minX, y: minY },
        layers,
        holes: drillData,
        units: 'mm',
      };

      setPCBData(pcbData);
      setUploadedFiles((prev) => prev.map((f) => ({ ...f, status: 'success' as const })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse files');
      setUploadedFiles((prev) => prev.map((f) => ({ ...f, status: 'error' as const })));
    } finally {
      setLoading(false);
    }
  }, [setPCBData, setLoading, setError]);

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
      const files = Array.from(e.dataTransfer.files);
      processFiles(files);
    },
    [processFiles],
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []);
      if (files.length > 0) {
        processFiles(files);
      }
    },
    [processFiles],
  );

  return (
    <div className="space-y-4">
      <div
        className={`relative border-2 border-dashed rounded-xl p-8 text-center transition-all duration-300 cursor-pointer
          ${isDragging
            ? 'border-cyan-400 bg-cyan-500/10 scale-102'
            : 'border-gray-600 hover:border-gray-500 bg-gray-800/50 hover:bg-gray-800'
          }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => document.getElementById('file-input')?.click()}
      >
        <input
          id="file-input"
          type="file"
          multiple
          accept=".gbr,.drl,.zip,.gm1,.gtl,.gbl,.gts,.gto"
          className="hidden"
          onChange={handleFileChange}
        />
        <div className="flex flex-col items-center gap-4">
          <div className={`p-4 rounded-full transition-all duration-300 ${
            isDragging ? 'bg-cyan-500/20 text-cyan-400' : 'bg-gray-700 text-gray-400'
          }`}>
            <Upload className="w-8 h-8" />
          </div>
          <div>
            <p className="text-lg font-medium text-white">
              {isDragging ? '释放以上传文件' : '拖拽文件到这里'}
            </p>
            <p className="text-sm text-gray-400 mt-1">
              或点击选择文件
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <FileText className="w-4 h-4" />
            <span>支持 .gbr, .drl, .zip 格式</span>
          </div>
        </div>
      </div>

      {uploadedFiles.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-300">已上传文件</p>
          {uploadedFiles.map((file, index) => (
            <div
              key={index}
              className="flex items-center gap-3 p-3 rounded-lg bg-gray-800/50 border border-gray-700"
            >
              {file.name.endsWith('.zip') ? (
                <Archive className="w-5 h-5 text-yellow-500" />
              ) : file.name.endsWith('.drl') ? (
                <FileText className="w-5 h-5 text-orange-500" />
              ) : (
                <Folder className="w-5 h-5 text-cyan-500" />
              )}
              <span className="flex-1 text-sm text-gray-300 truncate">{file.name}</span>
              {file.status === 'success' && (
                <CheckCircle className="w-5 h-5 text-green-500" />
              )}
              {file.status === 'error' && (
                <AlertCircle className="w-5 h-5 text-red-500" />
              )}
              {file.status === 'uploading' && (
                <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default FileUpload;
