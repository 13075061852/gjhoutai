# gjhoutai

广俊塑料科技材料测试与分析工作台。前端使用 React 18、TypeScript 和 Vite，业务页面按需加载。

## 项目定位

工作台包含七个页面，导航会按当前账户权限显示可用功能。

| 分组 | 页面 |
| --- | --- |
| 材料检测 | 物性分析、图谱分析、检测报告、AI 分析 |
| 业务协作 | 办事记录（送样、配色、灰份） |
| 系统设置 | 配置中心（管理员）、主题设置 |

顶栏提供页面搜索、最近访问和账户菜单。按 Ctrl / ⌘ + K 可以按页面名或功能描述查找入口，方向键选择，回车打开。手机端通过左上角菜单切换页面，右上角可以管理头像和退出登录。各标签页能同时保留不同的工作页面。

详见[项目评估与界面改造记录](docs/workspace-review-2026-12-14.md)。

## 技术栈

- React 18
- TypeScript
- Vite（构建基路径为 `/gjhoutai/`）
- Node 20 自托管服务（`server/`，承载原 Cloudflare Worker 的 API 与静态资源）
- 本地 SQLite（原 D1）+ 本地文件系统对象存储（原 R2）
- 原有 CSS 样式体系迁移到 `src/styles/`
- 原有业务逻辑迁移到 `src/legacy/`，由 React 页面壳挂载运行

生产环境部署在 `https://www.kingpolymer.com/gjhoutai/`，迁移说明见
[香港服务器迁移记录](docs/deployment-hk-server.md)。

## 界面设计系统

全局视觉与动效由共享层统一约束，页面只描述自己的布局：

- `src/styles/foundation/base.css`：颜色、字号、间距、圆角、控件高度、`--elev-*` 层级阴影与暗色主题覆盖。
- `src/styles/foundation/motion.css`：动效令牌、关键帧与工具类（`.ui-stagger`、`.ui-skeleton`、`.ui-anim-*`），页面切换、对话框、卡片、进度条与交互反馈统一从这里取用。
- `src/styles/components/`：React 与旧页面共用的按钮、字段、工具栏、分页、对话框、下拉选择等基础控件。
- `src/styles/layout/`：外壳（侧边栏、顶栏、内容区）与全局断点。全局断点固定为 1200 / 980 / 720 / 480，页面可以在此基础上追加自己的断点。
- 桌面端使用可收起的侧栏。平板（721–980px）使用 72px 图标栏，手机（≤720px）使用抽屉式菜单。数据密集的宽表格在面板内单独滚动。
- 主题预设在 `src/utils/themePresets.ts` 中定义，`cobalt` 为新默认值。已有主题和字体选择会保留。登录主图采用本地 WebP，表单和工作区跟随当前主题。

样式不得使用渐变函数。新增动效优先使用 `transform` 和 `opacity`，并尊重 `prefers-reduced-motion` 与 `html[data-reduced-motion="1"]`。

## 本地运行

安装依赖：

```bash
npm install
```

启动开发服务器：

```bash
npm run dev
```

也可使用等效命令 `npm run dev:web`。

默认访问地址：

```text
http://127.0.0.1:5001/gjhoutai/
```

启动本地 Node API（可选，默认前端连线上服务）：

```bash
npm run build:server
npm run start:server
```

生产构建：

```bash
npm run build
```

本地预览构建结果：

```bash
npm run preview
```

## 目录结构

```text
.
├─ index.html
├─ package.json
├─ package-lock.json
├─ vite.config.ts
├─ tsconfig.json
├─ tsconfig.app.json
├─ tsconfig.node.json
├─ server/
│  ├─ index.mjs          # Node HTTP 服务：API 转发 + 静态资源 + SPA 回退
│  ├─ worker.mjs         # esbuild 打包后的原 Worker 代码
│  └─ lib/
│     ├─ d1.mjs          # D1 -> 本地 SQLite 兼容层
│     ├─ r2.mjs          # R2 -> 本地文件系统兼容层
│     └─ static.mjs      # 静态资源服务
├─ deploy/
│  ├─ gjhoutai.service   # systemd 单元
│  ├─ nginx-gjhoutai.conf# nginx 反向代理片段
│  ├─ gjhoutai.env.example
│  └─ tools/             # D1 导入 / R2 下载等一次性迁移脚本
├─ worker/               # 原 Cloudflare Worker 源码（仍为唯一 API 实现来源）
├─ public/
│  └─ logo.webp
└─ src/
   ├─ main.tsx
   ├─ App.tsx
   ├─ pages/
   │  └─ LegacyShell.tsx
   ├─ utils/
   │  └─ themeBootstrap.ts
   ├─ types/
   │  └─ global.d.ts
   ├─ styles/
   │  ├─ styles.css
   │  ├─ pages.css
   │  ├─ foundation/
   │  ├─ components/
   │  ├─ layout/
   │  └─ pages/
   └─ legacy/
      ├─ bootstrap.ts
      ├─ legacyMarkup.ts
      ├─ bootstrap/
      ├─ core/
      ├─ components/
      ├─ shell/
      └─ features/
```

