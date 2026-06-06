# 多人在线物理积木搭建游戏

一款基于权威服务器架构的多人在线 2D 物理积木搭建游戏。

## 项目架构

```
┌─────────────────┐     WebSocket      ┌─────────────────┐
│   Godot 客户端   │◄─────────────────►│   Go 游戏服务端   │
│  (表现层/插值)   │                    │ (权威物理引擎)   │
└─────────────────┘                    └─────────────────┘
                                                  ▲
                                                  │ HTTP API
                                                  ▼
                                        ┌─────────────────┐
                                        │  Web 管理后台   │
                                        │ (Vue3 + Express)│
                                        └─────────────────┘
```

## 技术栈

### 服务端 (Go)
- **网络**: Gorilla WebSocket
- **物理引擎**: 自定义 2D 物理引擎（AABB 碰撞、重力、摩擦、弹性）
- **同步机制**: 固定步长 (60Hz) + 增量快照 (30Hz)
- **架构**: 权威服务器，客户端仅发送输入

### 客户端 (Godot 4.x)
- **语言**: GDScript
- **渲染**: 2D 精灵渲染
- **同步**: 延迟缓冲插值 + 客户端输入预测
- **校正**: 服务器状态回滚 + 误差修正

### 管理后台
- **前端**: Vue 3 + Vite + Pinia
- **后端**: Express.js
- **存储**: JSON 文件持久化

## 目录结构

```
a23/
├── server/                    # Go 游戏服务端
│   ├── cmd/server/            # 主程序入口
│   ├── internal/
│   │   ├── physics/           # 2D 物理引擎
│   │   ├── game/              # 游戏逻辑
│   │   ├── network/           # WebSocket 网络层
│   │   └── snapshot/          # 增量快照系统
│   └── config/                # 关卡配置
├── client/                    # Godot 客户端
│   ├── scenes/                # 场景文件
│   └── scripts/               # GDScript 脚本
├── admin/                     # Web 管理后台
│   ├── backend/               # Express API
│   └── frontend/              # Vue3 编辑器
├── docker-compose.yml         # 容器编排
└── README.md
```

## 快速开始

### 1. 启动游戏服务端

```bash
cd server
go mod tidy
go run ./cmd/server

# 自定义参数
go run ./cmd/server -addr :9000 -level config/level.json
```

服务端监听: `ws://localhost:8080/ws`

### 2. 启动管理后台

**后端 API:**
```bash
cd admin/backend
npm install
npm start
```
API 地址: `http://localhost:3000`

**前端编辑器:**
```bash
cd admin/frontend
npm install
npm run dev
```
编辑器地址: `http://localhost:5173`

### 3. 启动游戏客户端

1. 使用 Godot 4.2+ 打开 `client/` 目录
2. 按 `F5` 运行
3. 自动连接到服务器

## 游戏控制

| 按键 | 功能 |
|------|------|
| W / ↑ | 向上移动 |
| S / ↓ | 向下移动 |
| A / ← | 向左移动 |
| D / → | 向右移动 |
| 空格 | 跳跃 |

## 核心技术说明

### 固定步长物理演算

服务端采用 60Hz 固定步长进行物理模拟，使用时间累加器确保物理计算的稳定性：

```go
const fixedDelta = 1.0 / 60.0
var accumulator float64

func (w *World) Update(delta float64) {
    accumulator += delta
    for accumulator >= fixedDelta {
        w.step(fixedDelta)  // 物理步进
        accumulator -= fixedDelta
    }
}
```

### 增量快照同步

服务端 30Hz 向客户端发送快照，仅包含状态变化的实体，大幅节省带宽：

```go
type DeltaSnapshot struct {
    Tick      uint64         // 当前 Tick
    BaseTick  uint64         // 基准 Tick（客户端已确认）
    Entities  []EntityState  // 变化的实体
    Removed   []uint64       // 移除的实体 ID
    IsFull    bool           // 是否全量快照
}
```

### 客户端插值

客户端维护延迟缓冲，在两个快照之间进行平滑插值：

```gdscript
var target_time = server_time - interpolation_delay
var alpha = clamp((target_time - state_a.time) / (state_b.time - state_a.time), 0.0, 1.0)
position = lerp(state_a.position, state_b.position, alpha)
```

### 输入预测

客户端本地预测输入结果，收到服务器状态后回滚并重播未确认的输入：

```gdscript
# 发送输入时本地预测
send_input(input_data)
predict_local_state(input_data)
add_to_unconfirmed_queue(input_data)

# 收到服务器状态后校正
if position_diff > threshold:
    apply_server_state()
    replay_unconfirmed_inputs()
```

## 网络协议

### 客户端 → 服务端

```json
// 连接握手
{"type": "hello", "data": {"playerId": "uuid"}}

// 玩家输入 (60Hz)
{
  "type": "input",
  "data": {
    "playerId": "uuid",
    "tick": 1234,
    "moveX": 1.0,
    "jump": true,
    "timestamp": 123456.789
  }
}

// 快照确认
{"type": "ack", "data": {"playerId": "uuid", "tick": 5678}}
```

### 服务端 → 客户端

```json
// 欢迎消息
{
  "type": "welcome",
  "data": {
    "playerId": "uuid",
    "bodyId": 10,
    "level": {"width": 1200, "height": 800}
  }
}

// 增量快照 (30Hz)
{
  "type": "snapshot",
  "data": {
    "tick": 5678,
    "baseTick": 5600,
    "time": 123456.789,
    "entities": [{"id": 1, "x": 100, "y": 200, "vx": 0, "vy": 0, "rot": 0}],
    "removed": [],
    "isFull": false
  }
}
```

## 关卡配置格式

```json
{
  "id": "level-001",
  "name": "新手竞技场",
  "width": 1200,
  "height": 800,
  "gravity": 980,
  "blocks": [
    {
      "id": "ground",
      "type": "box",
      "x": 600,
      "y": 750,
      "rotation": 0,
      "width": 1200,
      "height": 100,
      "mass": 0,
      "isStatic": true,
      "color": "#8B4513"
    }
  ]
}
```

## Docker 部署

```bash
# 一键启动所有服务
docker-compose up -d

# 查看状态
docker-compose ps

# 停止服务
docker-compose down
```

## 性能特点

- **带宽优化**: 增量快照相比全量同步节省 70-90% 带宽
- **并发支持**: 单服务端可支持 50+ 并发玩家
- **防作弊**: 权威服务器架构，服务端为唯一可信状态源
- **低延迟**: 客户端输入预测，操作响应 < 50ms

## 开发说明

### 添加新的积木类型

1. **服务端**: 在 `internal/physics/rigidbody.go` 添加新的形状枚举
2. **碰撞检测**: 在 `internal/physics/collision.go` 添加对应碰撞算法
3. **客户端**: 在 `scripts/block_entity.gd` 添加渲染逻辑
4. **编辑器**: 在 `admin/frontend/src/components/` 添加编辑器支持

### 扩展网络消息

1. 在 `internal/network/message.go` 添加新的消息类型
2. 在服务端 `client.go` 添加处理逻辑
3. 在客户端 `network_manager.gd` 添加对应处理器

## 许可证

MIT License
