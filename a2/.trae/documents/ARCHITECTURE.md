## 1. 架构设计

```mermaid
flowchart TB
    subgraph "Node.js 托管服务"
        N1["Express 静态文件服务器"]
        N2["API 健康检查端点"]
    end
    
    subgraph "浏览器端"
        subgraph "React 前端 (Vite 构建)"
            F1["UI 组件层\n(图片上传、文本输入、结果展示)"]
            F2["业务逻辑层\n(图片处理、状态管理)"]
            F3["WASM 适配层\n(类型定义、内存管理)"]
        end
        
        subgraph "WebAssembly 模块 (Rust 编译)"
            W1["LSB 嵌入算法"]
            W2["LSB 提取算法"]
            W3["数据校验模块"]
        end
    end
    
    subgraph "开发工具链"
        T1["wasm-pack\n(Rust → WASM 编译)"]
        T2["Vite\n(前端构建 + WASM 集成)"]
        T3["cargo\n(Rust 包管理)"]
        T4["npm\n(Node.js 包管理)"]
    end
    
    F3 -->|调用| W1
    F3 -->|调用| W2
    F3 -->|调用| W3
    N1 -->|托管| F1
    N1 -->|托管| W1
    T1 -->|编译生成| W1
    T2 -->|构建| F1
```

**架构特点：**
- 前后端分离：Node.js 仅负责静态资源托管，核心计算在浏览器端完成
- WASM 模块独立：Rust 代码独立编译，不依赖前端框架
- 高性能计算：LSB 算法由 Rust 实现，通过 WebAssembly 获得接近原生的性能
- 内存安全：Rust 的所有权系统保证 WASM 模块的内存安全

## 2. 技术栈描述

### 2.1 Rust WASM 层
- **Rust**：核心算法实现语言，提供内存安全和高性能
- **wasm-bindgen**：Rust 与 JavaScript 交互的桥梁
- **web-sys**：Web API 的 Rust 绑定（用于操作 ImageData 等）
- **wasm-pack**：Rust 到 WASM 的编译打包工具
- **Cargo**：Rust 包管理和构建工具

### 2.2 前端层
- **React 18**：UI 框架，使用函数组件和 Hooks
- **TypeScript**：类型安全的 JavaScript 超集
- **Vite**：新一代前端构建工具，支持 WASM 导入
- **Tailwind CSS 3**：原子化 CSS 框架
- **framer-motion**：React 动画库，实现流畅的交互动画

### 2.3 后端层
- **Node.js**：JavaScript 运行时
- **Express 4**：轻量级 Web 框架，用于托管静态文件
- **cors**：跨域资源共享中间件

### 2.4 开发工具
- **concurrently**：同时运行多个命令（Rust 编译 + 前端构建 + Node 服务）
- **wait-on**：等待资源就绪后再执行后续命令

## 3. 项目目录结构

```
e:\solo3\a2\
├── wasm/                          # Rust WASM 模块（独立项目）
│   ├── src/
│   │   ├── lib.rs                 # WASM 入口，导出函数
│   │   ├── lsb/
│   │   │   ├── embed.rs           # LSB 嵌入算法
│   │   │   ├── extract.rs         # LSB 提取算法
│   │   │   └── mod.rs
│   │   └── utils.rs               # 工具函数
│   ├── Cargo.toml                 # Rust 依赖配置
│   └── pkg/                       # wasm-pack 编译输出
│
├── frontend/                      # React 前端项目
│   ├── src/
│   │   ├── components/
│   │   │   ├── ImageUploader.tsx  # 图片上传组件
│   │   │   ├── TextInput.tsx      # 文本输入组件
│   │   │   ├── ResultDisplay.tsx  # 结果展示组件
│   │   │   ├── Header.tsx         # 头部导航组件
│   │   │   └── TechInfo.tsx       # 技术信息组件
│   │   ├── hooks/
│   │   │   └── useWasm.ts         # WASM 加载 Hook
│   │   ├── utils/
│   │   │   ├── imageProcessor.ts  # 图片处理工具
│   │   │   └── wasmTypes.ts       # WASM 类型定义
│   │   ├── App.tsx                # 主应用组件
│   │   ├── main.tsx               # 应用入口
│   │   └── index.css              # 全局样式 + Tailwind
│   ├── public/
│   ├── index.html
│   ├── vite.config.ts             # Vite 配置
│   ├── tsconfig.json
│   └── package.json
│
├── server/                        # Node.js 后端服务
│   ├── src/
│   │   └── server.ts              # Express 服务器
│   └── package.json
│
└── package.json                   # 根 package.json（脚本管理）
```

