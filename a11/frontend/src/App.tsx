import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { ConfigProvider, theme } from 'antd';
import MainLayout from '@/components/Layout/MainLayout';
import Dashboard from '@/pages/Dashboard';
import DeviceConfig from '@/pages/DeviceConfig';
import Settings from '@/pages/Settings';

export default function App() {
  return (
    <ConfigProvider
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#165DFF',
          colorSuccess: '#00B42A',
          colorWarning: '#FF7D00',
          colorError: '#F53F3F',
          colorInfo: '#165DFF',
          colorBgBase: '#141414',
          colorBgContainer: '#212121',
          colorBgElevated: '#303030',
          colorBorder: '#424242',
          colorText: '#E0E0E0',
          colorTextSecondary: '#9E9E9E',
          colorTextPlaceholder: '#757575',
          borderRadius: 0,
          fontFamily: '"Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          fontFamilyCode: '"JetBrains Mono", "Fira Code", Consolas, monospace',
        },
        components: {
          Button: {
            borderRadius: 0,
            controlHeight: 36,
          },
          Input: {
            borderRadius: 0,
            controlHeight: 36,
          },
          InputNumber: {
            borderRadius: 0,
            controlHeight: 36,
          },
          Select: {
            borderRadius: 0,
            controlHeight: 36,
          },
          Form: {
            labelColor: '#E0E0E0',
          },
          Table: {
            borderRadius: 0,
            headerBg: '#303030',
            rowHoverBg: '#303030',
            borderColor: '#424242',
          },
          Modal: {
            borderRadius: 0,
            headerBg: '#303030',
            contentBg: '#212121',
            footerBg: '#212121',
          },
          Card: {
            borderRadius: 0,
            headerBg: '#303030',
          },
          Tag: {
            borderRadius: 0,
          },
          Switch: {
            handleSize: 18,
            trackHeight: 22,
          },
        },
      }}
    >
      <Router>
        <Routes>
          <Route element={<MainLayout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/devices" element={<DeviceConfig />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </Router>
    </ConfigProvider>
  );
}
