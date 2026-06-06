# 多模块 API 网关服务

一个功能完整的多模块 API 网关服务，实现了动态路由、流量染色和智能负载均衡功能。

## 功能特性

### 1. 动态路由模块
- 支持从本地 JSON 配置文件加载路由规则
- 配置文件热更新（文件监听自动重载）
- 支持 HTTP 方法匹配和路径前缀匹配
- 可通过 API 手动触发配置重载

### 2. 流量染色模块
- 解析 `x-canary` 请求头，识别灰度流量
- 自动生成/透传 `x-request-id`、`x-trace-id`
- 支持多种染色规则：请求头、查询参数、路径、IP 段
- 自动注入 `x-canary-tag` 内部标签

### 3. 负载均衡模块
- 多种负载均衡策略：加权轮询、轮询、随机、最少连接
- 根据 `x-canary-tag` 将流量转发到不同集群（正常/灰度）
- 实时请求统计，支持按集群查看流量分布
- 连接计数管理

## 项目结构

```
a12/
├── config/
│   └── routes.json              # 路由配置文件
├── gateway/
│   ├── src/
│   │   ├── modules/
│   │   │   ├── dynamicRouter.js    # 动态路由模块
│   │   │   ├── trafficDye.js       # 流量染色模块
│   │   │   └── loadBalancer.js     # 负载均衡模块
│   │   └── index.js                # 网关主入口
│   ├── Dockerfile
│   └── package.json
├── upstream/
│   ├── normal/                 # 正常版上游服务 (v1)
│   │   ├── src/index.js
│   │   ├── Dockerfile
│   │   └── package.json
│   └── canary/                 # 灰度版上游服务 (v2)
│       ├── src/index.js
│       ├── Dockerfile
│       └── package.json
├── docker-compose.yml          # 生产环境编排
├── docker-compose.dev.yml      # 开发环境编排（含 Etcd）
├── package.json
└── README.md
```

## 快速开始

### 方式一：使用 Docker Compose（推荐）

```bash
# 启动所有服务
docker-compose up -d

# 查看服务状态
docker-compose ps

# 查看日志
docker-compose logs -f api-gateway

# 停止服务
docker-compose down
```

### 方式二：本地开发运行

```bash
# 安装所有依赖
npm install

# 启动所有服务（网关 + 两个上游）
npm run dev
```

### 方式三：单独运行

```bash
# 安装各模块依赖
cd gateway && npm install && cd ..
cd upstream/normal && npm install && cd ../..
cd upstream/canary && npm install && cd ../..

# 分别启动
npm run start:upstream-normal
npm run start:upstream-canary
npm run start:gateway
```

## 端口映射

| 服务 | 端口 | 说明 |
|------|------|------|
| API Gateway | 8080 | 网关入口 |
| Upstream Normal (v1) | 3001 | 正常版上游服务 |
| Upstream Canary (v2) | 3002 | 灰度版上游服务 |
| Etcd (开发模式) | 2379 | 配置中心（可选） |

## API 使用示例

### 1. 正常流量（转发到 v1 集群）

```bash
# 不带 x-canary 头，转发到正常集群
curl http://localhost:8080/api/users
```

**响应示例（来自 v1 正常集群）：**
```json
{
  "version": "v1.0.0",
  "service": "normal",
  "data": [
    {"id": 1, "name": "John Doe", "version": "normal-v1"}
  ]
}
```

### 2. 灰度流量（转发到 v2 集群）

```bash
# 带 x-canary: true 头，转发到灰度集群
curl -H "x-canary: true" http://localhost:8080/api/users
```

**响应示例（来自 v2 灰度集群）：**
```json
{
  "version": "v2.0.0",
  "service": "canary",
  "data": [
    {"id": 1, "name": "John Doe", "email": "john@example.com", "version": "canary-v2", "feature": "new-email-field"}
  ]
}
```

### 3. 网关管理接口

```bash
# 网关健康检查
curl http://localhost:8080/gateway/health

# 查看路由配置
curl http://localhost:8080/gateway/routes

# 查看负载均衡统计
curl http://localhost:8080/gateway/stats

# 手动重载路由配置
curl -X POST http://localhost:8080/gateway/reload
```

### 4. 查看响应头中的流量信息

```bash
# 查看响应头，确认流量走向
curl -v http://localhost:8080/api/orders/1001

# 带灰度标识
curl -v -H "x-canary: true" http://localhost:8080/api/orders/1001
```

**响应头示例：**
```
x-request-id: 550e8400-e29b-41d4-a716-446655440000
x-canary-tag: canary
x-upstream-cluster: canary
x-upstream-service: order-service
x-upstream-target: upstream-canary:3002
x-proxy-latency: 15
```

## 路由配置说明

编辑 `config/routes.json` 添加或修改路由：

```json
{
  "routes": [
    {
      "id": "api-users",
      "path": "/api/users",
      "methods": ["GET", "POST"],
      "upstream": {
        "service": "user-service",
        "normal": {
          "targets": [
            {"host": "upstream-normal", "port": 3001, "weight": 100}
          ]
        },
        "canary": {
          "targets": [
            {"host": "upstream-canary", "port": 3002, "weight": 50}
          ]
        }
      },
      "timeout": 30000
    }
  ]
}
```

### 负载均衡策略

通过环境变量 `LB_STRATEGY` 指定：
- `weighted_round_robin`（默认）：加权轮询
- `round_robin`：轮询
- `random`：随机
- `least_connections`：最少连接

```bash
# 使用最少连接策略
LB_STRATEGY=least_connections npm run start:gateway
```

## 灰度发布场景

### 场景 1：按请求头灰度
```bash
curl -H "x-canary: true" http://localhost:8080/api/users
```

### 场景 2：按用户 ID 灰度（自定义染色规则）
在 `gateway/src/index.js` 中添加自定义染色规则：
```javascript
trafficDye.addDyeRule({
  name: 'vip-users-canary',
  conditions: [
    { type: 'header', key: 'x-user-id', operator: 'regex', value: '^vip_.*' }
  ],
  tag: 'canary'
});
```

### 场景 3：按 IP 段灰度
```javascript
trafficDye.addDyeRule({
  name: 'internal-ip-canary',
  conditions: [
    { type: 'ip', operator: 'in_range', value: '192.168.1.100-192.168.1.200' }
  ],
  tag: 'canary'
});
```

## 配置热更新

修改 `config/routes.json` 后，网关会自动检测并重新加载配置，无需重启。

也可以手动触发：
```bash
curl -X POST http://localhost:8080/gateway/reload
```

## 监控与观测

### 请求追踪
所有请求都带有 `x-request-id` 和 `x-trace-id`，便于全链路追踪。

### 流量统计
```bash
curl http://localhost:8080/gateway/stats
```

**响应示例：**
```json
{
  "loadBalancerStats": [
    {
      "target": "upstream-normal:3001",
      "cluster": "normal",
      "service": "user-service",
      "requests": 150,
      "connections": 2
    },
    {
      "target": "upstream-canary:3002",
      "cluster": "canary",
      "service": "user-service",
      "requests": 50,
      "connections": 1
    }
  ]
}
```

## 开发环境

开发模式还包含 Etcd 服务，方便后续扩展配置中心功能：

```bash
# 启动开发环境（含 Etcd）
docker-compose -f docker-compose.dev.yml up -d
```

## 许可证

MIT