## 4. 路由定义（Node.js 服务）

| 路由 | 方法 | 用途 |
|-------|------|---------|
| `/` | GET | 返回前端应用首页 |
| `/health` | GET | 服务健康检查 |
| `/assets/*` | GET | 静态资源访问（JS、CSS、WASM） |
| `/wasm/*` | GET | WASM 模块访问 |

## 5. WASM 模块 API 定义

### 5.1 TypeScript 类型定义

```typescript
// wasmTypes.ts
export interface LSBWasmModule {
  /**
   * 将文本嵌入到图片像素数据中
   * @param pixelData - 原始图片像素数据 (RGBA)
   * @param width - 图片宽度
   * @param height - 图片高度
   * @param text - 要嵌入的秘密文本
   * @returns 处理后的像素数据
   */
  embed_text(
    pixelData: Uint8ClampedArray,
    width: number,
    height: number,
    text: string
  ): Uint8Array;

  /**
   * 从图片像素数据中提取隐藏的文本
   * @param pixelData - 包含隐藏信息的像素数据
   * @param width - 图片宽度
   * @param height - 图片高度
   * @returns 提取出的秘密文本
   */
  extract_text(
    pixelData: Uint8ClampedArray,
    width: number,
    height: number
  ): string;

  /**
   * 计算图片可容纳的最大文本长度
   * @param width - 图片宽度
   * @param height - 图片高度
   * @returns 最大字符数
   */
  get_max_text_length(width: number, height: number): number;
}

export type WasmLoadStatus = 'loading' | 'ready' | 'error';
```

### 5.2 Rust 函数签名

```rust
// src/lib.rs
#[wasm_bindgen]
pub fn embed_text(
    pixel_data: &[u8],
    width: u32,
    height: u32,
    text: &str,
) -> Vec<u8>

#[wasm_bindgen]
pub fn extract_text(
    pixel_data: &[u8],
    width: u32,
    height: u32,
) -> String

#[wasm_bindgen]
pub fn get_max_text_length(width: u32, height: u32) -> u32
```

## 6. 核心算法原理

### 6.1 LSB 嵌入算法
1. 将秘密文本转换为 UTF-8 字节数组
2. 在字节数组前添加 4 字节的长度头部（大端序）
3. 遍历图片像素的 R、G、B 通道（跳过 A 通道）
4. 清除每个通道值的最低有效位
5. 将消息的每一位依次嵌入到通道的最低有效位
6. 返回处理后的像素数据

### 6.2 LSB 提取算法
1. 读取前 32 位（4 字节 × 8 位）得到消息长度
2. 根据消息长度读取对应数量的位
3. 将位组合为字节数组
4. 将字节数组解码为 UTF-8 字符串

## 7. 性能与安全考虑

### 7.1 性能优化
- WASM 模块使用 `opt-level = "s"` 优化，减小体积
- 像素数据通过 `Uint8ClampedArray` 高效传递
- 避免不必要的数据拷贝，使用 `&[u8]` 零拷贝访问

### 7.2 安全考虑
- 所有计算在客户端完成，数据不上传服务器
- Rust 的内存安全保证没有缓冲区溢出
- 文本长度校验防止数组越界
- WASM 在沙箱环境中运行，隔离浏览器上下文

## 8. 构建与部署

### 8.1 构建命令
```bash
# 1. 编译 Rust WASM
cd wasm && wasm-pack build --target web --out-dir ../frontend/public/wasm

# 2. 构建前端
cd frontend && npm run build

# 3. 启动 Node 服务
cd server && npm start
```

### 8.2 开发命令
```bash
# 使用 concurrently 同时运行
npm run dev
```
