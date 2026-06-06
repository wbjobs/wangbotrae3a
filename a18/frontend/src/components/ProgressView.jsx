import React from 'react';
import { Loader2, Activity, CheckCircle, XCircle } from 'lucide-react';
import { useAppStore } from '../store.js';

function ProgressView() {
  const {
    taskStatus,
    taskProgress,
    taskMessage,
    results
  } = useAppStore();

  const statusConfig = {
    pending: {
      icon: Loader2,
      color: 'text-slate-400',
      bgColor: 'bg-slate-700'
    },
    started: {
      icon: Loader2,
      color: 'text-yellow-400',
      bgColor: 'bg-yellow-900/30'
    },
    processing: {
      icon: Activity,
      color: 'text-blue-400',
      bgColor: 'bg-blue-900/30'
    },
    completed: {
      icon: CheckCircle,
      color: 'text-green-400',
      bgColor: 'bg-green-900/30'
    },
    failed: {
      icon: XCircle,
      color: 'text-red-400',
      bgColor: 'bg-red-900/30'
    }
  };

  const config = statusConfig[taskStatus] || statusConfig.pending;
  const StatusIcon = config.icon;

  const displayProgress = taskStatus === 'completed' ? 100 : taskProgress;

  return (
    <div className={`rounded-xl border border-slate-700 overflow-hidden ${config.bgColor}`}>
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg ${config.bgColor}`}>
              <StatusIcon className={`w-5 h-5 ${config.color} ${taskStatus === 'processing' || taskStatus === 'started' ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <h3 className="font-medium text-slate-200">
                {taskStatus === 'pending' && '任务等待中...'}
                {taskStatus === 'started' && '任务启动中...'}
                {taskStatus === 'processing' && '优化进行中'}
                {taskStatus === 'completed' && '任务完成'}
                {taskStatus === 'failed' && '任务失败'}
              </h3>
              <p className="text-sm text-slate-400">{taskMessage}</p>
            </div>
          </div>

          <div className="text-right">
            <span className="text-2xl font-bold text-slate-200">{displayProgress}%</span>
          </div>
        </div>

        <div className="relative h-2 bg-slate-700 rounded-full overflow-hidden">
          <div
            className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${
              taskStatus === 'completed'
                ? 'bg-gradient-to-r from-green-500 to-emerald-400'
                : taskStatus === 'failed'
                ? 'bg-gradient-to-r from-red-500 to-rose-400'
                : 'bg-gradient-to-r from-primary-500 to-primary-400'
            }`}
            style={{ width: `${displayProgress}%` }}
          />
        </div>

        {results?.loss_history && results.loss_history.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-700">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-400">最终 Loss:</span>
              <span className="font-mono text-slate-200">
                {results.final_loss !== undefined ? results.final_loss.toFixed(6) : '-'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default ProgressView;
