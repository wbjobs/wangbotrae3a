import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Settings,
  Cpu,
  Menu,
  X,
  Wifi,
  WifiOff,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useDeviceStore } from '@/store/deviceStore';

const menuItems = [
  { path: '/', icon: LayoutDashboard, label: '实时监控' },
  { path: '/devices', icon: Cpu, label: '设备配置' },
  { path: '/settings', icon: Settings, label: '系统设置' },
];

const pageTitles: Record<string, string> = {
  '/': '实时监控',
  '/devices': '设备配置',
  '/settings': '系统设置',
};

export default function MainLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const wsStatus = useDeviceStore((state) => state.wsStatus);

  const getWsStatusConfig = () => {
    switch (wsStatus) {
      case 'connected':
        return {
          icon: Wifi,
          dotClass: 'status-dot status-dot-online',
          text: '已连接',
          textClass: 'text-status-success',
        };
      case 'connecting':
        return {
          icon: Loader2,
          dotClass: 'status-dot bg-status-warning animate-pulse',
          text: '连接中',
          textClass: 'text-status-warning',
        };
      case 'error':
        return {
          icon: AlertTriangle,
          dotClass: 'status-dot status-dot-error',
          text: '连接错误',
          textClass: 'text-status-error',
        };
      default:
        return {
          icon: WifiOff,
          dotClass: 'status-dot status-dot-offline',
          text: '未连接',
          textClass: 'text-industrial-400',
        };
    }
  };

  const wsConfig = getWsStatusConfig();
  const WsIcon = wsConfig.icon;
  const currentPageTitle = pageTitles[location.pathname] || '工业物联网数据采集系统';

  return (
    <div className="flex h-screen bg-industrial-900 overflow-hidden">
      <aside
        className={cn(
          'bg-industrial-800 border-r border-industrial-700 flex flex-col transition-all duration-300',
          collapsed ? 'w-16' : 'w-60'
        )}
      >
        <div className="h-16 flex items-center justify-between px-4 border-b border-industrial-700">
          {!collapsed && (
            <span className="font-semibold text-lg text-white truncate">
              IIoT Gateway
            </span>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="p-2 hover:bg-industrial-700 rounded transition-colors"
          >
            {collapsed ? (
              <Menu className="w-5 h-5 text-gray-400" />
            ) : (
              <X className="w-5 h-5 text-gray-400" />
            )}
          </button>
        </div>

        <nav className="flex-1 py-4">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            return (
              <div
                key={item.path}
                onClick={() => navigate(item.path)}
                className={cn('nav-item', isActive && 'active')}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                {!collapsed && <span>{item.label}</span>}
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 bg-industrial-800 border-b border-industrial-700 flex items-center justify-between px-6">
          <h1 className="text-xl font-semibold text-white">{currentPageTitle}</h1>
          <div className="flex items-center gap-2">
            <span className={wsConfig.dotClass} />
            <WsIcon
              className={cn(
                'w-4 h-4',
                wsStatus === 'connecting' && 'animate-spin'
              )}
            />
            <span className={cn('text-sm', wsConfig.textClass)}>{wsConfig.text}</span>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-6 grid-bg animate-fade-in">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
