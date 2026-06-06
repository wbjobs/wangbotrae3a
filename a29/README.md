# WASM SAGA ORCHESTRATOR

沙箱化 Serverless 函数编排及分布式事务协调器 - 一个轻量级的边缘计算函数平台。

## 项目概述

本项目是一个基于 Deno + WebAssembly 的 Serverless 函数编排平台，实现了 Saga 模式的分布式事务协调器。主要特性包括：

- **Wasm 沙箱隔离**: 使用 WASI Preview 2 接口加载用户上传的 Wasm 函数，实现安全隔离
- **Saga 分布式事务**: 当某个 Wasm 函数执行失败时，自动逆序调用已执行函数的 Compensate 方法
- **函数编排引擎**: 支持定义多步骤工作流，管理函数执行顺序和数据传递
- **CLI 工具**: 提供 deploy、invoke、rollback 等命令，支持本地模拟 Wasm 沙箱环境进行调试
- **HTTP API 服务**: 内置 HTTP 服务器，支持 RESTful API 调用

## 项目架构

```
┌─────────────────────────────────────────────────────────────┐
│                      CLI / HTTP API                          │
├─────────────────────────────────────────────────────────────┤
│                  函数编排引擎 (Orchestrator)                  │
├─────────────────────────────────────────────────────────────┤
│              Saga 分布式事务协调器 (Coordinator)              │
├─────────────────────────────────────────────────────────────┤
│            Wasm 函数注册表 (Registry) + 沙箱 (Sandbox)        │
├─────────────────────────────────────────────────────────────┤
│              WASI Preview 2 接口 + Deno 运行时                │
└─────────────────────────────────────────────────────────────┘
```

### 模块分离

1. **Deno 核心运行时** (`core/`)
   - `core/wasm/`: Wasm 沙箱加载器和 WASI Preview 2 实现
   - `core/saga/`: Saga 模式分布式事务协调器
   - `core/orchestrator/`: 函数编排引擎
   - `core/common/`: 公共类型定义、错误类和工具函数

2. **Wasm 函数 SDK** (`sdk/assemblyscript/`)
   - AssemblyScript SDK，用于编写可在平台上运行的 Wasm 函数

3. **CLI 工具** (`cli/`)
   - 命令行工具，支持 deploy、invoke、rollback 等命令
   - 内置 HTTP API 服务器

## 快速开始

### 前置要求

- Deno >= 1.40.0
- Node.js >= 18 (仅用于编译 AssemblyScript 函数)

### 运行演示

```bash
# 运行演示脚本
deno run --allow-read --allow-write --allow-env --unstable-wasi examples/demo.ts
```

### 运行 CLI 工具

```bash
# 查看帮助
deno run --allow-net --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts help

# 启动本地服务
deno run --allow-net --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts start

# 部署函数
deno run --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts deploy my-function ./path/to/function.wasm

# 调用函数
deno run --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts invoke my-function --input '{"key": "value"}'

# 回滚事务
deno run --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts rollback <transaction-id>

# 列出资源
deno run --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts list functions
deno run --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts list workflows
deno run --allow-read --allow-write --allow-env --unstable-wasi cli/main.ts list transactions
```

### 运行测试

```bash
# 运行所有测试
deno test --allow-read --allow-write --allow-env --unstable-wasi tests/

# 运行单元测试
deno test --allow-read --allow-write --allow-env --unstable-wasi tests/unit/

# 运行集成测试
deno test --allow-read --allow-write --allow-env --unstable-wasi tests/integration/
```

## 核心概念

### Saga 模式分布式事务

Saga 模式是一种长活事务处理模式，将一个分布式事务拆分为多个本地事务，每个本地事务都有对应的补偿操作。当某个事务失败时，系统会按逆序执行之前已完成事务的补偿操作。

**工作原理：**

1. 按顺序执行工作流中的每个步骤
2. 每个步骤执行成功后，保存补偿数据
3. 如果某个步骤失败：
   - 停止执行后续步骤
   - 按逆序调用已执行步骤的 `compensate` 方法
   - 每个补偿方法使用之前保存的补偿数据进行回滚

### 工作流定义

工作流使用 JSON 格式定义，包含多个步骤：

```json
{
  "id": "order-processing",
  "name": "订单处理",
  "version": "1.0.0",
  "steps": [
    {
      "id": "step-1",
      "functionId": "inventory-check",
      "name": "库存检查",
      "input": { "action": "reserve" },
      "retryConfig": {
        "maxAttempts": 3,
        "backoffMs": 500,
        "backoffMultiplier": 2
      }
    },
    {
      "id": "step-2",
      "functionId": "payment-process",
      "name": "支付处理",
      "input": {}
    }
  ],
  "onFailure": "rollback"
}
```

**失败策略 (`onFailure`)：**
- `rollback`: 失败时自动回滚（默认）
- `stop`: 失败时停止，不回滚
- `continue`: 失败时继续执行后续步骤

### Wasm 函数接口

每个 Wasm 函数需要实现两个导出函数：

