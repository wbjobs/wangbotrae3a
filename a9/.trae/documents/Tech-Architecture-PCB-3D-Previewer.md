## 1. 架构设计

```mermaid
flowchart TB
    subgraph "前端应用"
        UI["React UI 组件"]
        Parser["Gerber/Excellon 解析器"]
        Renderer["Three.js 渲染器"]
        Store["状态管理 (Zustand)"]
    end
    
    subgraph "核心模块"
        FileUpload["文件上传模块"]
        GerberParser["Gerber 解析引擎"]
        DrillParser["Excellon 钻孔解析"]
        GeometryBuilder["3D 几何体构建"]
        LayerManager["图层管理器"]
    end
    
    UI --> FileUpload
    FileUpload --> Parser
    Parser --> GerberParser
    Parser --> DrillParser
    GerberParser --> GeometryBuilder
    DrillParser --> GeometryBuilder
    GeometryBuilder --> Renderer
    LayerManager --> Renderer
    Store --> UI
    Store --> Renderer
```

## 2. 技术描述

- **前端框架**：React@18 + TypeScript + Vite
- **3D 渲染**：Three.js + @react-three/fiber + @react-three/drei
- **样式方案**：TailwindCSS@3
- **状态管理**：Zustand
- **文件处理**：JSZip（用于压缩包解析）
- **代码规范**：ESLint + Prettier

## 3. 项目目录结构

```
src/
├── components/
│   ├── FileUpload.tsx      # 文件上传组件
│   ├── ControlPanel.tsx    # 控制面板
│   ├── LayerList.tsx       # 图层列表
│   ├── InfoPanel.tsx       # 信息面板
│   └── Viewer3D.tsx        # 3D 查看器
├── parser/
│   ├── GerberParser.ts     # Gerber 文件解析器
│   ├── ExcellonParser.ts   # Excellon 钻孔解析器
│   ├── types.ts            # 类型定义
│   └── utils.ts            # 解析工具函数
├── renderer/
│   ├── GeometryBuilder.ts  # 3D 几何体构建
│   ├── LayerRenderer.ts    # 分层渲染器
│   └── materials.ts        # 材质定义
├── store/
│   └── usePCBStore.ts      # 状态管理
├── types/
│   └── index.ts            # 全局类型
├── App.tsx
├── main.tsx
└── index.css
```

## 4. 核心数据类型定义

```typescript
// PCB 图层类型
type LayerType = 'copper' | 'solder_mask' | 'silkscreen' | 'drill' | 'outline';

interface Layer {
  id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  opacity: number;
  zIndex: number;
}

// Gerber 图元
interface GerberPrimitive {
  type: 'line' | 'arc' | 'circle' | 'region' | 'flash';
  coordinates: [number, number][];
  aperture?: Aperture;
  interpolation?: 'linear' | 'clockwise' | 'counterclockwise';
}

interface Aperture {
  type: 'circle' | 'rectangle' | 'obround' | 'polygon';
  size: number | [number, number];
}

// 钻孔数据
interface DrillHole {
  x: number;
  y: number;
  diameter: number;
}

// PCB 数据模型
interface PCBData {
  width: number;
  height: number;
  layers: Layer[];
  primitives: Map<string, GerberPrimitive[]>;
  holes: DrillHole[];
}
```

## 5. 解析与渲染流程

### 5.1 Gerber 解析流程
1. 读取 Gerber 文件内容
2. 解析文件头（FS, MO, %IN 等命令）
3. 定义光圈（ADD 命令）
4. 解析绘图指令（G01/G02/G03, D01/D02/D03）
5. 生成 2D 图元数据
6. 转换为 Three.js Shape 路径

### 5.2 3D 渲染流程
1. 创建电路板基板（ExtrudeGeometry）
2. 铜层渲染（ShapeGeometry + 金色金属材质）
3. 阻焊层渲染（覆盖整个板面对应区域）
4. 丝印层渲染（白色文字/图形）
5. 钻孔处理（CSG 布尔运算或透明材质模拟）

## 6. 关键技术点

### 6.1 Gerber 坐标系统
- Gerber 使用毫米或英寸单位
- 需要转换为 Three.js 坐标系
- 原点通常在左下角

### 6.2 2D 到 3D 转换
- 使用 Three.js Shape 定义 2D 轮廓
- ExtrudeGeometry 挤出为 3D 形体
- 各图层设置不同的 z-index

### 6.3 性能优化
- 合并相同材质几何体
- 使用 BufferGeometry
- 按需渲染图层
- LOD（细节层次）控制

## 7. 路由定义

| 路由 | 用途 |
|------|------|
| / | 首页 - 3D 预览器主界面 |

## 8. 示例 Gerber 测试数据

项目内置示例 PCB 数据，用于演示和测试：
- 简单矩形电路板轮廓
- 几条铜箔走线
- 几个测试焊盘
- 示例钻孔
