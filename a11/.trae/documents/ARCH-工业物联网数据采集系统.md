## 1. 架构设计

```mermaid
graph TD
    subgraph "Web管理后台 (React)"
        A["设备配置页面"]
        B["实时监控页面"]
        C["API Client (Axios)"]
        D["WebSocket连接"]
        E["ECharts图表组件"]
    end

    subgraph "后端网关服务 (Go)"
        F["RESTful API (Gin)"]
        G["设备配置管理"]
        H["采集任务调度器"]
        I["Modbus TCP客户端"]
        J["MQTT发布客户端"]
        K["数据缓存层"]
        L["配置热更新模块"]
    end

    subgraph "模拟设备层"
        M["Modbus TCP模拟器 (PLC1)"]
        N["Modbus TCP模拟器 (PLC2)"]
    end

    subgraph "消息中间件"
        O["MQTT Broker (Mosquitto)"]
    end

    A --> C
    B --> C
    B --> D
    C --> F
    D --> F
    F --> G
    F --> K
    G --> L
    L --> H
    H --> I
    I --> M
    I --> N
    I --> K
    K --> D
    I --> J
    J --> O
```

## 2. 技术描述

### 2.1 技术栈选择

- **前端**：React 18 + TypeScript + Vite 5 + Tailwind CSS 3 + Ant Design 5 + ECharts 5
- **后端**：Go 1.21 + Gin v1.9 + gorilla/websocket
- **Modbus库**：`github.com/things-go/go-modbus`
- **MQTT库**：`github.com/eclipse/paho.mqtt.golang`
- **数据存储**：SQLite（配置持久化） + 内存缓存（实时数据）
- **MQTT Broker**：Eclipse Mosquitto（Docker部署）

### 2.2 项目目录结构

```
.
├── frontend/                    # React前端项目
│   ├── src/
│   │   ├── components/          # 公共组件
│   │   ├── pages/               # 页面组件
│   │   │   ├── DeviceConfig/    # 设备配置页
│   │   │   └── Dashboard/       # 实时监控页
│   │   ├── services/            # API服务
│   │   ├── store/               # 状态管理 (Zustand)
│   │   └── utils/               # 工具函数
│   └── package.json
├── backend/                     # Go后端项目
│   ├── cmd/
│   │   └── gateway/             # 网关服务入口
│   ├── internal/
│   │   ├── api/                 # RESTful API层
│   │   ├── config/              # 配置管理
│   │   ├── modbus/              # Modbus TCP模块
│   │   ├── mqtt/                # MQTT发布模块
│   │   ├── scheduler/           # 任务调度器
│   │   └── models/              # 数据模型
│   ├── pkg/                     # 公共包
│   └── go.mod
└── docker/                      # Docker编排
    └── docker-compose.yml
```

## 3. 前端路由定义

| 路由路径 | 页面名称 | 用途 |
|----------|----------|------|
| `/` | 实时监控仪表盘 | 数据曲线展示、设备状态概览 |
| `/devices` | 设备配置管理 | PLC设备增删改查、寄存器配置 |
| `/settings` | 系统设置 | MQTT Broker配置、全局参数设置 |

## 4. API 定义

### 4.1 TypeScript 类型定义

```typescript
// 寄存器配置
interface RegisterConfig {
  id: string;
  name: string;
  address: number;      // 起始地址
  quantity: number;     // 寄存器数量
  dataType: 'uint16' | 'int16' | 'uint32' | 'int32' | 'float32';
  unit: string;         // 单位
}

// PLC设备配置
interface DeviceConfig {
  id: string;
  name: string;
  ip: string;
  port: number;
  slaveId: number;
  pollInterval: number; // 采集间隔(ms)
  registers: RegisterConfig[];
  enabled: boolean;
  status: 'online' | 'offline' | 'error';
  lastUpdate?: number;
}

// 实时数据点
interface DataPoint {
  deviceId: string;
  registerId: string;
  timestamp: number;
  value: number;
  rawValue: number[];
}

// MQTT配置
interface MqttConfig {
  broker: string;
  port: number;
  clientId: string;
  username?: string;
  password?: string;
  topicPrefix: string;
  qos: 0 | 1 | 2;
}
```

### 4.2 RESTful API 接口