1. `execute(): i32` - 执行业务逻辑
2. `compensate(): i32` - 执行补偿逻辑

**AssemblyScript SDK 使用示例：**

```typescript
import {
  WasmFunction,
  FunctionInput,
  FunctionOutput,
  ExecutionContext,
  CompensationContext,
  createSuccessOutput,
  createErrorOutput,
  setCompensationData,
  logInfo,
  JSON,
} from "@wasm-saga/sdk";

class InventoryCheckFunction extends WasmFunction {
  execute(input: JSON.Obj, context: ExecutionContext): FunctionOutput {
    logInfo(`检查库存，订单ID: ${input.getString("orderId")}`);

    const productId = input.getString("productId");
    const quantity = input.getInteger("quantity")?.toI32() || 0;

    if (quantity > 100) {
      return createErrorOutput("库存不足");
    }

    const output = createSuccessOutput({
      reserved: true,
      remaining: 100 - quantity,
    });

    setCompensationData(output, {
      productId,
      quantity,
      action: "release",
    });

    return output;
  }

  compensate(input: JSON.Obj, context: CompensationContext): FunctionOutput {
    logInfo(`释放库存，原因: ${context.failureReason}`);

    const productId = input.getString("productId");
    const quantity = input.getInteger("quantity")?.toI32() || 0;

    return createSuccessOutput({
      released: true,
      productId,
      quantity,
    });
  }
}

registerFunction(new InventoryCheckFunction());
```

### 函数输入输出格式

**输入 (FunctionInput)：**
```typescript
{
  payload: {
    // 用户数据
    orderId: "ORD-001",
    productId: "SKU-001",
    quantity: 2
  },
  context: {
    functionId: "inventory-check",
    executionId: "uuid-xxx",
    transactionId: "uuid-xxx",
    stepIndex: 0,
    metadata: {
      stepName: "库存检查",
      workflowName: "订单处理"
    }
  }
}
```

**输出 (FunctionOutput)：**
```typescript
{
  success: true,
  data: {
    reserved: true,
    remaining: 98
  },
  compensationData: {
    productId: "SKU-001",
    quantity: 2
  }
}
```

## CLI 命令详解

### `deploy` - 部署函数

```bash
wasm-saga deploy <function-id> <wasm-path> [--metadata key=value,...]
```

**参数：**
- `function-id`: 函数唯一标识符
- `wasm-path`: Wasm 文件路径
- `--metadata`: 可选的元数据，多个用逗号分隔

**示例：**
```bash
wasm-saga deploy inventory-check ./build/inventory.wasm --metadata author=team-a,env=prod
```

### `invoke` - 调用函数或工作流

```bash
# 调用单个函数
wasm-saga invoke <function-id> [--input JSON]

# 调用工作流
wasm-saga invoke <workflow-id> --workflow [--input JSON]
```

**参数：**
- `--input`: JSON 格式的输入数据
- `--workflow`: 指定为工作流调用

**示例：**
```bash
# 调用函数
wasm-saga invoke inventory-check --input '{"productId": "SKU-001", "quantity": 2}'

# 调用工作流
wasm-saga invoke order-processing --workflow --input '{"orderId": "ORD-001", "items": [...]}'
```

### `rollback` - 手动回滚事务

```bash
wasm-saga rollback <transaction-id>
```

**示例：**
```bash
wasm-saga rollback 550e8400-e29b-41d4-a716-446655440000
```

### `list` - 列出资源

```bash
wasm-saga list [functions|workflows|transactions] [--verbose]
```

### `start` - 启动 HTTP 服务

```bash
wasm-saga start [--host 127.0.0.1] [--port 8080]
```

## HTTP API

### 健康检查
```
GET /health
GET /
```

### 函数管理
```
GET    /api/functions                 # 列出所有函数
GET    /api/functions/:id            # 获取函数详情
POST   /api/functions/:id            # 调用函数
```

**调用函数请求体：**
```json
{
  "payload": { "key": "value" },
  "metadata": { "traceId": "xxx" }
}
```

### 工作流管理
```
GET    /api/workflows                # 列出所有工作流
GET    /api/workflows/:id            # 获取工作流详情
POST   /api/workflows/:id            # 执行工作流
```

**执行工作流请求体：**
```json
{
  "orderId": "ORD-001",
  "customerId": "CUST-001",
  "items": [...]
}
```

### 事务管理
```
GET    /api/transactions             # 列出所有事务
GET    /api/transactions/:id         # 获取事务详情
POST   /api/transactions/:id/rollback # 回滚事务
```

## 沙箱配置

Wasm 沙箱支持以下配置选项：

```typescript
interface SandboxConfig {
  memoryPages?: number;           // 内存页数 (默认 256)
  maxExecutionTimeMs?: number;    // 最大执行时间 (默认 30000ms)
  enableWasi?: boolean;           // 启用 WASI (默认 true)
  allowedPaths?: string[];        // 允许访问的文件路径
  envVars?: Record<string, string>; // 环境变量
}
```

## Saga 配置

