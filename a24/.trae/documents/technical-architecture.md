## 1. 架构设计

三级进程架构设计，确保各模块职责分离，稳定性和可扩展性。

```mermaid
flowchart TB
    subgraph "渲染进程 (React)"
        A["聊天界面"]
        B["知识库管理"]
        C["模型配置"]
        D["系统设置"]
    end
    
    subgraph "Electron 主进程 (Node.js)"
        E["IPC 服务"]
        F["文件系统管理"]
        G["FFI 绑定层"]
        H["Socket 客户端"]
        I["窗口管理"]
    end
    
    subgraph "Python RAG 子进程"
        J["Socket 服务端"]
        K["文本分块器"]
        L["Embedding 模型"]
        M["ChromaDB"]
    end
    
    subgraph "C++ CUDA DLL"
        N["GGUF 解析器"]
        O["CUDA 推理引擎"]
        P["显存管理器"]
    end
    
    A & B & C & D -->|Electron IPC| E
    G -->|ffi-napi| N & O & P
    H -->|TCP Socket| J
    K --> L --> M
```

## 2. 技术选型说明

| 层级 | 技术栈 | 版本 | 说明 |
|------|--------|------|------|
| 桌面框架 | Electron | 28.x | 跨平台桌面应用框架 |
| 前端框架 | React | 18.x | 用户界面开发 |
| 构建工具 | Vite | 5.x | 前端构建和热更新 |
| 样式方案 | TailwindCSS | 3.x | 原子化 CSS 框架 |
| 状态管理 | Zustand | 4.x | 轻量级状态管理 |
| FFI 绑定 | ffi-napi | 4.x | Node.js 调用 C++ DLL |
| IPC 通信 | Electron IPC | - | 渲染进程与主进程通信 |
| Socket 通信 | net (Node.js) + socket (Python) | - | 主进程与 Python 通信 |
| RAG 引擎 | Python | 3.11 | 知识库处理子进程 |
| 向量数据库 | ChromaDB | 0.4.x | 本地向量存储检索 |
| Embedding | sentence-transformers | - | 文本向量化 |
| 文档解析 | PyPDF2 + python-docx | - | PDF/Word 文档解析 |
| 推理引擎 | C++ + CUDA | 12.x | GGUF 模型本地推理 |

## 3. 目录结构

```
project/
├── electron/                    # Electron 主进程
│   ├── main.ts                  # 主进程入口
│   ├── preload.ts               # 预加载脚本
│   ├── ipc/                     # IPC 处理器
│   │   ├── chat.ts              # 对话相关 IPC
│   │   ├── knowledge.ts         # 知识库相关 IPC
│   │   └── model.ts             # 模型相关 IPC
│   ├── ffi/                     # FFI 绑定
│   │   └── cudaInference.ts     # CUDA 推理绑定
│   └── services/                # 服务层
│       ├── pythonBridge.ts      # Python Socket 桥接
│       └── fileManager.ts       # 文件系统管理
├── python/                      # Python RAG 子进程
│   ├── main.py                  # Python 入口
│   ├── socket_server.py         # Socket 服务
│   ├── rag/                     # RAG 模块
│   │   ├── chunker.py           # 文本分块
│   │   ├── embedding.py         # 向量化
│   │   └── vector_store.py      # 向量存储
│   └── parsers/                 # 文档解析器
│       ├── pdf_parser.py
│       └── docx_parser.py
├── cpp/                         # C++ CUDA 推理库
│   ├── CMakeLists.txt
│   ├── include/
│   │   └── inference.h
│   └── src/
│       ├── inference.cpp
│       ├── gguf_parser.cpp
│       └── cuda_kernel.cu
├── src/                         # React 渲染进程
│   ├── main.tsx
│   ├── App.tsx
│   ├── components/              # UI 组件
│   │   ├── chat/
│   │   ├── knowledge/
│   │   ├── model/
│   │   └── settings/
│   ├── store/                   # Zustand 状态
│   │   ├── chatStore.ts
│   │   └── appStore.ts
│   ├── ipc/                     # IPC 调用封装
│   │   └── renderer.ts
│   └── styles/
├── dist/                        # 构建输出
├── models/                      # GGUF 模型存储
└── data/                        # 应用数据
    ├── knowledge/               # 知识库文件
    └── chroma/                  # ChromaDB 数据
```

