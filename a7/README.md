# Nginx 日志实时监控大屏

一个完整的Nginx日志实时监控系统，包含日志生成器、后端分析服务和前端可视化大屏。

## 功能特性

- **日志生成器**: 每秒生成100-500条Nginx格式访问日志
- **实时分析**: 按秒聚合计算QPS和500错误率
- **WebSocket推送**: 实时向前端推送监控数据
- **动态图表**: ECharts绘制平滑滚动的流量波形图
- **异常检测**: 自动标记异常流量和高错误率点
- **大屏展示**: 科技感十足的监控大屏界面

## 项目结构

```
.
├── log_generator.py     # Python日志生成器
├── server.js            # Node.js后端服务
├── package.json         # 项目依赖配置
├── public/
│   └── index.html       # 前端监控大屏
└── access.log           # 生成的日志文件（运行时创建）
```

## 数据格式

### WebSocket消息格式

```javascript
// 初始化消息
{
  type: 'init',
  history: [
    {
      timestamp: '2024-01-01T12:00:00',
      qps: 350,
      status200: 300,
      status404: 30,
      status500: 20,
      errorRate500: 5.71,
      anomaly: false
    }
  ]
}

// 实时数据消息
{
  type: 'metrics',
  data: { /* 同上 */ },
  history: [ /* 历史数据 */ ]
}
```

## 运行步骤

### 1. 安装Node.js依赖

```bash
npm install
```

### 2. 启动后端服务

```bash
node server.js
```

服务将在 `http://localhost:3000` 启动

### 3. 启动日志生成器（新终端）

```bash
python log_generator.py
```

### 4. 打开监控大屏

在浏览器中访问 `http://localhost:3000`

## 技术栈

- **后端**: Node.js + Express + WebSocket + Tail
- **前端**: HTML5 + CSS3 + ECharts
- **日志生成**: Python

## 异常检测规则

1. QPS超过最近10秒平均值的1.5倍
2. 500错误率超过30%

满足任一条件即标记为异常点。
