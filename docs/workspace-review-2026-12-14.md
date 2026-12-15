# 广俊塑料科技工作台 · 项目评估与界面改造记录

2026 年 12 月 14 日 · 本地代码审查、前端改造与验证

## 结论

此前最影响日常使用的三个问题是找不到常用操作、分不清暂无数据与加载失败、无法判断修改是否真的保存。本次改造覆盖登录、首次改密、公共导航和七个工作页，优先修复这些问题，并统一桌面和手机的操作逻辑。

仍建议优先安排两项服务端工作。多人同时修改同一份数据时，后一次写入仍可能覆盖前一次。检测报告超过 160 份时，较早的报告也可能无法通过当前页面检索。两项都可能影响业务判断，不能仅靠前端提示解决。

本次保留原有业务接口、权限体系和历史数据结构，未改动生产数据库或部署服务。审查集中在用户工作流、前端状态、相关 API 和构建流程，未做生产负载测试或独立安全审计。

## 界面与操作

默认主题采用实验室蓝，主要操作使用 `#245AE8`，深蓝色侧栏与浅色工作区区分导航和数据。保留原有 13 套主题及用户已保存的主题和字体。登录视觉使用塑料粒子，进入工作区后让表格、图谱和文件占据主要空间。

桌面侧栏展开宽度为 216px，可收起为 72px。平板使用图标栏，手机使用抽屉。顶栏提供当前页面、页面搜索、最近访问和账户菜单。按 Ctrl 或 ⌘ 加 K 后可按名称或功能描述找页面，方向键选择，回车打开。宽表格在面板内滚动，页面主体保持屏幕宽度。

| 页面 | 原有问题和影响 | 已完成的调整 |
| --- | --- | --- |
| [登录与首次改密](../src/App.tsx) | 输入状态与失败反馈不清晰，忘记密码时缺少指引 | 重新布局品牌图与表单，增加密码显隐、大小写锁定提醒、输入法处理和管理员联系指引。忘记密码仍由管理员协助处理 |
| [公共导航](../src/legacy/shell/workspace-markup.ts) | 部分尺寸隐藏了账户入口，快捷键无有效目标，标签页间可互相干扰 | 七页按材料检测、业务协作和系统设置分组。增加[快捷搜索](../src/legacy/shell/quick-nav.ts)、最近访问和可用键盘操作的账户菜单。标签页分别保留当前位置 |
| [物性分析](../src/legacy/features/property-analysis.ts) | 空库可能被当作读取失败。跨分类选择、宽表浏览不直观 | 区分空库、无匹配和请求失败，提供重试。突出分类、勾选数、清空、排序与对比，固定关键列 |
| [图谱分析](../src/legacy/features/spectrum-analysis.ts) | 有数据时手机端上传、导入、导出入口会同时消失 | 统一查询筛选、图谱卡片和选择状态，手机使用双列布局与底部操作面板。按权限展示操作，保留只读用户的导出入口 |
| [检测报告](../src/legacy/features/inspection-reports.ts) | 搜索结果与 PDF 预览的关系不清楚，用户不易发现列表上限 | 调整列表、预览和失败重试，手机选中后显示预览。达到上限时标注搜索范围，删除后重新补足列表 |
| [AI 分析](../src/legacy/features/ai-analysis.ts) | 新对话缺少具体入口，选用示例可能覆盖正在编辑的文字 | 首页提供物性、图谱、报告、灰份四类示例与报告生成指引，明确历史、新建和会话标题，保留已输入的草稿 |
| [办事记录](../src/legacy/features/office-records/index.ts) | 筛选、审批状态和明细混杂，保存失败或刷新时容易丢失上下文 | 重排卡片、紧凑列表、筛选和表单，增加键盘切换与就地错误反馈，刷新冲突时保留草稿，保存失败可重试 |
| [配置中心](../src/legacy/features/config.ts) | 密钥是否配置、请求是否成功不易区分，重复提交风险较高 | 按任务分区，区分未配置、保存中、读取或写入失败。支持重试、阻止重复提交，优化模型搜索和中文输入 |
| [主题设置](../src/legacy/features/theme-settings.ts) | 主题、字体和还原入口不便查找 | 重新设计预览卡片和明暗筛选，集中提供字体选择与恢复默认值 |

