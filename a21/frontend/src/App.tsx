import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DicomViewer } from './components/DicomViewer';
import { StudyBrowser } from './components/StudyBrowser';
import { PacsApiClient } from './protocol';
import { DicomImageData, parseDicom } from './dicomParser';
import { FramePrefetchManager } from './prefetchManager';
import { Study, Series, Instance } from './types';

function App() {
  const [apiClient, setApiClient] = useState<PacsApiClient | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [studies, setStudies] = useState<Study[]>([]);
  const [series, setSeries] = useState<Record<string, Series[]>>({});
  const [instances, setInstances] = useState<Record<string, Instance[]>>({});
  const [selectedStudy, setSelectedStudy] = useState<string | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<string | null>(null);
  const [selectedInstance, setSelectedInstance] = useState<string | null>(null);
  const [currentSliceIndex, setCurrentSliceIndex] = useState(0);
  const [imageData, setImageData] = useState<DicomImageData | null>(null);
  const [loading, setLoading] = useState(false);
  const [useLocalFile, setUseLocalFile] = useState(true);
  const loadAbortControllerRef = useRef<AbortController | null>(null);
  const pendingSliceRef = useRef<number | null>(null);
  const isLoadingRef = useRef(false);
  const pixelCacheRef = useRef<Map<string, Uint16Array>>(new Map());
  const prefetchManagerRef = useRef<FramePrefetchManager | null>(null);

  useEffect(() => {
    prefetchManagerRef.current = new FramePrefetchManager(20);
    return () => {
      if (prefetchManagerRef.current) {
        prefetchManagerRef.current.destroy();
        prefetchManagerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const client = new PacsApiClient('');
    setApiClient(client);

    client
      .connect()
      .then((connected) => {
        if (connected) {
          setConnectionStatus('connected');
          return client.getStudies();
        } else {
          setConnectionStatus('error');
          return [];
        }
      })
      .then((studyList) => {
        setStudies(studyList);
      })
      .catch(() => {
        setConnectionStatus('error');
      });
  }, []);

  const cancelPendingLoad = useCallback(() => {
    if (loadAbortControllerRef.current) {
      loadAbortControllerRef.current.abort();
      loadAbortControllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingLoad();
      pixelCacheRef.current.clear();
    };
  }, [cancelPendingLoad]);

  const loadPixelData = useCallback(
    async (studyUid: string, seriesUid: string, instanceUid: string) => {
      const cacheKey = `${studyUid}|${seriesUid}|${instanceUid}`;
      const cached = pixelCacheRef.current.get(cacheKey);
      if (cached) {
        return cached;
      }

      if (!apiClient) throw new Error('API client not initialized');

      cancelPendingLoad();
      loadAbortControllerRef.current = new AbortController();

      const pixelDataBuffer = await apiClient.getPixelData(studyUid, seriesUid, instanceUid);

      if (loadAbortControllerRef.current?.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const view = new DataView(pixelDataBuffer);
      const pixelCount = Math.floor(pixelDataBuffer.byteLength / 2);
      const pixelData = new Uint16Array(pixelCount);

      for (let i = 0; i < pixelCount; i++) {
        pixelData[i] = view.getUint16(i * 2, true);
      }

      if (pixelCacheRef.current.size > 50) {
        const firstKey = pixelCacheRef.current.keys().next().value;
        if (firstKey) {
          pixelCacheRef.current.delete(firstKey);
        }
      }
      pixelCacheRef.current.set(cacheKey, pixelData);

      return pixelData;
    },
    [apiClient, cancelPendingLoad]
  );

  const processPendingSlice = useCallback(async () => {
    if (isLoadingRef.current || pendingSliceRef.current === null) return;

    const targetIndex = pendingSliceRef.current;
    pendingSliceRef.current = null;

    if (!selectedStudy || !selectedSeries || !apiClient) return;

    const seriesInstances = instances[selectedSeries] || [];
    if (targetIndex < 0 || targetIndex >= seriesInstances.length) return;

    const targetInstance = seriesInstances[targetIndex];
    isLoadingRef.current = true;
    setLoading(true);
    setCurrentSliceIndex(targetIndex);
    setSelectedInstance(targetInstance.uid);

    try {
      const pixelData = await loadPixelData(selectedStudy, selectedSeries, targetInstance.uid);

      const expectedPixels = (targetInstance.columns || 512) * (targetInstance.rows || 512);
      if (pixelData.length < expectedPixels) {
        console.warn(`Pixel data mismatch: expected ${expectedPixels}, got ${pixelData.length}`);
      }

      const image: DicomImageData = {
        tags: {},
        width: targetInstance.columns || 512,
        height: targetInstance.rows || 512,
        bitsAllocated: 16,
        bitsStored: targetInstance.bitsStored || 12,
        pixelData,
      };

      setImageData(image);
      setUseLocalFile(false);

      if (prefetchManagerRef.current) {
        const pm = prefetchManagerRef.current;
        pm.setTotalFrames(seriesInstances.length);
        pm.setFrameDataProvider(async (idx: number) => {
          if (idx < 0 || idx >= seriesInstances.length) return null;
          const inst = seriesInstances[idx];
          try {
            const pd = await loadPixelData(selectedStudy, selectedSeries, inst.uid);
            return {
              pixelData: pd,
              width: inst.columns || 512,
              height: inst.rows || 512,
              bitsStored: inst.bitsStored || 12,
            };
          } catch {
            return null;
          }
        });
        pm.requestPrefetch(targetIndex);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        console.log('Pixel load aborted');
      } else {
        console.error('Failed to load pixel data:', error);
      }
    } finally {
      isLoadingRef.current = false;
      setLoading(false);
      loadAbortControllerRef.current = null;

      if (pendingSliceRef.current !== null) {
        setTimeout(processPendingSlice, 0);
      }
    }
  }, [selectedStudy, selectedSeries, apiClient, instances, loadPixelData]);

  useEffect(() => {
    if (pendingSliceRef.current !== null && !isLoadingRef.current) {
      processPendingSlice();
    }
  }, [pendingSliceRef.current, isLoadingRef.current, processPendingSlice]);

  const handleSelectStudy = useCallback(
    async (uid: string) => {
      cancelPendingLoad();
      setSelectedStudy(uid);
      setSelectedSeries(null);
      setSelectedInstance(null);
      setImageData(null);
      pixelCacheRef.current.clear();
      if (prefetchManagerRef.current) {
        prefetchManagerRef.current.clear();
      }

      if (apiClient) {
        try {
          const seriesList = await apiClient.getSeries(uid);
          setSeries((prev) => ({ ...prev, [uid]: seriesList }));
        } catch (error) {
          console.error('Failed to load series:', error);
        }
      }
    },
    [apiClient, cancelPendingLoad]
  );

  const handleSelectSeries = useCallback(
    async (uid: string) => {
      cancelPendingLoad();
      setSelectedSeries(uid);
      setSelectedInstance(null);
      setImageData(null);
      pixelCacheRef.current.clear();
      if (prefetchManagerRef.current) {
        prefetchManagerRef.current.clear();
      }

      if (apiClient && selectedStudy) {
        try {
          const instanceList = await apiClient.getInstances(selectedStudy, uid);
          setInstances((prev) => ({ ...prev, [uid]: instanceList }));
          if (instanceList.length > 0) {
            pendingSliceRef.current = 0;
          }
        } catch (error) {
          console.error('Failed to load instances:', error);
        }
      }
    },
    [apiClient, selectedStudy, cancelPendingLoad]
  );

  const handleSelectInstance = useCallback(
    async (uid: string) => {
      if (!selectedSeries) return;

      const seriesInstances = instances[selectedSeries] || [];
      const idx = seriesInstances.findIndex((i) => i.uid === uid);
      if (idx >= 0) {
        pendingSliceRef.current = idx;
      }
    },
    [selectedSeries, instances]
  );

  const handleSliceChange = useCallback(
    (index: number) => {
      if (!selectedSeries) return;

      const seriesInstances = instances[selectedSeries] || [];
      if (index < 0 || index >= seriesInstances.length) return;

      pendingSliceRef.current = index;
    },
    [selectedSeries, instances]
  );

  const handleFileUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        setLoading(true);
        try {
          const reader = new FileReader();
          reader.onload = (event) => {
            const buffer = event.target?.result as ArrayBuffer;
            try {
              const dicomData = parseDicom(buffer);
              setImageData(dicomData);
              setCurrentSliceIndex(0);
              setUseLocalFile(true);
            } catch (error) {
              console.error('Parse failed:', error);
              alert('DICOM 文件解析失败，请检查文件格式');
            }
            setLoading(false);
          };
          reader.onerror = () => {
            setLoading(false);
            alert('文件读取失败');
          };
          reader.readAsArrayBuffer(file);
        } catch (error) {
          setLoading(false);
          console.error('File upload error:', error);
          alert('文件处理失败');
        }
      }
    },
    []
  );

  return (
    <div
      style={{
        display: 'flex',
        height: '100vh',
        backgroundColor: '#0f0f1a',
        overflow: 'hidden',
      }}
    >
      <StudyBrowser
        studies={studies}
        series={series}
        instances={instances}
        selectedStudy={selectedStudy}
        selectedSeries={selectedSeries}
        selectedInstance={selectedInstance}
        onSelectStudy={handleSelectStudy}
        onSelectSeries={handleSelectSeries}
        onSelectInstance={handleSelectInstance}
      />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            padding: '12px 20px',
            backgroundColor: '#1a1a2e',
            borderBottom: '1px solid #333',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <span
              style={{
                color: connectionStatus === 'connected' ? '#4caf50' : connectionStatus === 'error' ? '#f44336' : '#ff9800',
                fontSize: '14px',
              }}
            >
              ● {connectionStatus === 'connected' ? '已连接到 PACS' : connectionStatus === 'error' ? '连接失败' : '连接中...'}
            </span>
          </div>

          <label
            style={{
              padding: '8px 16px',
              backgroundColor: '#4caf50',
              color: '#fff',
              borderRadius: '4px',
              cursor: 'pointer',
              fontSize: '14px',
              transition: 'background-color 0.2s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#45a049';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#4caf50';
            }}
          >
            上传 DICOM 文件
            <input
              type="file"
              accept=".dcm,.dicom"
              onChange={handleFileUpload}
              style={{ display: 'none' }}
            />
          </label>
        </div>

        <div style={{ flex: 1, position: 'relative' }}>
          {loading && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'rgba(0,0,0,0.8)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 100,
              }}
            >
              <div style={{ color: '#fff', fontSize: '18px' }}>加载中...</div>
            </div>
          )}

          {imageData ? (
            <DicomViewer
              imageData={imageData}
              currentSlice={currentSliceIndex}
              totalSlices={instances[selectedSeries || '']?.length || 1}
              onSliceChange={handleSliceChange}
              prefetchManager={useLocalFile ? null : prefetchManagerRef.current}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                color: '#666',
              }}
            >
              <div style={{ fontSize: '64px', marginBottom: '16px' }}>🩻</div>
              <div style={{ fontSize: '18px', marginBottom: '8px' }}>选择检查或上传 DICOM 文件</div>
              <div style={{ fontSize: '14px', color: '#444' }}>
                支持鼠标滚轮翻页 | Shift+拖动调窗宽窗位
              </div>
            </div>
          )}
        </div>

        <div
          style={{
            padding: '8px 20px',
            backgroundColor: '#1a1a2e',
            borderTop: '1px solid #333',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: '#888',
            fontSize: '12px',
            gap: '16px',
          }}
        >
          <span>协议: 自定义二进制握手 + WADO-RS (支持 Range 分块请求)</span>
          <span style={{ textAlign: 'right' }}>
            解析: {useLocalFile ? '本地 JavaScript' : 'LRU帧缓存 + 异步预解码(±5帧)'}
            <span style={{ marginLeft: '8px', color: '#4caf50' }}>
              ✅ LRU Cache
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

export default App;