## 文件职责

- `index.html`：Vite 应用入口，只挂载 `#root` 和 `src/main.tsx`。
- `src/main.tsx`：React 入口。
- `src/App.tsx`：应用根组件，负责初始化主题状态并在 DOM 挂载后启动 legacy 功能模块。
- `src/pages/LegacyShell.tsx`：承载迁移后的页面骨架。
- `src/legacy/legacyMarkup.ts`：由原 `index.html` 页面结构迁移而来。
- `src/legacy/bootstrap.ts`：加载核心模块并安装页面权限。
- `src/legacy/core/`：应用命名空间、常量、运行态状态、DOM 引用和通用工具。
- `src/legacy/components/`：自定义下拉、搜索框、确认弹窗等共享组件。
- `src/legacy/shell/navigation.ts` 和 `quick-nav.ts` 负责切换页面、最近访问和键盘导航。
- `src/legacy/features/` 包含七个工作页面的业务逻辑。
- `src/styles/`：全局样式、布局样式、组件样式和页面样式。
- `public/logo.webp` 和 `public/images/polymer-wave.webp` 为品牌标志及登录主图。
- `src/services/ai-analysis.ts`：服务端 AI 内核的客户端（发起分析 + 订阅 SSE 事件流）。
- `server/ai/` 包含服务端模型接入、检索、业务工具和 SSE 网关，具有独立依赖锁文件。

## 数据来源

物性分析表、应用状态、用户与配置等数据保存在自托管服务器的 SQLite 中；导入
Excel 时，解析后的数据写入 SQLite，Excel 原文件备份写入 `data/objects` 目录
（原 R2 语义）。前端不再保存或使用阿里云 OSS 密钥。

- 生产接口：`https://www.kingpolymer.com/gjhoutai/api/*`
- 本地开发接口：由 `.env.development` 的 `VITE_STORAGE_API_BASE` 指定
- 构建产物基路径：`/gjhoutai/`（见 `vite.config.ts` 的 `base`）
- 旧的 Cloudflare Worker / D1 / R2 资源保留未删除，可作为回滚备份

本地开发地址为 `http://127.0.0.1:5001/gjhoutai/`。前端通过 `VITE_STORAGE_API_BASE`
访问后端 API（生产环境为同源 `/gjhoutai`），由后端负责鉴权、SQLite 和文件对象操作。

## 外部依赖和网络请求

- AI 分析请求服务端 pi 网关。配置中心还会访问余额和模型目录接口。
- 物性分析导入 Excel 时按需加载本地 `public/vendor/xlsx-0.20.3.full.min.js`。
- 图谱压缩包及物性检测范围的部分文件处理会按需从 CDN 加载 JSZip。
- 汇率估算会请求公开汇率接口。

## 本地存储

项目使用浏览器本地能力保存运行态数据：

- `localStorage` 保存外观偏好、导航、业务数据副本等。云同步键见 `src/services/local-storage-keys.ts`。
- `sessionStorage` 暂存当前标签页 AI 运行状态。
- `IndexedDB` 用于图谱图片缓存。

清理浏览器站点数据会重置这些本地状态。

## 唯一的 AI 工作区

「AI 分析」提供塑料材料技术顾问、平台查询、流式回答与会话历史。可以从物性分析、图谱分析、检测报告和办事记录带入指定资料，先预览再发送。关联对话会关闭公开搜索和业务修改工具。普通对话保留联网开关，业务变更仍需确认。

使用方法、文件读取限制和前后端更新步骤见[塑料材料技术顾问](docs/materials-ai.md)。服务架构见 [AI pi 内核](docs/ai-pi-kernel.md)，页面与权限见[当前功能范围](docs/current-project-scope.md)。

## UI 规范与质量检查

公共 UI 变量位于 `src/styles/foundation/base.css`，跨页控件规范位于 `src/styles/components/design-system.css`，React 通用组件位于 `src/components/ui/`。

```bash
npm run check       # 锁文件、UI、Worker 类型、测试、前端构建
npm audit           # 已知依赖漏洞检查
```

已修复问题、部署注意事项及尚待验收范围见 [框架与安全检查记录](docs/architecture-and-security-review.md)。

## 开发约定

- 新的 React 代码优先放入 `src/pages/`、`src/components/`、`src/utils/` 和 `src/types/`。
- 迁移兼容层仍在 `src/legacy/`，后续可逐步替换为 React state 和组件。
- 样式继续沿用当前类名体系，统一从 `src/styles/styles.css` 进入。
- 涉及密钥、Cloudflare 存储、模型调用、文件导入和导出时，需要特别检查鉴权、上传大小限制和跨域配置。

### APIMart 配置

管理员可在配置中心维护图像和视频模型参数并查询额度。当前工作台没有独立的媒体生成或任务查询页面。旧平台字段保留兼容处理。
