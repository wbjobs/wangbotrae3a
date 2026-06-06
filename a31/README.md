# 实时点云流式压缩与重建系统

基于 WebRTC 和 WebAssembly 的实时点云流式传输系统。

## 功能特性

- **WebRTC DataChannel** 实现低延迟点云数据传输
- **Zstandard 压缩算法** 减少带宽占用（约 60-70% 压缩率）
- **WebAssembly (WASM)** 高性能解压和点云降采样处理
- **Three.js 实时渲染** 流畅的 3D 点云可视化
- **带宽自适应** 根据客户端渲染帧率动态调整发送帧率
- **多客户端支持** 同时支持多个客户端连接
- **完整的统计面板** 实时显示 FPS、延迟、处理时间等指标

## 技术架构

```
┌───────────────────────────────────────────────────────────────────┐
│                            服务端 (Node.js)                         │
│  ┌────────────┐   ┌────────────┐   ┌────────────┐   ┌────────────┐ │
│  │ 点云帧读取 │ → │ Zstd 压缩  │ → │ WebRTC 连接 │ → │ 带宽自适应 │ │
│  │ (.bin文件) │   │ (zstd)     │   │ (wrtc)     │   │ (ABR)      │ │
│  └────────────┘   └────────────┘   └────────────┘   └────────────┘ │
└───────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼ WebRTC DataChannel
┌───────────────────────────────────────────────────────────────────┐
│                            前端 (浏览器)                            │
│  ┌────────────┐   ┌────────────┐   ┌────────────┐   ┌────────────┐ │
│  │ DataChannel│ → │ WASM 解压  │ → │ WASM 降采  │ → │ Three.js  │ │
│  │  接收      │   │ (zstd)     │   │ 样处理     │   │  渲染      │ │
│  └────────────┘   └────────────┘   └────────────┘   └────────────┘ │
│                                                                      │
│  ┌────────────┐   ┌────────────┐   ┌────────────┐                  │
│  │ 统计面板   │ ← │ 帧率统计   │ ← │ 带宽反馈   │                  │
│  │ (UI)       │   │            │   │            │                  │
│  └────────────┘   └────────────┘   └────────────┘                  │
└───────────────────────────────────────────────────────────────────┘
```

## 点云数据格式

每帧包含约 100,000 个点，每个点包含 6 个 float32 值：
- `x, y, z` - 三维坐标
- `r, g, b` - 颜色值 (0.0 - 1.0)

每帧数据大小约为：`100,000 × 6 × 4 bytes = 2.4 MB`

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 生成测试点云数据

```bash
# 生成 120 帧，每帧 100,000 个点，使用漩涡模式
npm run generate:data

# 自定义参数
node scripts/generate-pointcloud.js ./data 120 100000 swirl
```

可用的生成模式：
- `sphere` - 波动的球体
- `swirl` - 彩色旋涡（默认）
- `balls` - 弹跳的彩球
- `morph` - 球与立方体之间变形

### 3. 构建项目

```bash
# 构建 WASM 模块（需要 Emscripten，可选，会自动降级到 JS）
npm run build:wasm

# 构建服务端
npm run build:server

# 构建前端
npm run build:client

# 一键构建所有
npm run build
```

### 4. 启动服务

```bash
# 使用默认配置
npm start

# 或使用环境变量自定义配置
DATA_DIR=./data \
HTTP_PORT=3000 \
WS_PORT=8081 \
TARGET_FPS=30 \
MAX_CLIENTS=10 \
npm start
```

### 5. 访问客户端

打开浏览器访问：`http://localhost:3000`

## 环境变量配置

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `DATA_DIR` | `./data` | 点云帧数据目录 |
| `HTTP_PORT` | `3000` | HTTP 服务端口 |
| `WS_PORT` | `8081` | WebSocket 信令端口 |
| `TARGET_FPS` | `30` | 目标发送帧率 |
| `MIN_FPS` | `5` | 最小发送帧率 |
| `MAX_FPS` | `60` | 最大发送帧率 |
| `MAX_CLIENTS` | `10` | 最大客户端数 |
| `COMPRESSION_LEVEL` | `3` | Zstd 压缩级别 (1-22) |

## 带宽自适应 (ABR) 算法

服务端根据以下因素动态调整每个客户端的发送帧率：

1. **渲染帧率** - 如果客户端渲染帧率低于目标帧率的 80%，降低发送帧率
2. **缓冲区大小** - 如果客户端缓冲区积压超过 5 帧，降低发送帧率
3. **网络延迟** - 如果平均延迟超过 200ms，降低发送帧率
4. **逐步恢复** - 当条件改善时，逐步增加发送帧率

## 降采样算法

系统支持多种点云降采样算法（在浏览器中通过 WASM 执行）：

1. **Adaptive (自适应)** - 根据目标点数自动调整（默认）
2. **Voxel Grid (体素网格)** - 基于体素的均匀降采样，保留几何特征
3. **Uniform (均匀)** - 按固定步长采样，速度最快
4. **Random (随机)** - 随机采样，分布均匀