## 同时修复的可靠性问题

| 触发条件 | 潜在影响 | 本次处理与边界 |
| --- | --- | --- |
| 点击确认后校验失败，或请求仍在进行 | 原动画提前显示对勾，用户容易误以为已成功 | 移除按点击触发的成功动画。[反馈组件](../src/legacy/components/system-notify.ts)在页面或相关弹窗中展示警告和错误，减少重复信息 |
| 物性分析模块已加载，工作台重新挂载 | 旧菜单带入 6 个按钮，又收进新模板的 4 个按钮。数据写入旧表格，当前页面卡在“读取中” | [页面模板](../src/legacy/legacyMarkup.ts)只保留一套操作，[样式](../src/styles/pages/property-toolbar.css)控制排列。每次初始化重新绑定当前表格，清理上一次的监听、定时器与读取请求，忽略过期回调 |
| 启动时拉取的数据晚于本地输入返回，或连续保存、删除 | 旧值覆盖新输入，旧请求的结果被误认为最新状态 | [同步逻辑](../src/services/cloud-sync.ts)在回填前复核值和修订次数，对同一键在当前页面内排队执行写入与删除，仅报告最新操作结果 |
| 配置请求失败被误当作远端无配置 | 旧配置可能被意外写回 | [配置服务](../src/services/cloud-config.ts)仅在成功响应明确返回 `value: null` 时尝试迁移。模拟首次请求返回 500 后重试，两次读取、零次写入 |
| 办事记录删除中间编号后再新增，或清空灰份数据 | 记录条数加一可能与现有编号重复，旧计算结果可能残留 | [记录数据处理](../src/legacy/features/office-records/record-data.ts)按当天现存最大序号加一，排除只有自动行号的空明细，输入清空后重算派生值。未重写历史编号 |
| 页面初始化异常或更改头像触发重新渲染 | 页面可能停留在空白状态或丢失已挂载内容 | [页面外壳](../src/pages/LegacyShell.tsx)复用挂载内容，初始化异常可见并可重试 |

## 后续优先级和验收标准

### P1 · 防止多端保存相互覆盖

[通用状态接口](../worker/index.ts)的 `PUT /api/state/:key` 对同一键直接写入整份 JSON，未校验客户端读取时的版本。两个设备从同一旧值开始编辑，后提交的一端可能覆盖先提交的内容。页面内的写入队列不会跨设备共享，关闭页面也可能中断尚未完成的同步。当天最大序号加一同样无法保证多端并发唯一。

建议先为共享数据增加服务端版本校验，冲突时返回 409 并让用户查看差异，保留未提交的本地草稿。对记录类数据逐步改为按记录更新，由服务端分配唯一编号。先核对历史重复编号，再决定是否迁移。

验收时用两个独立会话同时打开同一记录，分别修改并提交。第二次提交应明确提示冲突，且两份内容均可恢复。断网编辑、关闭并重新打开页面后，也应能识别未同步内容。

### P1 · 补全历史检测报告检索

[报告页](../src/legacy/features/inspection-reports.ts)请求最近 160 份报告。[服务端列表](../worker/index.ts)单次上限为 200，当前按创建时间排序，缺少翻页游标。页面内搜索和依赖当前列表的重名判断无法覆盖更早的文件。找不到一份报告不能据此认定文件已被删除。

建议按创建时间和唯一 ID 实现稳定分页，检索与重名判断交给服务端。在测试库导入超过 200 份报告，包含同一时间创建和同名的样本。核对最早一份可查、翻页无遗漏、删除后列表连续，以及只读账户无法写入。

### P2 · 降低改动成本和网络依赖

