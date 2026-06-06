import React, { useState, useEffect } from 'react';
import { Routes, Route, Link } from 'react-router-dom';
import {
  Upload,
  Settings,
  Eye,
  GitCompare,
  Home,
  AlertCircle,
  Loader2,
  Paintbrush
} from 'lucide-react';
import { useAppStore } from './store.js';
import UploadPanel from './components/UploadPanel.jsx';
import ParameterPanel from './components/ParameterPanel.jsx';
import Viewer3D from './components/Viewer3D.jsx';
import CompareView from './components/CompareView.jsx';
import ProgressView from './components/ProgressView.jsx';
import MaterialBrushTool from './components/MaterialBrushTool.jsx';

function App() {
  const {
    taskId,
    taskStatus,
    error,
    fetchTaskStatus,
    reset
  } = useAppStore();

  const [activeTab, setActiveTab] = useState('upload');

  useEffect(() => {
    if (taskId && taskStatus !== 'completed' && taskStatus !== 'failed') {
      const interval = setInterval(() => {
        fetchTaskStatus(taskId);
      }, 2000);

      return () => clearInterval(interval);
    }
  }, [taskId, taskStatus, fetchTaskStatus]);

  const navItems = [
    { id: 'upload', label: '上传', icon: Upload, path: '/' },
    { id: 'brush', label: '材质笔刷', icon: Paintbrush, path: '/brush' },
    { id: 'params', label: '参数', icon: Settings, path: '/params' },
    { id: 'viewer', label: '3D预览', icon: Eye, path: '/viewer' },
    { id: 'compare', label: '对比', icon: GitCompare, path: '/compare' }
  ];

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col">
      <header className="bg-slate-800 border-b border-slate-700 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-primary-500 to-primary-700 rounded-lg flex items-center justify-center">
              <Eye className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold">可微分渲染材质逆向估计</h1>
              <p className="text-sm text-slate-400">Differentiable Rendering Material Estimation</p>
            </div>
          </div>

          {taskId && (
            <div className="flex items-center gap-2 px-4 py-2 bg-slate-700 rounded-lg">
              <span className="text-sm text-slate-400">任务ID:</span>
              <code className="text-sm text-primary-400 font-mono">{taskId.slice(0, 8)}...</code>
            </div>
          )}

          <button
            onClick={reset}
            className="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-sm transition-colors flex items-center gap-2"
          >
            <Home className="w-4 h-4" />
            重置
          </button>
        </div>
      </header>

      {error && (
        <div className="bg-red-900/50 border-b border-red-700 px-6 py-3">
          <div className="max-w-7xl mx-auto flex items-center gap-2 text-red-200">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <span className="text-sm">{error}</span>
          </div>
        </div>
      )}

      <nav className="bg-slate-800/50 border-b border-slate-700">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex gap-1">
            {navItems.map((item) => (
              <Link
                key={item.id}
                to={item.path}
                onClick={() => setActiveTab(item.id)}
                className={`px-4 py-3 flex items-center gap-2 text-sm font-medium transition-colors border-b-2 ${
                  activeTab === item.id
                    ? 'border-primary-500 text-primary-400'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </nav>

      <main className="flex-1 max-w-7xl mx-auto w-full px-6 py-6">
        {(taskStatus === 'processing' || taskStatus === 'started' || taskStatus === 'pending') && (
          <div className="mb-6">
            <ProgressView />
          </div>
        )}

        <Routes>
          <Route path="/" element={<UploadPanel />} />
          <Route path="/brush" element={<MaterialBrushTool />} />
          <Route path="/params" element={<ParameterPanel />} />
          <Route path="/viewer" element={<Viewer3D />} />
          <Route path="/compare" element={<CompareView />} />
        </Routes>
      </main>

      <footer className="bg-slate-800 border-t border-slate-700 px-6 py-4">
        <div className="max-w-7xl mx-auto text-center text-sm text-slate-500">
          可微分渲染材质逆向估计服务 v1.0.0 | 基于 PyTorch + FastAPI + React/Three.js
        </div>
      </footer>
    </div>
  );
}

export default App;
