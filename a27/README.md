# DRM 视频加密分发及授权验证系统

一个完整的私有化视频加密分发及 DRM 授权验证系统，包含桌面播放器、授权服务器和加密工具。

## 系统架构

```
┌─────────────────────────────────────────────────────────────┐
│                     DRM 视频播放器 (Tauri)                   │
│  ┌──────────────────┐  ┌─────────────────────────────────┐  │
│  │  Vue3 前端       │  │  Rust 后端                       │  │
│  │  - 播放器 UI     │  │  - AES-256-CBC 视频解密         │  │
│  │  - FFmpeg 渲染   │  │  - Keychain 密钥存储            │  │
│  │  - 授权流程      │  │  - Windows DRM 屏幕保护         │  │
│  └────────┬─────────┘  └───────────────┬─────────────────┘  │
│           │                            │                    │
│           └──────────────┬─────────────┘                    │
│                          │                                  │
│                    HTTPS / 本地调用                         │
└──────────────────────────┼──────────────────────────────────┘
                           │ HTTPS
┌──────────────────────────▼──────────────────────────────────┐
│                   NestJS 授权服务器                          │
│  - 设备指纹绑定                                             │
│  - 密钥分发管理                                             │
│  - 离线宽限期验证                                           │
│  - SQLite 数据存储                                          │
└─────────────────────────────────────────────────────────────┘
```

## 项目结构

```
.
├── auth-server/          # NestJS 授权服务器
│   ├── src/
│   │   ├── auth/        # 认证模块
│   │   ├── device/      # 设备管理模块
│   │   ├── video/       # 视频与授权模块
│   │   ├── app.module.ts
│   │   └── main.ts
│   ├── package.json
│   └── tsconfig.json
│
├── player-app/           # Tauri 桌面播放器
│   ├── src/             # Vue3 前端
│   │   ├── services/
│   │   │   ├── authService.ts
│   │   │   ├── deviceFingerprint.ts
│   │   │   └── videoDecryptor.ts
│   │   ├── App.vue
│   │   ├── main.ts
│   │   └── style.css
│   ├── src-tauri/       # Rust 后端
│   │   ├── src/
│   │   │   ├── main.rs
│   │   │   ├── crypto.rs      # AES-256-CBC 加解密
│   │   │   ├── drm.rs         # Windows DRM 屏幕保护
│   │   │   └── keychain.rs    # Keychain 密钥存储
│   │   ├── Cargo.toml
│   │   └── tauri.conf.json
│   └── package.json
│
├── tools/               # 视频加密工具
│   └── encrypt-video.js
└── package.json         # 根工作区配置
```

## 核心功能

### 1. 授权服务器 (NestJS)
- **设备注册**: 基于设备指纹的设备注册和管理
- **密钥分发**: HTTPS 安全传输 AES-256 解密密钥
- **离线宽限期**: 默认 72 小时离线播放权限
- **授权记录**: 追踪每个设备的视频授权情况

### 2. 桌面播放器 (Tauri)
- **AES-256-CBC 解密**: Rust 实现的高性能视频解密
- **Keychain 存储**: 密钥安全存储在系统密钥链中
- **硬件级 DRM**: Windows `SetWindowDisplayAffinity` 防止录屏
- **Vue3 播放器**: 完整的视频播放控制界面

### 3. 加密工具
- **AES-256-CBC 加密**: 本地视频文件加密工具
- **密钥生成**: 自动生成随机密钥和 IV

## 快速开始

### 1. 安装依赖

```bash
# 安装所有依赖
npm run install:all
```

### 2. 启动授权服务器

```bash
cd auth-server
npm run start:dev
```

服务器将在 `http://localhost:3000` 启动。

### 3. 加密测试视频

```bash
cd tools
node encrypt-video.js path/to/your/video.mp4
```

保存输出的密钥信息，然后通过 API 添加到授权服务器：

```bash
curl -X POST http://localhost:3000/videos \
  -H "Content-Type: application/json" \
  -d '{
    "title": "测试视频",
    "videoId": "video_001",
    "encryptionKey": "your-key-hex",
    "encryptionIv": "your-iv-hex"
  }'
```

### 4. 启动桌面播放器

```bash
cd player-app
npm run tauri dev
```

## API 接口

### 设备管理

**注册设备**
```
POST /devices/register
Body: { fingerprint, deviceName, os }
```

**检查离线状态**
```
GET /devices/offline-check/:fingerprint
```

### 视频管理

**获取视频列表**
```
GET /videos
```

**创建视频**
```
POST /videos
Body: { title, videoId, encryptionKey, encryptionIv }
```

**请求解密密钥**
```
POST /videos/request-key
Body: { videoId, deviceFingerprint }
```

## 技术栈

### 授权服务器
- **框架**: NestJS 10
- **数据库**: SQLite + TypeORM
- **认证**: JWT
- **语言**: TypeScript

### 桌面播放器
- **前端**: Vue 3 + TypeScript + Vite
- **后端**: Rust + Tauri
- **加密**: AES-256-CBC (aes crate)
- **密钥存储**: keyring crate (系统 Keychain)
- **DRM**: Windows API (SetWindowDisplayAffinity)

## 安全特性

1. **传输安全**: HTTPS 加密所有 API 通信
2. **存储安全**: 密钥存储在系统 Keychain 中，不暴露给前端
3. **解密安全**: 视频解密在 Rust 层完成，明文数据不写入磁盘
4. **防录屏**: Windows 硬件级显示亲和性，屏幕截图显示为黑色
5. **设备绑定**: 密钥与设备指纹绑定，防止密钥扩散
6. **离线控制**: 可配置的离线宽限期，定期需要联网验证

## 注意事项

1. **Windows DRM**: DRM 屏幕保护功能仅在 Windows 系统上生效
2. **密钥安全**: 生产环境中请使用 HTTPS 和更强的 JWT 密钥
3. **数据库**: 生产环境建议替换 SQLite 为 PostgreSQL/MySQL
4. **证书**: 生产环境需要配置有效的 SSL 证书

## License

MIT
