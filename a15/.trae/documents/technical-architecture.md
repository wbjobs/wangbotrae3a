## 1. 架构设计

```mermaid
flowchart TB
    subgraph "ECS核心层"
        "EntityManager"
        "ComponentManager"
        "SystemManager"
    end
    subgraph "游戏逻辑层"
        "InputSystem"
        "MovementSystem"
        "CollisionSystem"
        "RenderSystem"
    end
    subgraph "地图生成层"
        "BSP Tree Generator"
        "DungeonGrid"
    end
    subgraph "渲染层"
        "HTML5 Canvas"
    end
    "InputSystem" --> "MovementSystem"
    "MovementSystem" --> "CollisionSystem"
    "CollisionSystem" --> "MovementSystem"
    "BSP Tree Generator" --> "DungeonGrid"
    "DungeonGrid" --> "CollisionSystem"
    "DungeonGrid" --> "RenderSystem"
    "EntityManager" --> "ComponentManager"
    "ComponentManager" --> "SystemManager"
    "SystemManager" --> "InputSystem"
    "SystemManager" --> "MovementSystem"
    "SystemManager" --> "CollisionSystem"
    "SystemManager" --> "RenderSystem"
    "RenderSystem" --> "HTML5 Canvas"
```

## 2. 技术说明

- 前端：React@18 + TypeScript + Tailwind CSS + Vite
- 初始化工具：vite-init
- 后端：无
- 数据库：无，所有数据运行时生成
- 渲染：HTML5 Canvas 2D API

## 3. 路由定义

| 路由 | 用途 |
|------|------|
| / | 游戏主页面 |

## 4. 项目文件结构

```
src/
├── ecs/
│   ├── Entity.ts          # Entity类与EntityManager
│   ├── Component.ts       # Component基类与ComponentManager
│   └── System.ts          # System基类与SystemManager
├── components/
│   ├── PositionComponent.ts    # 位置组件
│   ├── RenderableComponent.ts  # 可渲染组件
│   ├── PlayerComponent.ts      # 玩家标识组件
│   └── CollidableComponent.ts  # 可碰撞组件
├── systems/
│   ├── InputSystem.ts      # 键盘输入系统
│   ├── MovementSystem.ts   # 移动系统
│   ├── CollisionSystem.ts  # 碰撞检测系统
│   └── RenderSystem.ts     # 渲染系统
├── map/
│   ├── BSPNode.ts          # BSP树节点
│   ├── DungeonGenerator.ts # 地牢生成器
│   └── types.ts            # 地图类型定义
├── game/
│   ├── Game.ts             # 游戏主循环
│   └── constants.ts        # 游戏常量
├── pages/
│   └── GamePage.tsx        # 游戏页面组件
├── App.tsx
└── main.tsx
```

## 5. ECS架构设计

### 5.1 Entity
- 唯一ID标识
- 组件集合的容器
- 由EntityManager统一管理创建与销毁

### 5.2 Component
- 纯数据容器，不包含逻辑
- 按类型注册到ComponentManager
- 支持按实体和类型快速查询

### 5.3 System
- 纯逻辑处理器，不持有状态
- 由SystemManager按优先级调度
- 每帧执行update(deltaTime)

### 5.4 游戏组件定义

| 组件名 | 属性 | 用途 |
|--------|------|------|
| PositionComponent | x, y | 实体在网格中的坐标 |
| RenderableComponent | glyph, color, bgColor | 渲染符号与颜色 |
| PlayerComponent | (标记组件) | 标识玩家控制的实体 |
| CollidableComponent | solid | 标识实体是否可碰撞 |

## 6. BSP树地牢生成算法

1. 从整个地图区域开始，递归二分分割
2. 每个叶子节点生成一个随机大小的房间
3. 在兄弟节点之间挖通走廊
4. 回溯合并时连接子节点走廊
5. 返回包含墙壁、地板、通道的二维网格

## 7. 渲染设计

- 使用Canvas 2D Context逐格绘制
- 每格尺寸：16x16像素
- 视口跟随玩家居中
- 瓦片类型映射：
  - 墙壁(#): 深灰色填充
  - 地板(.): 暗色填充
  - 走廊(·): 棕色填充
  - 玩家(@): 金色符号
  - 出口(>): 绿色符号