```typescript
interface SagaOptions {
  maxCompensationAttempts?: number;      // 补偿最大尝试次数 (默认 3)
  compensationBackoffMs?: number;        // 补偿退避时间 (默认 1000ms)
  continueOnCompensationFailure?: boolean; // 补偿失败时继续 (默认 false)
  enableLogging?: boolean;               // 启用日志 (默认 true)
  logDir?: string;                       // 日志目录 (默认 ./logs)
}
```

## 项目结构

```
.
├── cli/                          # CLI 工具
│   ├── main.ts                   # CLI 入口
│   └── commands/                 # 命令实现
│       ├── deploy.ts
│       ├── invoke.ts
│       ├── rollback.ts
│       ├── list.ts
│       └── start.ts
├── core/                         # 核心运行时
│   ├── mod.ts                    # 核心模块入口
│   ├── common/                   # 公共模块
│   │   ├── types.ts              # 类型定义
│   │   ├── errors.ts             # 错误类
│   │   ├── utils.ts              # 工具函数
│   │   └── mod.ts
│   ├── wasm/                     # Wasm 沙箱
│   │   ├── mod.ts
│   │   ├── wasi_preview2.ts      # WASI Preview 2 实现
│   │   ├── sandbox.ts            # Wasm 沙箱类
│   │   └── registry.ts           # 函数注册表
│   ├── saga/                     # Saga 事务协调器
│   │   ├── mod.ts
│   │   ├── types.ts              # Saga 类型定义
│   │   └── coordinator.ts        # Saga 协调器
│   └── orchestrator/             # 函数编排引擎
│       ├── mod.ts
│       ├── workflow_registry.ts  # 工作流注册表
│       └── engine.ts             # 编排引擎
├── sdk/                          # Wasm 函数 SDK
│   └── assemblyscript/           # AssemblyScript SDK
│       ├── package.json
│       ├── asconfig.json
│       └── assembly/
│           ├── index.ts          # SDK 入口
│           ├── types.ts          # 类型定义
│           ├── host.ts           # 主机函数
│           ├── function.ts       # 函数基类
│           └── exports.ts        # 导出函数
├── examples/                     # 示例
│   ├── demo.ts                   # 演示脚本
│   ├── workflows/                # 工作流示例
│   │   └── order-processing.json
│   └── functions/                # 函数示例
├── tests/                        # 测试
│   ├── unit/                     # 单元测试
│   │   └── saga_coordinator_test.ts
│   ├── integration/              # 集成测试
│   │   └── e2e_test.ts
│   └── utils/                    # 测试工具
│       ├── mock_sandbox.ts       # Mock 沙箱
│       └── wasm_generator.ts     # Wasm 生成器
├── deno.json                     # Deno 配置
└── README.md                     # 项目文档
```

## 编写 Wasm 函数

### 使用 AssemblyScript SDK

1. 安装依赖：
```bash
cd sdk/assemblyscript
npm install
```

2. 创建函数：
```typescript
// assembly/functions/my-function.ts
import {
  WasmFunction,
  FunctionOutput,
  ExecutionContext,
  CompensationContext,
  createSuccessOutput,
  createErrorOutput,
  setCompensationData,
  logInfo,
  JSON,
  registerFunction,
} from "../index.ts";

class MyFunction extends WasmFunction {
  execute(input: JSON.Obj, context: ExecutionContext): FunctionOutput {
    logInfo(`执行函数: ${context.functionId}`);

    // 业务逻辑
    const data = processInput(input);

    const output = createSuccessOutput(data);

    // 设置补偿数据
    setCompensationData(output, {
      action: "undo",
      data: data,
    });

    return output;
  }

  compensate(input: JSON.Obj, context: CompensationContext): FunctionOutput {
    logInfo(`补偿函数: ${context.functionId}`);
    logInfo(`失败原因: ${context.failureReason}`);

    // 补偿逻辑
    const result = undoAction(input);

    return createSuccessOutput(result);
  }
}

registerFunction(new MyFunction());
```

3. 编译为 Wasm：
```bash
npm run build
```

## 常见问题

**Q: 为什么选择 Wasm 作为函数执行环境？**
A: Wasm 提供了轻量级的沙箱隔离，启动速度快，内存占用低，支持多种语言编译（Rust、C/C++、AssemblyScript 等），非常适合边缘计算场景。

**Q: Saga 模式与传统分布式事务有什么区别？**
A: Saga 模式是一种长活事务模式，不使用两阶段提交，而是通过补偿操作来保证最终一致性。优点是性能高、不长期持有锁，适合微服务架构。

**Q: 补偿操作失败怎么办？**
A: 系统会重试补偿操作（默认 3 次）。如果重试后仍然失败，可以配置 `continueOnCompensationFailure` 决定是否继续其他补偿，或者人工介入处理。

## 开发计划

- [ ] 支持并行步骤执行
- [ ] 实现事务状态持久化
- [ ] 添加更多语言的 SDK (Rust, C/C++)
- [ ] 支持条件分支和循环
- [ ] 实现分布式调度器
- [ ] 添加监控和指标
- [ ] 支持工作流版本管理

## 许可证

MIT License
