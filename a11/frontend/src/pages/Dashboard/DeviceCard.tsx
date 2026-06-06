import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import type { DeviceConfig, DataPoint } from '@/types';
import { cn } from '@/lib/utils';

interface DeviceCardProps {
  device: DeviceConfig;
  latestData: Record<string, DataPoint>;
  index: number;
}

export default function DeviceCard({ device, latestData, index }: DeviceCardProps) {
  const [flashKeys, setFlashKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    const prevValues = new Map<string, number>();
    return () => {};
  }, []);

  useEffect(() => {
    const newFlashKeys = new Set<string>();
    device.registers.forEach((reg) => {
      const key = `${device.id}-${reg.id}`;
      const data = latestData[key];
      if (data) {
        newFlashKeys.add(key);
        setTimeout(() => {
          setFlashKeys((prev) => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        }, 500);
      }
    });
    setFlashKeys(newFlashKeys);
  }, [latestData, device.id, device.registers]);

  const getStatusDot = () => {
    switch (device.status) {
      case 'online':
        return <span className="status-dot status-dot-online" />;
      case 'error':
        return <span className="status-dot status-dot-error" />;
      default:
        return <span className="status-dot status-dot-offline" />;
    }
  };

  const getStatusText = () => {
    switch (device.status) {
      case 'online':
        return { text: '在线', class: 'text-status-success' };
      case 'error':
        return { text: '错误', class: 'text-status-error' };
      default:
        return { text: '离线', class: 'text-industrial-400' };
    }
  };

  const formatTime = (timestamp?: number) => {
    if (!timestamp) return '--';
    return new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false });
  };

  const statusText = getStatusText();
  const staggerClass = `animate-stagger-${Math.min(index + 1, 5)}` as const;

  return (
    <div
      className={cn(
        'industrial-card p-4 min-w-[280px] flex-shrink-0 animate-slide-up opacity-0',
        staggerClass
      )}
      style={{ animationFillMode: 'forwards' }}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {getStatusDot()}
          <h3 className="font-semibold text-white truncate">{device.name}</h3>
          <span className={cn('text-xs', statusText.class)}>({statusText.text})</span>
        </div>
      </div>

      <div className="space-y-1 text-sm text-gray-400 mb-3">
        <div className="flex justify-between">
          <span>IP地址:</span>
          <span className="font-mono text-gray-300">{device.ip}:{device.port}</span>
        </div>
        <div className="flex justify-between">
          <span>从机ID:</span>
          <span className="font-mono text-gray-300">{device.slaveId}</span>
        </div>
        <div className="flex justify-between">
          <span>采集间隔:</span>
          <span className="font-mono text-gray-300">{device.pollInterval}ms</span>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Clock className="w-3 h-3" />
            <span>最后更新:</span>
          </div>
          <span className="font-mono text-gray-300">{formatTime(device.lastUpdate)}</span>
        </div>
      </div>

      <div className="border-t border-industrial-700 pt-3">
        <div className="text-xs text-industrial-400 mb-2">寄存器数据</div>
        <div className="space-y-2">
          {device.registers.map((reg) => {
            const key = `${device.id}-${reg.id}`;
            const data = latestData[key];
            const isFlashing = flashKeys.has(key);

            return (
              <div
                key={reg.id}
                className={cn(
                  'flex justify-between items-center py-1 px-2 rounded transition-colors duration-300',
                  isFlashing && 'bg-primary-500/20'
                )}
              >
                <span className="text-gray-400 text-sm truncate flex-1">{reg.name}</span>
                <span className="font-mono text-white ml-2">
                  {data !== undefined ? (
                    <>
                      <span
                        className={cn(
                          'transition-all duration-300',
                          isFlashing && 'text-primary-400 scale-110'
                        )}
                      >
                        {data.value.toFixed(2)}
                      </span>
                      {reg.unit && (
                        <span className="text-industrial-400 ml-1 text-xs">
                          {reg.unit}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-industrial-500">--</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