| 方法 | 路径 | 描述 | 请求体 | 响应体 |
|------|------|------|--------|--------|
| GET | `/api/v1/devices` | 获取设备列表 | - | `DeviceConfig[]` |
| GET | `/api/v1/devices/:id` | 获取单个设备详情 | - | `DeviceConfig` |
| POST | `/api/v1/devices` | 创建设备 | `DeviceConfig` | `DeviceConfig` |
| PUT | `/api/v1/devices/:id` | 更新设备 | `DeviceConfig` | `DeviceConfig` |
| DELETE | `/api/v1/devices/:id` | 删除设备 | - | `{ success: boolean }` |
| POST | `/api/v1/devices/:id/start` | 启动采集任务 | - | `{ success: boolean }` |
| POST | `/api/v1/devices/:id/stop` | 停止采集任务 | - | `{ success: boolean }` |
| GET | `/api/v1/data/latest` | 获取最新数据 | `?deviceId=<id>` | `DataPoint[]` |
| GET | `/api/v1/data/history` | 获取历史数据 | `?deviceId=<id>&start=<ts>&end=<ts>` | `DataPoint[]` |
| GET | `/api/v1/config/mqtt` | 获取MQTT配置 | - | `MqttConfig` |
| PUT | `/api/v1/config/mqtt` | 更新MQTT配置 | `MqttConfig` | `MqttConfig` |

### 4.3 WebSocket 接口

- 路径：`/ws/realtime`
- 功能：实时推送采集数据
- 消息格式：
  ```json
  {
    "type": "data",
    "payload": {
      "deviceId": "dev_001",
      "registerId": "reg_001",
      "timestamp": 1717209600000,
      "value": 25.6,
      "rawValue": [16842, 6554]
    }
  }
  ```

## 5. 后端服务架构

```mermaid
graph TD
    subgraph "API层"
        A["Gin HTTP Server"]
        B["WebSocket Handler"]
        C["REST API Handlers"]
    end

    subgraph "核心服务层"
        D["设备配置服务"]
        E["任务调度管理器"]
        F["配置热更新监听器"]
    end

    subgraph "采集模块"
        G["Modbus TCP Client 1"]
        H["Modbus TCP Client 2"]
        I["Modbus TCP Client N"]
    end

    subgraph "数据处理层"
        J["数据解析转换器"]
        K["内存数据缓存"]
        L["数据发布管理器"]
    end

    subgraph "外部通信"
        M["MQTT Publisher"]
        N["SQLite 持久化"]
    end

    A --> B
    A --> C
    C --> D
    D --> N
    D --> F
    F --> E
    E --> G
    E --> H
    E --> I
    G --> J
    H --> J
    I --> J
    J --> K
    K --> B
    J --> L
    L --> M
```

## 6. 数据模型

### 6.1 ER图

```mermaid
erDiagram
    DEVICE ||--o{ REGISTER : has
    DEVICE ||--o{ DATA_POINT : produces
    REGISTER ||--o{ DATA_POINT : "generates"
    MQTT_CONFIG ||--|| SYSTEM : "belongs to"

    DEVICE {
        string id PK
        string name
        string ip
        int port
        int slave_id
        int poll_interval
        boolean enabled
        string status
        datetime created_at
        datetime updated_at
    }

    REGISTER {
        string id PK
        string device_id FK
        string name
        int address
        int quantity
        string data_type
        string unit
        datetime created_at
    }

    DATA_POINT {
        string id PK
        string device_id FK
        string register_id FK
        datetime timestamp
        float value
        blob raw_value
    }

    MQTT_CONFIG {
        int id PK
        string broker
        int port
        string client_id
        string username
        string password
        string topic_prefix
        int qos
        datetime updated_at
    }
```

### 6.2 DDL 语句

```sql
-- 设备表
CREATE TABLE devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ip TEXT NOT NULL,
    port INTEGER NOT NULL,
    slave_id INTEGER NOT NULL DEFAULT 1,
    poll_interval INTEGER NOT NULL DEFAULT 1000,
    enabled BOOLEAN NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'offline',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 寄存器表
CREATE TABLE registers (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    name TEXT NOT NULL,
    address INTEGER NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    data_type TEXT NOT NULL DEFAULT 'uint16',
    unit TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

-- 数据表（可选，用于短时间历史存储）
CREATE TABLE data_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    register_id TEXT NOT NULL,
    timestamp DATETIME NOT NULL,
    value REAL NOT NULL,
    raw_value BLOB,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (register_id) REFERENCES registers(id) ON DELETE CASCADE
);
CREATE INDEX idx_data_timestamp ON data_points(timestamp);
CREATE INDEX idx_data_device ON data_points(device_id);

-- MQTT配置表
CREATE TABLE mqtt_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    broker TEXT NOT NULL DEFAULT 'localhost',
    port INTEGER NOT NULL DEFAULT 1883,
    client_id TEXT NOT NULL DEFAULT 'iot-gateway',
    username TEXT,
    password TEXT,
    topic_prefix TEXT NOT NULL DEFAULT 'iot/devices',
    qos INTEGER NOT NULL DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 初始化默认MQTT配置
INSERT OR IGNORE INTO mqtt_config (id, broker, port, client_id, topic_prefix, qos)
VALUES (1, 'localhost', 1883, 'iot-gateway', 'iot/devices', 0);
```
