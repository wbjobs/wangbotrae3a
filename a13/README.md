# Yjs 实时协作代码编辑器

基于 Yjs (CRDT) 的实时协作代码编辑器，支持离线优先、多用户实时编辑、光标同步。

## 技术栈

### 前端
- **React 18** - UI 框架
- **Yjs** - CRDT 库实现冲突-free 合并
- **y-indexeddb** - 本地 IndexedDB 持久化（离线优先）
- **y-websocket** - WebSocket 实时同步
- **CodeMirror 6** - 代码编辑器
- **y-codemirror.next** - Yjs + CodeMirror 集成

### 后端
- **Node.js + Express** - HTTP 服务器
- **WebSocket (ws)** - WebSocket 服务器
- **MongoDB** - 数据持久化存储
- **y-protocols** - Yjs 同步协议

## 项目结构

```
.
├── client/                 # 前端 React 应用
│   ├── src/
│   │   ├── components/     # React 组件
│   │   │   ├── CodeEditor.jsx
│   │   │   └── UserList.jsx
│   │   ├── hooks/          # 自定义 Hooks
│   │   │   └── useYjsDoc.js
│   │   ├── store/          # Yjs 存储管理
│   │   │   └── yjsStore.js
│   │   ├── pages/          # 页面组件
│   │   │   ├── HomePage.jsx
│   │   │   └── EditorPage.jsx
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
│
├── server/                 # 后端 Node.js 服务
│   ├── src/
│   │   ├── index.js        # 服务入口
│   │   ├── db.js           # MongoDB 连接
│   │   └── yjs-server.js   # Yjs WebSocket 服务
│   ├── package.json
│   └── .env
│
└── README.md
```

## 功能特性

1. ✅ **离线优先** - 数据优先写入本地 IndexedDB，断网也能正常编辑
2. ✅ **实时同步** - 网络恢复时自动通过 WebSocket 同步到服务器
3. ✅ **多用户协作** - 支持多人同时编辑同一片段
4. ✅ **实时光标** - 显示其他用户的光标位置和选区
5. ✅ **冲突解决** - Yjs CRDT 自动处理编辑冲突
6. ✅ **自动重连** - WebSocket 断开后自动重连

## 快速开始

### 前置要求
- Node.js >= 18.0.0
- MongoDB (本地或远程)

### 启动后端服务

```bash
cd server
npm install

# 确保 MongoDB 已启动
# 启动服务
npm start
# 或开发模式
npm run dev
```

后端服务默认端口：
- HTTP API: `http://localhost:3001`
- WebSocket: `ws://localhost:3002`

### 启动前端服务

```bash
cd client
npm install
npm run dev
```

前端访问地址: `http://localhost:5173`

## 使用说明

1. **创建代码片段**：点击首页的 "Create New Snippet" 按钮
2. **编辑代码**：在编辑器中输入或修改代码
3. **分享协作**：点击 "Share" 按钮复制链接，发送给其他用户
4. **查看在线用户**：右侧面板显示当前在线用户和连接状态

## 核心实现原理

### 离线优先架构
```
用户输入 → 写入 IndexedDB (本地持久化) 
          ↓
        Yjs Document (内存状态)
          ↓
  WebSocket (在线时同步)
          ↓
      MongoDB (后端持久化)
```

### CRDT 冲突解决
Yjs 使用 Conflict-free Replicated Data Type (CRDT) 确保：
- 所有用户最终看到相同的文档状态
- 无需中心化协调
- 支持离线编辑后的自动合并

### 实时光标同步
通过 Yjs Awareness 协议同步：
- 用户光标位置
- 文本选区
- 用户状态（在线/离线）

## API 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/snippets` | 获取所有代码片段列表 |

## WebSocket 协议

基于 y-protocols 标准协议：
- Message type 0: Sync (文档同步)
- Message type 1: Awareness (用户状态/光标)

## 配置说明

### 后端环境变量 (server/.env)
```env
PORT=3001                    # HTTP 端口
MONGODB_URI=mongodb://...    # MongoDB 连接地址
WS_PORT=3002                 # WebSocket 端口
```

### 前端 WebSocket 地址
修改 `client/src/store/yjsStore.js` 中的 `WS_URL`

## 许可证

MIT
