# Omni - 多协议数据管理工具

基于 **Tauri 2 + Vite + React 19 + TypeScript** 的桌面端多协议数据管理工具。

## 技术栈

| 层级 | 技术 |
|---|---|
| 前端框架 | React 19 + TypeScript 5 |
| 构建工具 | Vite 6 |
| 桌面运行时 | Tauri 2 |
| 样式 | Tailwind CSS 3 |
| UI 组件 | shadcn/ui (Radix UI) |
| 数据库 | Tauri SQL 插件 |
| 包管理 | pnpm |

## 支持协议

- **Redis** — 键值对管理、数据浏览与操作
- **MQTT** — 消息队列发布/订阅
- **Kafka** — 流数据管理与消费
- **Stream Player** — 流媒体播放
- NoSQL / R2 / S3 / FTP — 计划中

## 快速开始

```bash
# 安装依赖
pnpm install

# 启动开发环境（Vite 前端 + Tauri 桌面窗口）
pnpm tauri dev

# 仅启动前端开发服务器（端口 1420）
pnpm dev

# 构建生产版本
pnpm tauri build

# TypeScript 类型检查
pnpm ts-check
```

## 项目结构

```
.
├── index.html                # Vite 入口 HTML
├── vite.config.ts            # Vite 配置（端口 1420、别名 @）
├── tsconfig.json             # TypeScript 配置
├── postcss.config.mjs        # PostCSS / Tailwind 配置
├── components.json           # shadcn/ui 组件配置
├── package.json              # 依赖与脚本
├── pnpm-lock.yaml            # pnpm 锁文件
├── public/                   # 静态资源（直接拷贝到 dist 根）
├── src/                      # 前端（React + TS）
│   ├── main.tsx              # 应用入口
│   ├── App.tsx               # 根组件
│   ├── app/
│   │   └── globals.css       # 全局样式与 Tailwind 指令
│   ├── components/           # UI 组件
│   │   ├── ui/               # shadcn/ui 基础组件 (button, dialog, input, select, alert-dialog)
│   │   ├── TitleBar.tsx          # 自定义标题栏（窗口控件）
│   │   ├── AppInitializer.tsx    # 应用初始化（连接/设置预热）
│   │   ├── ToolNav.tsx           # 工具导航
│   │   ├── Dashboard.tsx         # 仪表盘
│   │   ├── RedisTool.tsx         # Redis 工具
│   │   ├── MqttTool.tsx          # MQTT 工具
│   │   ├── KafkaTool.tsx         # Kafka 工具
│   │   ├── StreamPlayerTool.tsx  # 流媒体播放
│   │   ├── DataPanel.tsx         # 数据操作面板
│   │   ├── KeyDetailPanel.tsx    # Key 详情面板
│   │   ├── CommandPanel.tsx      # 命令终端面板
│   │   ├── ConnectionDialog.tsx  # 连接配置对话框
│   │   ├── DateTimePicker.tsx    # 日期时间选择器
│   │   ├── TtlDateTimePicker.tsx # TTL 日期时间选择器
│   │   └── SettingsPanel.tsx     # 设置面板（含检查更新）
│   ├── contexts/            # React Context 状态管理
│   │   ├── ConnectionContext.tsx
│   │   ├── SettingsContext.tsx
│   │   ├── MqttContext.tsx
│   │   └── KafkaContext.tsx
│   ├── hooks/
│   │   └── useTranslation.ts # 国际化 Hook
│   ├── lib/
│   │   ├── ipc.ts            # Tauri IPC 通信封装
│   │   ├── storage.ts        # SQLite 本地存储
│   │   ├── export.ts         # 数据导出
│   │   ├── i18n.ts           # 国际化资源（zh-CN / zh-TW / en-US / ja-JP）
│   │   └── utils.ts          # 通用工具（cn 等）
│   └── vite-env.d.ts         # Vite 环境类型
└── src-tauri/                # Tauri / Rust 后端
    ├── tauri.conf.json       # Tauri 配置（窗口、bundle、updater）
    ├── Cargo.toml            # Rust 依赖
    ├── Cargo.lock
    ├── build.rs              # Tauri 构建脚本
    ├── capabilities/
    │   └── default.json      # Tauri 权限声明（core / sql / dialog / fs / updater / process）
    ├── icons/                # 应用图标（bundle.icon 引用）
    ├── icons-source.svg      # 图标设计源
    ├── gen/schemas/          # Tauri 生成的 schema
    ├── examples/
    │   └── rtmp_probe.rs     # RTMP 探针示例
    ├── vendor/               # 本地 patch 的原生库
    │   ├── zstd-sys/         # 去掉 bindgen 依赖的 zstd-sys
    │   ├── rdkafka-sys/      # 加 snappy 支持的 rdkafka-sys
    │   └── snappy-src/       # vendored Google snappy 源码
    └── src/
        ├── main.rs           # 程序入口
        ├── lib.rs            # Tauri Builder 与插件注册
        ├── commands/         # 暴露给前端的 IPC 命令
        │   ├── redis.rs
        │   ├── mqtt.rs
        │   ├── kafka.rs
        │   └── stream.rs
        └── services/         # 业务逻辑层
            ├── connection_pool.rs  # 连接池
            ├── redis.rs
            ├── mqtt.rs
            ├── kafka.rs
            └── stream_proxy.rs    # RTMP→FLV 本地 HTTP 代理
```

## 开发端口

| 服务 | 端口 |
|---|---|
| Vite Dev Server | 1420 |
| Vite HMR | 1421 |

## 包管理规范

**仅允许使用 pnpm** 作为包管理器，**严禁使用 npm 或 yarn**。

- 安装依赖：`pnpm add <package>`
- 安装开发依赖：`pnpm add -D <package>`
- 移除依赖：`pnpm remove <package>`

