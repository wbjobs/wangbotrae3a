## 1. 架构设计

```mermaid
graph TB
    subgraph "前端层"
        "React UI" --> "参数面板"
        "React UI" --> "状态管理(Zustand)"
    end
    subgraph "WebGPU计算层"
        "SPH求解器(Compute)" --> "密度计算Pass"
        "SPH求解器(Compute)" --> "压强计算Pass"
        "SPH求解器(Compute)" --> "力计算Pass"
        "SPH求解器(Compute)" --> "积分更新Pass"
        "边界碰撞(Compute)" --> "球形碰撞"
        "边界碰撞(Compute)" --> "立方体碰撞"
        "表面重建(Compute)" --> "标量场构建"
        "表面重建(Compute)" --> "Marching Cubes"
        "表面重建(Compute)" --> "网格简化"
    end
    subgraph "WebGPU渲染层"
        "渲染管线" --> "光照计算"
        "渲染管线" --> "反射/折射"
        "渲染管线" --> "后处理(Bloom)"
    end
    "状态管理(Zustand)" --> "SPH求解器(Compute)"
    "状态管理(Zustand)" --> "渲染管线"
    "积分更新Pass" --> "边界碰撞(Compute)"
    "边界碰撞(Compute)" --> "表面重建(Compute)"
    "表面重建(Compute)" --> "渲染管线"
```

## 2. 技术说明

- 前端：React@18 + TypeScript + TailwindCSS@3 + Vite
- 初始化工具：vite-init
- 后端：无（纯前端项目）
- GPU计算：WebGPU Compute Shader（WGSL着色器语言）
- 渲染：WebGPU Render Pipeline
- 状态管理：Zustand
- 无外部3D库（原生WebGPU API实现，最大化性能控制）

## 3. 路由定义

| 路由 | 用途 |
|------|------|
| / | 主页面：3D视口 + 参数面板 |

## 4. 核心模块设计

### 4.1 WebGPU引擎模块

**GpuContext**：管理WebGPU设备、队列、上下文
- 适配器与设备初始化
- Canvas上下文配置
- 缓冲区管理工具

### 4.2 SPH求解器模块

**SphSolver**：核心物理模拟引擎
- 粒子数据缓冲区：位置(xyz)、速度(xyz)、密度、压强
- 密度计算Pass：邻居搜索 + 核函数累加
- 压强计算Pass：状态方程求解
- 力计算Pass：压强力 + 粘性力 + 表面张力
- 积分更新Pass：半隐式欧拉积分
- 支持粒子数量：50000

### 4.3 边界碰撞模块

**CollisionSystem**：静态刚体碰撞处理
- 球形碰撞：距离检测 + 法线反射
- 立方体碰撞：AABB检测 + 面法线反射
- 自定义网格碰撞：BVH加速的三角形碰撞检测

### 4.4 表面重建模块

**SurfaceReconstructor**：粒子场到三角网格
- 标量场构建：3D网格上高斯核插值
- Marching Cubes：256种三角化查表 + 自适应
- 网格简化：基于边折叠的LOD简化

### 4.5 渲染模块

**Renderer**：WebGPU渲染管线
- 表面渲染：PBR材质 + 菲涅尔效果
- 粒子渲染：点精灵/实例化球体
- 光照：主方向光 + 环境光
- 后处理：Bloom + 色调映射
- 相机：轨道控制 + 第一人称

### 4.6 UI模块

**ParamPanel**：参数控制面板
- 物理参数：粒子数量(1000-50000)、粘度(0-1)、表面张力(0-1)、重力(-20~0)
- 渲染参数：表面阈值、网格分辨率、渲染模式(粒子/表面/线框)
- 边界参数：碰撞体类型、碰撞体尺寸/位置

## 5. WGSL着色器文件规划

| 着色器文件 | 用途 |
|------------|------|
| sph_density.wgsl | SPH密度计算 |
| sph_pressure.wgsl | SPH压强计算 |
| sph_force.wgsl | SPH力计算（压强力+粘性力+表面张力） |
| sph_integrate.wgsl | 积分更新 + 边界碰撞 |
| scalar_field.wgsl | 高斯核标量场构建 |
| marching_cubes.wgsl | Marching Cubes三角化 |
| mesh_simplify.wgsl | 网格简化 |
| surface_vert.wgsl | 表面渲染顶点着色器 |
| surface_frag.wgsl | 表面渲染片段着色器 |
| particle_vert.wgsl | 粒子渲染顶点着色器 |
| particle_frag.wgsl | 粒子渲染片段着色器 |
| postprocess.wgsl | 后处理（Bloom + 色调映射） |

## 6. 数据模型

### 6.1 粒子数据结构（GPU缓冲区）

```
struct Particle {
  position: vec3<f32>     // 12 bytes
  velocity: vec3<f32>     // 12 bytes
  density: f32            // 4 bytes
  pressure: f32           // 4 bytes
  padding: vec2<f32>      // 8 bytes (对齐到32字节)
}
```

### 6.2 标量场网格

```
struct ScalarField {
  resolution: vec3<u32>   // 网格分辨率 (e.g., 64x64x64)
  values: array<f32>      // 标量值
}
```

### 6.3 模拟参数（Uniform缓冲区）

```
struct SimParams {
  particleCount: u32
  deltaTime: f32
  gravity: vec3<f32>
  smoothingRadius: f32
  restDensity: f32
  stiffness: f32
  viscosity: f32
  surfaceTension: f32
  surfaceThreshold: f32
  gridResolution: u32
  boundsMin: vec3<f32>
  boundsMax: vec3<f32>
}
```

## 7. 性能目标

- 50000粒子SPH计算：< 5ms/帧
- Marching Cubes表面重建：< 3ms/帧
- 渲染：< 5ms/帧
- 总帧时间目标：< 16ms（60fps）