## 性能指标

### 处理延迟 (WASM)
- Zstd 解压：约 2-5 ms/帧
- 降采样处理：约 3-8 ms/帧
- 总处理时间：约 5-13 ms/帧

### 带宽
- 原始数据：~2.4 MB/帧
- 压缩后：~720 KB/帧 (约 70% 压缩率)
- 30 FPS 时：~21.6 MB/s (172.8 Mbps)

### 系统要求

**服务端：**
- Node.js 16+
- 4+ CPU 核心
- 8+ GB 内存
- 稳定的网络连接

**客户端：**
- 现代浏览器 (Chrome/Edge/Firefox 最新版)
- 支持 WebAssembly
- 支持 WebRTC
- 独立显卡推荐（流畅渲染 100k+ 点）

## 项目结构

```
├── src/
│   ├── server/              # 服务端代码
│   │   ├── index.ts         # 服务入口
│   │   ├── types.ts         # 类型定义
│   │   ├── PointCloudReader.ts    # 点云帧读取
│   │   ├── PointCloudCompressor.ts # Zstd 压缩
│   │   ├── WebRTCServer.ts  # WebRTC 服务器
│   │   ├── ClientConnection.ts # 客户端连接管理
│   │   ├── AdaptiveBitrateController.ts # 带宽自适应
│   │   └── FrameScheduler.ts     # 帧调度器
│   ├── client/              # 前端代码
│   │   ├── index.ts         # 应用入口
│   │   ├── types.ts         # 类型定义
│   │   ├── WebRTCClient.ts  # WebRTC 客户端
│   │   ├── WasmProcessor.ts # WASM 处理器
│   │   ├── FrameProcessor.ts # 帧处理流水线
│   │   ├── PointCloudRenderer.ts # Three.js 渲染器
│   │   ├── index.html       # HTML 模板
│   │   └── style.css        # 样式
│   └── wasm/                # WebAssembly 代码
│       ├── pointcloud_processor.c # C 源码
│       └── pointcloud_processor.js # JS 封装/降级
├── scripts/
│   ├── generate-pointcloud.js   # 测试数据生成
│   └── build-wasm.js            # WASM 构建脚本
├── data/                    # 点云数据目录（生成后）
├── dist/                    # 编译输出
├── package.json
├── tsconfig.server.json
├── tsconfig.client.json
├── webpack.config.js
└── README.md
```

## API 接口

### HTTP 接口

- `GET /api/status` - 获取服务器状态
- `GET /api/frames/:index` - 获取指定帧信息

### WebSocket 信令协议

客户端发送：
```json
{"type": "offer", "offer": RTCSessionDescription}
{"type": "answer", "answer": RTCSessionDescription}
{"type": "candidate", "candidate": RTCIceCandidate}
{"type": "stats", "stats": {renderFps, receivedFps, latency, bufferSize}}
```

服务端发送：
```json
{"type": "answer", "answer": RTCSessionDescription}
{"type": "candidate", "candidate": RTCIceCandidate}
{"type": "error", "message": "string"}
```

### WebRTC DataChannel 协议

数据帧格式（二进制）：
```
┌─────────────────┬──────────────────┬──────────────────┐
│  headerLength   │   JSON Header    │  Compressed Data │
│   (4 bytes, LE) │ (variable length)│ (variable length)│
└─────────────────┴──────────────────┴──────────────────┘
```

JSON Header 结构：
```json
{
  "frameIndex": 0,
  "timestamp": 1620000000000,
  "pointCount": 100000,
  "originalSize": 2400000,
  "compressedSize": 720000
}
```

## WASM 构建（可选）

要使用 Emscripten 编译优化的 WASM 模块：

1. 安装 Emscripten SDK：
```bash
git clone https://github.com/emscripten-core/emsdk.git
cd emsdk
./emsdk install latest
./emsdk activate latest
source ./emsdk_env.sh
```

2. 构建 WASM：
```bash
npm run build:wasm
```

如果没有 Emscripten，系统会自动使用 JavaScript 降级实现。

## 故障排除

### 连接问题
- 确认服务端正在运行
- 检查防火墙是否阻止了 8081 端口
- 尝试使用 `localhost` 而非 IP 地址访问
- 检查浏览器控制台是否有 WebRTC 错误

### 性能问题
- 降低目标帧率：`TARGET_FPS=15 npm start`
- 降低压缩级别：`COMPRESSION_LEVEL=1 npm start`
- 前端减少目标点数：调整滑块到更低的值
- 使用 Uniform 降采样方法（最快）

### 渲染问题
- 确保浏览器支持 WebGL2
- 禁用硬件加速可能导致性能问题
- 尝试减小点大小

## 许可证

MIT License

## 贡献

欢迎提交 Issue 和 Pull Request！
