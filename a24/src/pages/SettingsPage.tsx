import { useState } from 'react';
import { FolderOpen, Save, Moon, Sun, Shield, HardDrive, Info } from 'lucide-react';

export function SettingsPage() {
  const [settings, setSettings] = useState({
    modelPath: './models',
    knowledgePath: './data/knowledge',
    theme: 'dark' as 'light' | 'dark',
    autoStartRAG: true,
    autoLoadModel: false
  });

  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="min-h-screen bg-gray-950 p-8">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white mb-2">系统设置</h1>
          <p className="text-gray-400">配置应用程序的各项参数</p>
        </div>

        <div className="space-y-6">
          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <HardDrive size={20} />
              存储路径
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-gray-400 text-sm mb-2">模型存储路径</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={settings.modelPath}
                    onChange={(e) => setSettings({ ...settings, modelPath: e.target.value })}
                    className="flex-1 px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500 transition-colors"
                  />
                  <button className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg transition-colors">
                    <FolderOpen size={18} />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-gray-400 text-sm mb-2">知识库存储路径</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={settings.knowledgePath}
                    onChange={(e) => setSettings({ ...settings, knowledgePath: e.target.value })}
                    className="flex-1 px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500 transition-colors"
                  />
                  <button className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg transition-colors">
                    <FolderOpen size={18} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Moon size={20} />
              外观设置
            </h2>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-white font-medium">主题模式</h3>
                <p className="text-gray-500 text-sm">选择应用程序的显示主题</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setSettings({ ...settings, theme: 'light' })}
                  className={`p-3 rounded-lg transition-colors ${
                    settings.theme === 'light'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                  }`}
                >
                  <Sun size={20} />
                </button>
                <button
                  onClick={() => setSettings({ ...settings, theme: 'dark' })}
                  className={`p-3 rounded-lg transition-colors ${
                    settings.theme === 'dark'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                  }`}
                >
                  <Moon size={20} />
                </button>
              </div>
            </div>
          </div>

          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Shield size={20} />
              启动选项
            </h2>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-white font-medium">自动启动 RAG 服务</h3>
                  <p className="text-gray-500 text-sm">应用启动时自动启动 Python RAG 子进程</p>
                </div>
                <button
                  onClick={() => setSettings({ ...settings, autoStartRAG: !settings.autoStartRAG })}
                  className={`relative w-12 h-6 rounded-full transition-colors ${
                    settings.autoStartRAG ? 'bg-blue-600' : 'bg-gray-700'
                  }`}
                >
                  <div
                    className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-transform ${
                      settings.autoStartRAG ? 'translate-x-7' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-white font-medium">自动加载模型</h3>
                  <p className="text-gray-500 text-sm">应用启动时自动加载上次使用的模型</p>
                </div>
                <button
                  onClick={() => setSettings({ ...settings, autoLoadModel: !settings.autoLoadModel })}
                  className={`relative w-12 h-6 rounded-full transition-colors ${
                    settings.autoLoadModel ? 'bg-blue-600' : 'bg-gray-700'
                  }`}
                >
                  <div
                    className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-transform ${
                      settings.autoLoadModel ? 'translate-x-7' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Info size={20} />
              关于
            </h2>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">应用版本</span>
                <span className="text-white">1.0.0</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Electron</span>
                <span className="text-white">28.2.0</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">React</span>
                <span className="text-white">18.3.1</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">架构说明</span>
                <span className="text-white">三级进程架构</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8 flex justify-end">
          <button
            onClick={handleSave}
            className="flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors font-medium"
          >
            <Save size={18} />
            {saved ? '已保存' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
}
