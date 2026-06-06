# 远程机器人遥操作及 SLAM 地图实时建图系统

## 系统架构

```
┌─────────────────┐          ┌─────────────────┐          ┌─────────────────┐
│   ROS2 机器人端  │          │  Node.js SFU    │          │   Web 控制端    │
│  (C++ / Humble) │  WebRTC  │  中继服务器     │  WebRTC  │  (React + 3D)  │
│                 │◄────────►│                 │◄────────►│                 │
│ - 激光雷达采集  │  信令    │ - 媒体流转发    │  信令    │ - 3D地图渲染   │
│ - Nav2 路径规划 │  DataChannel │ - 轨迹存储   │ DataChannel │ - 控制指令下发 │
│ - WebRTC 编码   │          │ - 信令服务      │          │ - 实时画面      │
└─────────────────┘          └─────────────────┘          └─────────────────┘
```

## 项目结构

```
.
├── ros2_ws/                    # ROS2 工作空间
│   └── src/
│       └── robot_teleop/       # 机器人遥操作包
│           ├── include/        # 头文件
│           ├── src/            # C++ 源文件
│           ├── launch/         # Launch 文件
│           ├── config/         # 配置文件
│           ├── package.xml
│           └── CMakeLists.txt
├── sfu_server/                 # SFU 中继服务器
│   ├── src/
│   │   ├── server.js           # 主服务器
│   │   ├── webrtc.js           # WebRTC 处理
│   │   ├── signaling.js        # 信令服务
│   │   └── storage.js          # 轨迹存储
│   ├── package.json
│   └── Dockerfile
├── web_client/                 # Web 控制端
│   ├── src/
│   │   ├── components/         # React 组件
│   │   ├── hooks/              # 自定义 Hooks
│   │   ├── services/           # WebRTC/信令服务
│   │   ├── three/              # Three.js 3D 渲染
│   │   └── App.jsx
│   ├── package.json
│   └── Dockerfile
├── docker-compose.yml
└── README.md
```

## 快速开始

### 使用 Docker Compose

```bash
docker-compose up -d
```

### 手动启动

#### 1. 启动 SFU 服务器

```bash
cd sfu_server
npm install
npm start
```

#### 2. 启动 Web 客户端

```bash
cd web_client
npm install
npm start
```

#### 3. 启动 ROS2 机器人端

```bash
cd ros2_ws
colcon build
source install/setup.bash
ros2 launch robot_teleop robot_teleop.launch.py
```

## 技术栈

| 模块 | 技术 |
|------|------|
| 机器人端 | ROS2 Humble, C++, Nav2, DDS, libwebrtc |
| SFU 服务器 | Node.js, mediasoup, WebSocket, SQLite |
| Web 前端 | React, Three.js, WebRTC, TypeScript |
