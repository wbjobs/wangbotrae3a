import { useState } from 'react';
import {
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
  Button,
  Space,
} from 'antd';
import { Plus, Trash2 } from 'lucide-react';
import type { DeviceConfig, RegisterConfig } from '@/types';
import { cn } from '@/lib/utils';

interface DeviceFormProps {
  open: boolean;
  editingDevice: DeviceConfig | null;
  onCancel: () => void;
  onSubmit: (values: Omit<DeviceConfig, 'id' | 'status' | 'lastUpdate'>) => void;
}

interface RegisterFormItem {
  key: string;
  name: string;
  address: number;
  quantity: number;
  dataType: RegisterConfig['dataType'];
  unit: string;
}

const { Option } = Select;

export default function DeviceForm({
  open,
  editingDevice,
  onCancel,
  onSubmit,
}: DeviceFormProps) {
  const [form] = Form.useForm();
  const [registers, setRegisters] = useState<RegisterFormItem[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const handleOpenChange = (isOpen: boolean) => {
    if (isOpen) {
      if (editingDevice) {
        form.setFieldsValue({
          name: editingDevice.name,
          ip: editingDevice.ip,
          port: editingDevice.port,
          slaveId: editingDevice.slaveId,
          pollInterval: editingDevice.pollInterval,
          enabled: editingDevice.enabled,
        });
        setRegisters(
          editingDevice.registers.map((r) => ({
            key: r.id,
            name: r.name,
            address: r.address,
            quantity: r.quantity,
            dataType: r.dataType,
            unit: r.unit,
          }))
        );
      } else {
        form.resetFields();
        form.setFieldsValue({
          port: 502,
          slaveId: 1,
          pollInterval: 1000,
          enabled: true,
        });
        setRegisters([]);
      }
    }
  };

  const addRegister = () => {
    const newRegister: RegisterFormItem = {
      key: `new-${Date.now()}`,
      name: '',
      address: 0,
      quantity: 1,
      dataType: 'uint16',
      unit: '',
    };
    setRegisters([...registers, newRegister]);
  };

  const removeRegister = (key: string) => {
    setRegisters(registers.filter((r) => r.key !== key));
  };

  const updateRegister = (key: string, field: keyof RegisterFormItem, value: unknown) => {
    setRegisters(
      registers.map((r) => (r.key === key ? { ...r, [field]: value } : r))
    );
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const values = await form.validateFields();

      if (registers.length === 0) {
        form.setFields([
          {
            name: 'registers',
            errors: ['至少配置一个寄存器'],
          },
        ]);
        return;
      }

      const registerErrors = registers.some(
        (r) => !r.name || r.address < 0 || r.quantity < 1
      );
      if (registerErrors) {
        return;
      }

      const deviceData = {
        ...values,
        registers: registers.map((r) => ({
          id: r.key.startsWith('new-') ? '' : r.key,
          name: r.name,
          address: r.address,
          quantity: r.quantity,
          dataType: r.dataType,
          unit: r.unit,
        })),
      };

      await onSubmit(deviceData);
    } catch {
      // Validation error
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={
        <span className="text-white text-lg">
          {editingDevice ? '编辑设备' : '添加设备'}
        </span>
      }
      open={open}
      onCancel={onCancel}
      afterOpenChange={handleOpenChange}
      footer={
        <div className="flex justify-end gap-3">
          <Button onClick={onCancel} className="industrial-btn">
            取消
          </Button>
          <Button
            type="primary"
            onClick={handleSubmit}
            loading={submitting}
            disabled={submitting}
            className={cn('industrial-btn-primary', '!bg-primary-500')}
          >
            {editingDevice ? '保存' : '创建'}
          </Button>
        </div>
      }
      width={800}
      className="dark-modal"
      styles={{
        body: { background: '#212121' },
        header: { background: '#303030', borderBottom: '1px solid #424242' },
        footer: { background: '#212121', borderTop: '1px solid #424242' },
      }}
    >
      <Form
        form={form}
        layout="vertical"
        className="mt-4"
        style={{ color: '#E0E0E0' }}
      >
        <div className="grid grid-cols-2 gap-4">
          <Form.Item
            name="name"
            label={<span className="text-gray-300">设备名称</span>}
            rules={[{ required: true, message: '请输入设备名称' }]}
          >
            <Input
              className="industrial-input"
              placeholder="请输入设备名称"
            />
          </Form.Item>

          <Form.Item
            name="ip"
            label={<span className="text-gray-300">IP地址</span>}
            rules={[
              { required: true, message: '请输入IP地址' },
              {
                pattern: /^((25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(25[0-5]|2[0-4]\d|[01]?\d\d?)$/,
                message: '请输入有效的IP地址',
              },
            ]}
          >
            <Input
              className="industrial-input"
              placeholder="192.168.1.100"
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
            />
          </Form.Item>

          <Form.Item
            name="slaveId"
            label={<span className="text-gray-300">从机ID</span>}
            rules={[
              { required: true, message: '请输入从机ID' },
              { type: 'number', min: 1, max: 255, message: '从机ID范围1-255' },
            ]}
          >
            <InputNumber
              className="industrial-input !w-full"
              min={1}
              max={255}
            />
          </Form.Item>

          <Form.Item
            name="pollInterval"
            label={<span className="text-gray-300">采集间隔 (毫秒)</span>}
            rules={[
              { required: true, message: '请输入采集间隔' },
              { type: 'number', min: 100, message: '最小100毫秒' },
            ]}
          >
            <InputNumber
              className="industrial-input !w-full"
              min={100}
              step={100}
            />
          </Form.Item>

          <Form.Item
            name="enabled"
            label={<span className="text-gray-300">启用状态</span>}
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
        </div>

        <Form.Item
          name="registers"
          label={<span className="text-gray-300">寄存器配置</span>}
        >
          <div className="space-y-3">
            {registers.map((reg, index) => (
              <div
                key={reg.key}
                className="flex gap-2 items-start p-3 bg-industrial-900 border border-industrial-700"
              >
                <div className="text-industrial-400 font-mono text-sm pt-2 w-6">
                  {index + 1}
                </div>
                <div className="flex-1 grid grid-cols-5 gap-2">
                  <Input
                    placeholder="名称"
                    value={reg.name}
                    onChange={(e) => updateRegister(reg.key, 'name', e.target.value)}
                    className="industrial-input text-sm"
                  />
                  <InputNumber
                    placeholder="地址"
                    min={0}
                    max={65535}
                    value={reg.address}
                    onChange={(val) => updateRegister(reg.key, 'address', val ?? 0)}
                    className="industrial-input !w-full text-sm"
                  />
                  <InputNumber
                    placeholder="数量"
                    min={1}
                    max={125}
                    value={reg.quantity}
                    onChange={(val) => updateRegister(reg.key, 'quantity', val ?? 1)}
                    className="industrial-input !w-full text-sm"
                  />
                  <Select
                    value={reg.dataType}
                    onChange={(val) => updateRegister(reg.key, 'dataType', val)}
                    className="!w-full"
                    popupClassName="dark-select-dropdown"
                    options={[
                      { value: 'uint16', label: 'uint16' },
                      { value: 'int16', label: 'int16' },
                      { value: 'uint32', label: 'uint32' },
                      { value: 'int32', label: 'int32' },
                      { value: 'float32', label: 'float32' },
                    ]}
                  />
                  <Input
                    placeholder="单位"
                    value={reg.unit}
                    onChange={(e) => updateRegister(reg.key, 'unit', e.target.value)}
                    className="industrial-input text-sm"
                  />
                </div>
                <Button
                  type="text"
                  danger
                  icon={<Trash2 className="w-4 h-4" />}
                  onClick={() => removeRegister(reg.key)}
                  className="h-10 min-w-10 flex items-center justify-center text-status-error hover:!text-status-error hover:!bg-status-error/10"
                />
              </div>
            ))}

            <Button
              type="dashed"
              onClick={addRegister}
              icon={<Plus className="w-4 h-4" />}
              className="w-full h-10 border-dashed border-industrial-600 text-industrial-400 hover:!border-primary-500 hover:!text-primary-400 bg-industrial-900"
            >
              添加寄存器
            </Button>
          </div>
        </Form.Item>
      </Form>
    </Modal>
  );
}
