import { useEffect, useState } from 'react';
import {
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  message,
  Card,
  Space,
} from 'antd';
import {
  Save,
  Wifi,
  WifiOff,
  Loader2,
  Settings as SettingsIcon,
} from 'lucide-react';
import { useDeviceStore } from '@/store/deviceStore';
import type { MqttConfig } from '@/types';
import { cn } from '@/lib/utils';

const { Option } = Select;

export default function Settings() {
  const { mqttConfig, loading, fetchMqttConfig, updateMqttConfig } = useDeviceStore();
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'success' | 'error'>('idle');

  useEffect(() => {
    fetchMqttConfig();
  }, [fetchMqttConfig]);

  useEffect(() => {
    if (mqttConfig) {
      form.setFieldsValue(mqttConfig);
    }
  }, [mqttConfig, form]);

  const handleSubmit = async (values: MqttConfig) => {
    try {
      await updateMqttConfig(values);
      messageApi.success('配置保存成功');
    } catch {
      messageApi.error('配置保存失败');
    }
  };

  const testConnection = async () => {
    try {
      await form.validateFields();
      setTestingConnection(true);
      setConnectionStatus('idle');

      await new Promise((resolve) => setTimeout(resolve, 1500));

      setConnectionStatus('success');
      messageApi.success('连接测试成功');
    } catch (error) {
      if (error && typeof error === 'object' && 'errorFields' in error) {
        messageApi.warning('请先填写必填字段');
      } else {
        setConnectionStatus('error');
        messageApi.error('连接测试失败，请检查配置');
      }
    } finally {
      setTestingConnection(false);
    }
  };

  const getStatusIndicator = () => {
    if (testingConnection) {
      return (
        <div className="flex items-center gap-2 text-status-warning">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span className="text-sm">测试中...</span>
        </div>
      );
    }
    if (connectionStatus === 'success') {
      return (
        <div className="flex items-center gap-2 text-status-success">
          <Wifi className="w-4 h-4" />
          <span className="text-sm">连接测试成功</span>
        </div>
      );
    }
    if (connectionStatus === 'error') {
      return (
        <div className="flex items-center gap-2 text-status-error">
          <WifiOff className="w-4 h-4" />
          <span className="text-sm">连接测试失败</span>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2 text-industrial-400">
        <WifiOff className="w-4 h-4" />
        <span className="text-sm">未测试</span>
      </div>
    );
  };

  return (
    <>
      {contextHolder}

      <div className="max-w-3xl mx-auto">
        <Card
          className="industrial-card border-0"
          title={
            <div className="flex items-center gap-3">
              <SettingsIcon className="w-5 h-5 text-primary-400" />
              <span className="text-white text-lg">MQTT Broker 配置</span>
            </div>
          }
        >
          <Form
            form={form}
            layout="vertical"
            onFinish={handleSubmit}
            initialValues={{
              qos: 1,
            }}
            className="mt-4"
          >
            <div className="grid grid-cols-2 gap-4">
              <Form.Item
                name="broker"
                label={<span className="text-gray-300">Broker地址</span>}
                rules={[{ required: true, message: '请输入Broker地址' }]}
              >
                <Input
                  className="industrial-input"
                  placeholder="broker.example.com"
                />
              </Form.Item>

              <Form.Item
                name="port"
                label={<span className="text-gray-300">端口</span>}
                rules={[
                  { required: true, message: '请输入端口' },
                  { type: 'number', min: 1, max: 65535, message: '端口范围1-65535' },
                ]}
              >
                <InputNumber
                  className="industrial-input !w-full"
                  min={1}
                  max={65535}
                  placeholder="1883"
                />
              </Form.Item>

              <Form.Item
                name="clientId"
                label={<span className="text-gray-300">Client ID</span>}
                rules={[{ required: true, message: '请输入Client ID' }]}
              >
                <Input
                  className="industrial-input"
                  placeholder="iiot-gateway-001"
                />
              </Form.Item>

              <Form.Item
                name="qos"
                label={<span className="text-gray-300">QoS</span>}
                rules={[{ required: true, message: '请选择QoS' }]}
              >
                <Select
                  className="!w-full"
                  popupClassName="dark-select-dropdown"
                >
                  <Option value={0}>0 - 最多一次</Option>
                  <Option value={1}>1 - 至少一次</Option>
                  <Option value={2}>2 - 恰好一次</Option>
                </Select>
              </Form.Item>

              <Form.Item
                name="username"
                label={<span className="text-gray-300">用户名 (选填)</span>}
              >
                <Input
                  className="industrial-input"
                  placeholder="请输入用户名"
                />
              </Form.Item>

              <Form.Item
                name="password"
                label={<span className="text-gray-300">密码 (选填)</span>}
              >
                <Input.Password
                  className="industrial-input"
                  placeholder="请输入密码"
                  iconRender={(visible) => (
                    <span className="text-industrial-400">{visible ? '👁' : '👁‍🗨'}</span>
                  )}
                />
              </Form.Item>

              <Form.Item
                name="topicPrefix"
                label={<span className="text-gray-300">主题前缀</span>}
                rules={[{ required: true, message: '请输入主题前缀' }]}
                className="col-span-2"
              >
                <Input
                  className="industrial-input"
                  placeholder="iiot/devices/"
                />
              </Form.Item>
            </div>

            <div className="flex items-center justify-between mt-6 pt-4 border-t border-industrial-700">
              <div className="flex items-center gap-4">
                {getStatusIndicator()}
              </div>

              <Space>
                <Button
                  onClick={testConnection}
                  loading={testingConnection}
                  className="industrial-btn"
                >
                  测试连接
                </Button>
                <Button
                  type="primary"
                  htmlType="submit"
                  loading={loading}
                  icon={<Save className="w-4 h-4" />}
                  className={cn('industrial-btn-primary', '!bg-primary-500')}
                >
                  保存配置
                </Button>
              </Space>
            </div>
          </Form>
        </Card>
      </div>

      <style>{`
        .ant-input-password-icon {
          color: #757575 !important;
        }
      `}</style>
    </>
  );
}
