import { useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';
import { useDeviceStore } from '@/store/deviceStore';
import DeviceCard from './DeviceCard';
import DataChart from './DataChart';
import ReplayStatusPanel from './ReplayStatusPanel';

export default function Dashboard() {
  const {
    devices,
    latestData,
    dataPoints,
    loading,
    error,
    fetchDevices,
    fetchLatestData,
    connectWebSocket,
    disconnectWebSocket,
    setError,
  } = useDeviceStore();

  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  useEffect(() => {
    fetchDevices();
    fetchLatestData();
    connectWebSocket();

    return () => {
      disconnectWebSocket();
    };
  }, [fetchDevices, fetchLatestData, connectWebSocket, disconnectWebSocket]);

  useEffect(() => {
    if (devices.length > 0 && !selectedDeviceId) {
      setSelectedDeviceId(devices[0].id);
    }
  }, [devices, selectedDeviceId]);

  if (loading && devices.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center text-gray-400">
          <div className="animate-spin w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full mx-auto mb-4" />
          <p>加载中...</p>
        </div>
      </div>
    );
  }

  if (error && devices.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <p className="text-status-error mb-4">{error}</p>
          <button
            onClick={() => {
              setError(null);
              fetchDevices();
              fetchLatestData();
            }}
            className="industrial-btn-primary"
          >
            重试
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ReplayStatusPanel />

      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">设备状态</h2>
          <span className="text-sm text-gray-400">
            共 {devices.length} 台设备
          </span>
        </div>

        {devices.length === 0 ? (
          <div className="industrial-card p-12 text-center">
            <Cpu className="w-16 h-16 text-industrial-600 mx-auto mb-4" />
            <p className="text-gray-400 mb-2">暂无设备</p>
            <p className="text-sm text-industrial-500">
              请前往设备配置页面添加设备
            </p>
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-4 -mx-2 px-2">
            {devices.map((device, index) => (
              <DeviceCard
                key={device.id}
                device={device}
                latestData={latestData}
                index={index}
              />
            ))}
          </div>
        )}
      </div>

      <div className="min-h-[450px]">
        <DataChart
          devices={devices}
          selectedDeviceId={selectedDeviceId}
          dataPoints={dataPoints}
          onDeviceChange={setSelectedDeviceId}
        />
      </div>
    </div>
  );
}