## 4. IPC 通信定义

### 4.1 渲染进程 → 主进程 (invoke)

```typescript
// 对话相关
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

// 发送消息，返回流式响应
type SendMessage = (
  conversationId: string,
  message: string,
  useRAG: boolean,
  onToken: (token: string) => void
) => Promise<void>;

// 知识库相关
type UploadDocument = (filePath: string) => Promise<{
  documentId: string;
  status: 'processing' | 'completed' | 'error';
}>;

type SearchKnowledge = (
  query: string,
  topK: number
) => Promise<Array<{
  content: string;
  source: string;
  score: number;
}>>;

// 模型相关
interface ModelInfo {
  id: string;
  name: string;
  path: string;
  size: string;
  quant: string;
  loaded: boolean;
}

type LoadModel = (modelId: string) => Promise<boolean>;
type GetModelList = () => Promise<ModelInfo[]>;
type GetGPUStatus = () => Promise<{
  memoryUsed: number;
  memoryTotal: number;
  temperature: number;
}>;
```

### 4.2 Socket 通信协议 (主进程 ↔ Python)

```typescript
// 消息格式
interface SocketMessage {
  type: 'upload' | 'search' | 'status' | 'error';
  id: string;
  payload: any;
}

// 文档上传请求
// type: 'upload'
interface UploadPayload {
  filePath: string;
  documentId: string;
  chunkSize: number;
  chunkOverlap: number;
}

// 检索请求
// type: 'search'
interface SearchPayload {
  query: string;
  topK: number;
  collection: string;
}

// 状态响应
interface StatusResponse {
  documentId: string;
  status: 'processing' | 'completed' | 'error';
  progress: number;
  chunks?: number;
}
```

## 5. FFI 接口定义 (C++ DLL)

```cpp
// inference.h
#ifdef __cplusplus
extern "C" {
#endif

typedef void* ModelHandle;
typedef void (*TokenCallback)(const char* token, void* userData);

// 加载 GGUF 模型
ModelHandle load_model(const char* model_path, int gpu_device);

// 释放模型
void free_model(ModelHandle handle);

// 流式推理
void infer_stream(
  ModelHandle handle,
  const char* prompt,
  int max_tokens,
  float temperature,
  float top_p,
  TokenCallback callback,
  void* userData
);

// 获取 GPU 信息
int get_gpu_count();
void get_gpu_memory(int device, size_t* used, size_t* total);
float get_gpu_temperature(int device);

#ifdef __cplusplus
}
#endif
```

## 6. 数据模型

### 6.1 会话数据模型

```mermaid
erDiagram
    CONVERSATION {
        string id PK
        string title
        datetime createdAt
        datetime updatedAt
    }
    
    MESSAGE {
        string id PK
        string conversationId FK
        string role
        string content
        datetime timestamp
        string tokens
    }
    
    CONVERSATION ||--o{ MESSAGE : contains
```

### 6.2 知识库数据模型

```mermaid
erDiagram
    DOCUMENT {
        string id PK
        string name
        string filePath
        long fileSize
        string status
        int chunkCount
        datetime createdAt
    }
    
    CHUNK {
        string id PK
        string documentId FK
        string content
        int startIndex
        int endIndex
        float embeddingVector
    }
    
    DOCUMENT ||--o{ CHUNK : contains
```

## 7. 关键设计决策

### 7.1 进程间通信选择
- **渲染 ↔ 主进程**：使用 Electron 内置 IPC，安全可靠
- **主进程 ↔ Python**：使用 TCP Socket，跨语言通信稳定，支持长连接
- **主进程 ↔ C++**：使用 ffi-napi，性能开销小，直接调用原生代码

### 7.2 模型推理设计
- 采用流式推理，提升用户体验
- GPU 显存管理由 C++ 层负责，避免 Node.js GC 影响
- 支持动态卸载模型，释放显存资源

### 7.3 RAG 独立进程
- Python 生态丰富，Embedding 和向量数据库成熟
- 独立进程避免阻塞 Electron UI
- 崩溃隔离，Python 进程不影响主应用
