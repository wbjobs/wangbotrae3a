import { useEffect, useRef } from 'react';
import { Wifi, WifiOff, RefreshCw, Database, Send, Clock, Play } from 'lucide-react';
import { useDeviceStore } from '@/store/deviceStore';
import type { ReplayStatus } from '@/types';

export default function ReplayStatusPanel() {
  const { replayStatus, fetchReplayStatus, triggerReplay } = useDeviceStore();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetchReplayStatus();
    intervalRef.current = setInterval(fetchReplayStatus, 3000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchReplayStatus]);

  const status = replayStatus || ({} as ReplayStatus);

  const progressPercent = Math.min(status.replayProgress || 0, 100);

  const formatTime = (sec: number) => {
    if (sec <= 0) return '--';
    if (sec < 60) return `${sec}秒`;
    return `${Math.floor(sec / 60)}分${sec % 60}秒`;
  };

  const formatTimestamp = (ts?: string) => {
    if (!ts) return '--';
    return new Date(ts).toLocaleString('zh-CN');
  };

  return (
    <div className="industrial-card p-5 space-y-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-white flex items-center gap-2">
          <Database className="w-5 h-5 text-primary-400" />
          数据补发状态
        </h3>
        <div className="flex items-center gap-2">
          {status.mqttOnline ? (
            <span className="flex items-center gap-1.5 text-status-success text-sm">
              <Wifi className="w-4 h-4" />
              <span>Broker 在线</span>
              <span className="status-dot status-dot-online" />
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-status-error text-sm">
              <WifiOff className="w-4 h-4" />
              <span>Broker 离线</span>
              <span className="status-dot status-dot-error" />
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-3">
        <StatCard
          icon={<Database className="w-4 h-4" />}
          label="待补发队列"
          value={status.pendingCount ?? 0}
          color="text-status-warning"
          bgColor="bg-status-warning/10"
        />
        <StatCard
          icon={<Send className="w-4 h-4" />}
          label="已补发"
          value={status.replayedCount ?? 0}
          color="text-status-success"
          bgColor="bg-status-success/10"
        />
        <StatCard
          icon={<Database className="w-4 h-4" />}
          label="总缓存数"
          value={status.totalCached ?? 0}
          color="text-primary-400"
          bgColor="bg-primary-500/10"
        />
        <StatCard
          icon={<Clock className="w-4 h-4" />}
          label="预计剩余"
          value={formatTime(status.estimatedTimeSec ?? 0)}
          color="text-industrial-300"
          bgColor="bg-industrial-700"
          isText
        />
      </div>

      {(status.totalCached ?? 0) > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-400">补发进度</span>
            <span className="font-mono text-primary-400">
              {progressPercent.toFixed(1)}%
            </span>
          </div>
          <div className="w-full h-2 bg-industrial-700 rounded-full overflow-hidden">
            <div
              className="h-full transition-all duration-500 ease-out rounded-full"
              style={{
                width: `${progressPercent}%`,
                background: status.replaying
                  ? 'linear-gradient(90deg, #165DFF, #408EFF)'
                  : progressPercent >= 100
                    ? '#00B42A'
                    : '#165DFF',
              }}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-between pt-1">
        <div className="text-xs text-industrial-400">
          {status.replaying ? (
            <span className="flex items-center gap-1 text-primary-400">
              <RefreshCw className="w-3 h-3 animate-spin" />
              正在补发中...
            </span>
          ) : (
            <span>
              上次补发: {formatTimestamp(status.lastReplayTime)}
            </span>
          )}
        </div>

        <button
          onClick={triggerReplay}
          disabled={status.replaying || status.mqttOnline === false || (status.pendingCount ?? 0) === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-primary-500/20 border border-primary-500/50 text-primary-400 rounded-none transition-all duration-200 hover:bg-primary-500/30 hover:border-primary-400 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-primary-500/20"
        >
          <Play className="w-3 h-3" />
          手动补发
        </button>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  color,
  bgColor,
  isText = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  color: string;
  bgColor: string;
  isText?: boolean;
}) {
  return (
    <div className={`${bgColor} p-3 border border-industrial-700/50`}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className={`${color}`}>{icon}</span>
        <span className="text-xs text-industrial-400">{label}</span>
      </div>
      <div className={`${color} ${isText ? 'text-base' : 'data-value text-xl'}`}>
        {isText ? value : (value as number).toLocaleString()}
      </div>
    </div>
  );
}
