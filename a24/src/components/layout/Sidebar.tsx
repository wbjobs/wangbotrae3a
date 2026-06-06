import { MessageSquare, Database, Cpu, Settings, Bot } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';

export function Sidebar() {
  const location = useLocation();

  const isChatPage = location.pathname === '/' || location.pathname.startsWith('/chat');

  if (isChatPage) {
    return null;
  }

  const navItems = [
    { path: '/chat', label: '聊天对话', icon: MessageSquare },
    { path: '/knowledge', label: '知识库', icon: Database },
    { path: '/model', label: '模型配置', icon: Cpu },
    { path: '/settings', label: '系统设置', icon: Settings }
  ];

  return (
    <div className="w-64 bg-gray-900 border-r border-gray-700 flex flex-col h-full">
      <div className="p-6 border-b border-gray-800">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-600 rounded-lg">
            <Bot size={24} className="text-white" />
          </div>
          <div>
            <h1 className="text-white font-bold text-lg">离线 AI 助手</h1>
            <p className="text-gray-500 text-xs">Enterprise Edition</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) =>
              `flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-white'
              }`
            }
          >
            <item.icon size={20} />
            <span className="font-medium">{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-gray-800">
        <div className="flex items-center gap-3">
          <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
          <span className="text-gray-500 text-sm">系统运行中</span>
        </div>
      </div>
    </div>
  );
}