- [业务页面](../src/legacy/features/)仍大量使用字符串模板和直接 DOM 事件，[React 外壳](../src/pages/LegacyShell.tsx)负责挂载。物性、图谱、配置各自包含较多渲染、状态和请求逻辑，TypeScript 也尚未全局开启严格模式。建议参照办事记录拆分数据处理与视图，逐模块收紧类型，优先覆盖导入校验、权限和保存失败。
- [全局样式入口](../src/styles/styles.css)仍提前引入部分业务样式。生产构建最大 CSS 文件为 221.55 kB，gzip 后 35.44 kB。建议先记录不同入口的首屏加载和样式使用率，再按页面切分，防止主题切换或页面切换时闪烁。
- 物性 Word 解析和图谱压缩包处理仍会从外部 CDN 加载 JSZip。建议改为本地按需加载，使用断开外部网络的环境验证导入导出。
- 开发环境配置指向线上服务，日常联调有误写真实数据的风险。建议提供独立测试库和显式模拟模式。当前部分样式测试检查源文件中的规则，无法证明操作入口可见。建议把本次浏览器验证中的角色、尺寸和失败重试用例纳入持续集成。

## 验证记录

| 范围 | 结果 |
| --- | --- |
| `npm run check` | 通过。包含项目范围、UI 一致性、类型检查、测试、生产构建及预压缩 |
| 自动化测试 | Vitest 共 103 个测试文件、563 项通过。Node 两组分别为 6 项及 29 项通过，共计 598 项 |
| `npm run check-icons` | 图标映射检查通过 |
| 本地生产构建 | 无头 Edge 在 1440 × 900 和 390 × 844 下检查登录页和七个工作页，16 个页面与尺寸组合均未发现整页横向溢出。另检查快捷导航和深色主题 |
| 交互与权限抽查 | 模拟首次改密、账户菜单、最近访问、跨标签页搜索、主题切换和重置。320px 宽度下核对图谱操作菜单，销售部只读账户可见导出，上传、导入和管理配置入口隐藏 |
| 失败路径 | 模拟配置读取失败后重试、办事记录保存失败后重试，以及空库、延迟回填与连续保存场景 |
| [物性分析加载回归](../src/legacy/features/property-lifecycle.test.ts) | 1091 × 902 下复现并修复重复工具栏。重新进入后管理员显示一排 6 个操作，销售部显示 4 个。延迟首次读取超过 9 秒仅发起一次请求，模拟 503 后可重试，320px 至 1440px 之间反复缩放未产生重复按钮 |

浏览器检查使用本地模拟接口和样例数据。截图用于对照布局与操作状态。尚未连接真实 AI 模型、生产文件存储和生产账户，未在实体手机、Safari 或真实多人并发环境中验证。本次没有上线操作。

## 登录主图来源

使用内置 imagegen 生成塑料粒子主图，转换为本地 [WebP 文件](../public/images/polymer-wave.webp)，尺寸为 1254 × 1254。原有企业标识独立保留。以下为实际生成提示词。

```text
Use case: ads-marketing. Asset: premium laboratory brand art photograph for the left panel of an enterprise polymer testing application login page. Square image, full bleed. Show a frozen midair sweeping, sculptural S-wave made entirely of many hundreds of small injection molding plastic resin pellets. They are tangible extruded short rounded cylinder granules with cut ends and subtly irregular edges. Translucent frosty white, crystal clear and vivid sapphire cobalt blue polymer in distinct intertwining streaks. One smooth diagonal flowing wave of material rising from lower left across lower middle, curling up along the right side, dynamic and dimensional with sparse individual separated, larger pellets suspended around its edges and near foreground. The wave has a clearly defined vibrant BLUE ribbon running through an icy white mass. Focus plane tack sharp, believable refraction, tiny specular highlights, a few softly out-of-focus pellets. Clean studio daylight, high-key crisp detail, soft pale ice-blue seamless background, no horizon or tabletop. Aim for striking contemporary industrial material science art direction, almost sculptural. CRITICAL composition: leave entire top left quadrant and upper 42 percent mostly EMPTY pale ice blue negative space for page title to be added by designer. Concentrate beautiful dense highly detailed hero wave at y=55-90%, off both left and right edges. No text or letters, no logo, no diagrams, no borders or overlays, no glassware, no humans, no liquid or water drops, NOT spherical beads. Only solid polymer granules.
```
