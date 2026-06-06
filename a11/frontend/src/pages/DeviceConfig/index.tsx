import { useEffect, useState } from 'react';
import {
  Table,
  Button,
  Space,
  Tag,
  Popconfirm,
  message,
} from 'antd';
import type { TableProps } from 'antd';
import {
  Plus,
  Play,
  Square,
  Edit,
  Trash2,
  Cpu,
} from 'lucide-react';
import { useDeviceStore } from '@/store/deviceStore';
import type { DeviceConfig } from '@/types';
import { cn } from '@/lib/utils';
import DeviceForm from './DeviceForm';

export default function DeviceConfig() {
  const {
    devices,
    loading,
    fetchDevices,
    createDevice,
    updateDevice,
    deleteDevice,
    startDevice,
    stopDevice,
  } = useDeviceStore();

  const [formOpen, setFormOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<DeviceConfig | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  useEffect(() => {
    fetchDevices();
  }, [fetchDevices]);

  const handleAdd = () => {
    setEditingDevice(null);
    setFormOpen(true);
  };

  const handleEdit = (device: DeviceConfig) => {
    setEditingDevice(device);
    setFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDevice(id);
      messageApi.success('删除成功');
    } catch {
      messageApi.error('删除失败');
    }
  };

  const handleStart = async (id: string) => {
    try {
      await startDevice(id);
      messageApi.success('设备已启动');
    } catch {
      messageApi.error('启动失败');
    }
  };

  const handleStop = async (id: string) => {
    try {
      await stopDevice(id);
      messageApi.success('设备已停止');
    } catch {
      messageApi.error('停止失败');
    }
  };

  const handleSubmit = async (values: Omit<DeviceConfig, 'id' | 'status' | 'lastUpdate'>) => {
    try {
      if (editingDevice) {
        await updateDevice(editingDevice.id, values);
        messageApi.success('更新成功');
      } else {
        await createDevice(values);
        messageApi.success('创建成功');
      }
      setFormOpen(false);
      setEditingDevice(null);
    } catch {
      messageApi.error(editingDevice ? '更新失败' : '创建失败');
    }
  };

  const columns: TableProps<DeviceConfig>['columns'] = [
    {
      title: '设备名称',
      dataIndex: 'name',
      key: 'name',
      render: (text: string) => <span className="text-white">{text}</span>,
    },
    {
      title: 'IP地址',
      dataIndex: 'ip',
      key: 'ip',
      render: (text: string, record) => (
        <span className="font-mono text-gray-300">{text}:{record.port}</span>
      ),
    },
    {
      title: '端口',
      dataIndex: 'port',
      key: 'port',
      className: 'hidden',
    },
    {
      title: '从机ID',
      dataIndex: 'slaveId',
      key: 'slaveId',
      render: (val: number) => <span className="font-mono text-gray-300">{val}</span>,
    },
    {
      title: '寄存器数量',
      key: 'registerCount',
      render: (_, record) => (
        <span className="font-mono text-gray-300">{record.registers.length}</span>
      ),
    },
    {
      title: '状态',
      key: 'status',
      render: (_, record) => {
        const statusConfig = {
          online: { color: 'success', text: '在线' },
          offline: { color: 'default', text: '离线' },
          error: { color: 'error', text: '错误' },
        };
        const config = statusConfig[record.status];
        return (
          <Tag
            color={config.color}
            className={cn(
              'border-0',
              record.status === 'online' && '!bg-status-success/20 !text-status-success',
              record.status === 'offline' && '!bg-industrial-600 !text-industrial-300',
              record.status === 'error' && '!bg-status-error/20 !text-status-error'
            )}
          >
            {config.text}
          </Tag>
        );
      },
    },
    {
      title: '操作',
      key: 'actions',
      render: (_, record) => (
        <Space size="small">
          {record.status !== 'online' ? (
            <Button
              type="text"
              size="small"
              icon={<Play className="w-4 h-4" />}
              onClick={() => handleStart(record.id)}
              className="!text-status-success hover:!text-status-success hover:!bg-status-success/10"
            >
              启动
            </Button>
          ) : (
            <Button
              type="text"
              size="small"
              icon={<Square className="w-4 h-4" />}
              onClick={() => handleStop(record.id)}
              className="!text-status-warning hover:!text-status-warning hover:!bg-status-warning/10"
            >
              停止
            </Button>
          )}
          <Button
            type="text"
            size="small"
            icon={<Edit className="w-4 h-4" />}
            onClick={() => handleEdit(record)}
            className="!text-primary-400 hover:!text-primary-400 hover:!bg-primary-500/10"
          >
            编辑
          </Button>
          <Popconfirm
            title="确认删除"
            description="确定要删除这个设备吗？此操作不可撤销。"
            onConfirm={() => handleDelete(record.id)}
            okText="删除"
            cancelText="取消"
            overlayStyle={{ background: '#212121', border: '1px solid #424242' }}
          >
            <Button
              type="text"
              size="small"
              danger
              icon={<Trash2 className="w-4 h-4" />}
              className="!text-status-error hover:!text-status-error hover:!bg-status-error/10"
            >
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <>
      {contextHolder}

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">设备列表</h2>
          <Button
            type="primary"
            icon={<Plus className="w-4 h-4" />}
            onClick={handleAdd}
            className={cn('industrial-btn-primary', '!bg-primary-500')}
          >
            添加设备
          </Button>
        </div>

        <div className="industrial-card p-4">
          <Table
            columns={columns}
            dataSource={devices}
            rowKey="id"
            loading={loading}
            locale={{
              emptyText: devices.length === 0 ? (
                <div className="py-12 text-center">
                  <Cpu className="w-12 h-12 text-industrial-600 mx-auto mb-3" />
                  <p className="text-gray-400 mb-1">暂无设备</p>
                  <p className="text-sm text-industrial-500">点击上方按钮添加第一个设备</p>
                </div>
              ) : '暂无数据',
            }}
            pagination={{
              pageSize: 10,
              className: '!mt-4',
            }}
            className="ant-table-dark"
            style={{ background: 'transparent' }}
          />
        </div>
      </div>

      <DeviceForm
        open={formOpen}
        editingDevice={editingDevice}
        onCancel={() => {
          setFormOpen(false);
          setEditingDevice(null);
        }}
        onSubmit={handleSubmit}
      />

      <style>{`
        .ant-table-dark .ant-table {
          background: transparent;
        }
        .ant-table-dark .ant-table-thead > tr > th {
          background: #303030 !important;
          color: #9E9E9E !important;
          border-bottom: 1px solid #424242 !important;
        }
        .ant-table-dark .ant-table-tbody > tr > td {
          border-bottom: 1px solid #424242 !important;
        }
        .ant-table-dark .ant-table-tbody > tr:hover > td {
          background: #303030 !important;
        }
        .ant-table-dark .ant-pagination-item {
          background: #303030 !important;
          border-color: #424242 !important;
        }
        .ant-table-dark .ant-pagination-item a {
          color: #9E9E9E !important;
        }
        .ant-table-dark .ant-pagination-item-active {
          background: #165DFF !important;
          border-color: #165DFF !important;
        }
        .ant-table-dark .ant-pagination-item-active a {
          color: white !important;
        }
        .ant-table-dark .ant-pagination-prev button,
        .ant-table-dark .ant-pagination-next button {
          background: #303030 !important;
          border-color: #424242 !important;
          color: #9E9E9E !important;
        }
        .ant-popover-inner {
          background: #212121 !important;
          border: 1px solid #424242 !important;
        }
        .ant-popconfirm-title {
          color: #E0E0E0 !important;
        }
        .ant-popconfirm-description {
          color: #9E9E9E !important;
        }
        .ant-btn-dangerous {
          color: #F53F3F !important;
        }
      `}</style>
    </>
  );
}
