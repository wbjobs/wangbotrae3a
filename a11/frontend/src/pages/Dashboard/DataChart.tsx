import { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import type { EChartsOption } from 'echarts';
import type { DeviceConfig, DataPoint } from '@/types';

interface DataChartProps {
  devices: DeviceConfig[];
  selectedDeviceId: string | null;
  dataPoints: Record<string, DataPoint[]>;
  onDeviceChange: (deviceId: string | null) => void;
}

const lineColors = [
  '#165DFF',
  '#00B42A',
  '#FF7D00',
  '#F53F3F',
  '#722ED1',
  '#14C9C9',
  '#CB26B0',
  '#FC7233',
];

export default function DataChart({
  devices,
  selectedDeviceId,
  dataPoints,
  onDeviceChange,
}: DataChartProps) {
  const selectedDevice = devices.find((d) => d.id === selectedDeviceId);
  const deviceData = selectedDeviceId ? dataPoints[selectedDeviceId] || [] : [];

  const chartOption = useMemo((): EChartsOption => {
    if (!selectedDevice || deviceData.length === 0) {
      return {
        backgroundColor: 'transparent',
        title: {
          text: '暂无数据',
          left: 'center',
          top: 'center',
          textStyle: {
            color: '#757575',
            fontSize: 16,
          },
        },
      };
    }

    const registers = selectedDevice.registers;
    const timePoints = new Set<number>();
    const dataByRegister: Record<string, Record<number, number>> = {};

    registers.forEach((reg) => {
      dataByRegister[reg.id] = {};
    });

    deviceData.forEach((point) => {
      timePoints.add(point.timestamp);
      if (dataByRegister[point.registerId]) {
        dataByRegister[point.registerId][point.timestamp] = point.value;
      }
    });

    const sortedTimes = Array.from(timePoints).sort((a, b) => a - b);
    const timeLabels = sortedTimes.map((t) =>
      new Date(t).toLocaleTimeString('zh-CN', { hour12: false })
    );

    const series = registers.map((reg, index) => {
      const data = sortedTimes.map((t) => dataByRegister[reg.id]?.[t] ?? null);
      return {
        name: reg.name,
        type: 'line' as const,
        data,
        smooth: true,
        symbol: 'circle',
        symbolSize: 6,
        showSymbol: false,
        lineStyle: {
          width: 2,
          color: lineColors[index % lineColors.length],
        },
        itemStyle: {
          color: lineColors[index % lineColors.length],
        },
        emphasis: {
          focus: 'series' as const,
        },
      };
    });

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(33, 33, 33, 0.95)',
        borderColor: '#424242',
        textStyle: {
          color: '#E0E0E0',
        },
        axisPointer: {
          type: 'cross',
          label: {
            backgroundColor: '#212121',
          },
        },
      },
      legend: {
        data: registers.map((r) => r.name),
        top: 0,
        textStyle: {
          color: '#9E9E9E',
        },
        itemWidth: 16,
        itemHeight: 8,
      },
      grid: {
        left: '3%',
        right: '4%',
        bottom: '3%',
        top: 40,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: timeLabels,
        axisLine: {
          lineStyle: {
            color: '#424242',
          },
        },
        axisLabel: {
          color: '#757575',
          fontSize: 11,
        },
        splitLine: {
          lineStyle: {
            color: 'rgba(66, 66, 66, 0.5)',
            type: 'dashed',
          },
        },
      },
      yAxis: {
        type: 'value',
        axisLine: {
          lineStyle: {
            color: '#424242',
          },
        },
        axisLabel: {
          color: '#757575',
          fontSize: 11,
        },
        splitLine: {
          lineStyle: {
            color: 'rgba(66, 66, 66, 0.5)',
            type: 'dashed',
          },
        },
      },
      series,
      animationDuration: 300,
    };
  }, [selectedDevice, deviceData]);

  return (
    <div className="industrial-card p-4 h-full flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-white">实时数据曲线</h3>
        <div className="flex items-center gap-2">
          <label className="text-sm text-gray-400">选择设备:</label>
          <select
            value={selectedDeviceId || ''}
            onChange={(e) => onDeviceChange(e.target.value || null)}
            className="industrial-input w-48 text-sm"
          >
            <option value="">-- 请选择 --</option>
            {devices.map((device) => (
              <option key={device.id} value={device.id}>
                {device.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex-1 min-h-[350px]">
        <ReactECharts
          option={chartOption}
          style={{ height: '100%', width: '100%' }}
          opts={{ renderer: 'canvas' }}
        />
      </div>
    </div>
  );
}
