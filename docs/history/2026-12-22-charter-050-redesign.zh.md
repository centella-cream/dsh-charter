# `dsh-charter` 0.5.0 完整重构方案：双层记忆、高信号事实捕获与 GUI 全面焕新

> **Status:** `Historical` —— 0.5.0 已于 2026-12-22 发布（candidate run `51009362256` / promotion run `51012452014`，SHA-256 `6d0d974e…`）；17 版 `compat-matrix` 17/17 PASS、Desktop 人工验收通过，本文不再作为当前指南。
> **Version scope:** 0.5.0（已发布；`feat/0.5.0-redesign`，基于 `main` / `0.4.3` 重开；旧 `feat/0.5.0` 已归档至 `archive/0.5.0-v1`）
> **Baseline:** 2026-12-22
> **Authority:** [version-roadmap.zh.md](../design/version-roadmap.zh.md)
> **Supersedes / Superseded by:** 扩展并替代 [charter-memory-050.zh.md](../design/charter-memory-050.zh.md)（v1 验收未通过部分）与 [charter-memory-050-e0.zh.md](../design/charter-memory-050-e0.zh.md) 中 GUI 与跨会话范围 / 无

## 1. 为什么重做 0.5.0

在上一版 `feat/0.5.0`（已归档 `archive/0.5.0-v1`）的真实 Desktop 人工验收中，暴露出两个本质问题：

1. **产品价值不足以称为新版本**：
   - 仅从质量参差不齐的压缩摘要中提取事实，无法支撑长程任务的连贯执行；
   - 缺少**项目级跨会话共享记忆**，每开一个新会话都要重复交代架构决策、运行环境与硬约束；
   - 多 Agent 协作记录时缺少来源角色（`agentRole`）归属；
   - 消息提案把闲聊/确认句（例如 `#2291 · 又校对了一遍，看看能开始实施了吗`）直接预填为提案候选，制造噪音。
2. **GUI 仍停留在堆叠补丁状态**：
   - 宿主暖纸质（warm-parchment）主题把 `--dsw-radius-sm/md/lg` 解析为 `0px`，导致所有按钮、输入框、卡片与提示条退化为生硬直角黑框；
   - 3–4 层重边框嵌套、`0 B / 8.0 KiB` 进度条渲染为纯黑实条；
   - `.charter-empty { display: none }` 等历史覆盖规则直接吞掉了“尚无已接受的执行事实”等空态，并隐藏 `草案校准` 提示、将副标题误排成 `<h3>` 标题；
   - Workspace 堆叠 4 个重复空态，Review Center 重复展示同一条“无压缩摘要”横幅，Diagnostics 充斥 `Standing 工具 envelope`、`Cap 使用率`、`id 开销` 等内部术语；
   - 依赖关系图节点生硬、连线折硬，缺少现代曲线与子图高亮。

因此本次从 `main`（`0.4.3`）重新开出 `feat/0.5.0-redesign` 分支，复用 v1 中已验证的 Schema v4、证据反查、链式 supersede、只读探针和 `compat-matrix` 锁文件基础，一次性补齐**双层记忆 + 噪音过滤 + 多 Agent 归属 + 全量重写 GUI 与现代贝塞尔关系图**。

## 2. 产品定位与核心能力

### 2.1 双层记忆架构

| 层级 | 存储域 | 归属与隔离键 | 写入权限 | 注入方式 |
| --- | --- | --- | --- | --- |
| **项目记忆（Project Memory）** | `dsh_charter_projects_v1`（per-record，与会话域物理隔离） | 服务端从 `identityOf(session).cwd` 向上定位 `.git` 根目录（无 `.git` 则取规范化 `cwd`），经 `sha256Text` 生成 `projectKey`；客户端不可伪造 | **仅 owner** 可晋升（`projectMemoryPromote`）或移除（`projectMemoryRemove`）；模型永不直写 | 不直接注入 prompt；用户勾选导入后，通过标准原子 `edit` Change Set（`origin: 'user'`）写入当前会话 |
| **会话契约（Session Charter）** | `dsh_charter_v1`（Record Schema v4） | `sessionId` | 用户经 Change Set 审阅提交；模型仅可调用 `charter_propose` 提交 pending | 严格遵循 `selectProjectedFacts` 单一真源；仅 `decision`（`pinned > order`）与显式 `pinned environment`（≤ 6 条）进入 standing prompt |

项目记忆条目上限：每项目最多 128 条（硬约束 `invariant` / 决策 `decision` / 环境 `environment`），单条保存 `id`、`kind`、`text`、`evidence?`、`probe?`、`sourceSessionId`、`sourceAgentRole?`、`promotedAt`、`updatedAt`（会话条目导入时记录 `originProjectEntryId?` 防止重复导入）。导入行为明确为**文本与角色导入**：`probe` 须在目标会话工作区重新绑定，来源 `evidence` 保留在项目条目中供查阅（避免跨会话引文完整性误报）。

### 2.2 多源高信号事实捕获与闲聊过滤

- 新增纯函数模块 `src/core/chatter-filter.ts`：确定性识别中英文低信号寒暄、确认词与进度问句（如“好的”“收到”“继续”“又校对了一遍，看看能开始实施了吗”），输出 `{ chatter: boolean, signalHint: 'constraint' | 'decision' | 'deliverable' | 'environment' | 'chatter' }`。
- `queryMessages` 返回的每条 `messageCandidates` 附带可选 `chatter` 与 `signalHint` 标注；**Review Center 的消息提案默认不预填任何消息，更不会自动填最新闲聊**，仅当用户主动选择时填充并给出温和提示。
- `historyScan` 候选生成接入闲聊过滤，剔除纯寒暄噪音，同时完整保留包含明确约束/决策/环境/交付物信号的消息与原文引文。
- 压缩增量 `deltaCollection` 降级为兜底补充源；用户主动录入、工具反查引文提案、项目记忆导入、手动历史深扫成为主要高信号入口。

### 2.3 多 Agent 角色归属（`agentRole`）

- 在 Record Schema v4 的 `decisionItemV4Schema`、`environmentItemV4Schema`（及对应 `decisionInputSchema`/`environmentInputSchema`）新增可选字段：
  - `agentRole?: string`（1–64 字符）：记录提议来源的 Agent/子角色标签；
  - `originProjectEntryId?: string`：追溯导入自哪条项目记忆条目，避免重复导入并支持 UI 标注。
- `charterRecordV3Schema` 保持严格冻结，确保旧版 `0.4.x` 打开含新字段的 v4 记录时仍自动触发只读 `future-schema` 围栏。
- `charter_propose` 工具在不破坏既有参数的前提下支持可选 `agentRole`（仅在调用方提供时记录，Host 仍做长度与字符校验），并继续严守 pending-only 与 `sourceQuote` 反查约束。

### 2.4 新增 Remote 接口（Additive，全部带 `resources.session`）

在 `CharterRemoteService` 尾部追加 3 个方法（同步更新 `scripts/verify/remote-smoke.mjs` 精确顺序）：

1. `projectMemoryList({ sessionId })` — 返回服务端推导的当前项目记忆列表、条目数与可用状态（存储域不可用时优雅降级返回 `available: false`）。
2. `projectMemoryPromote({ sessionId, itemId })` — owner-only；将当前会话中已接受的 `invariant` / `decision` / `environment` 晋升至项目记忆（按规范化 `kind + text` 去重更新）。
3. `projectMemoryRemove({ sessionId, entryId })` — owner-only；从项目记忆中移除指定条目。

## 3. GUI 全面重写设计

### 3.1 `src/client/charter.css` 从零重写

删除 4,617 行历史叠加覆盖表，重写为单一真源、无 `!important`、无颜色字面量的精简样式表：

- **自防护圆角令牌**：
  `--ch-r-sm: max(var(--dsw-radius-sm), 8px)`
  `--ch-r-md: max(var(--dsw-radius-md), 12px)`
  `--ch-r-lg: max(var(--dsw-radius-lg), 16px)`
  即使宿主暖纸质主题将 `--dsw-radius-*` 置为 `0px`，卡片、按钮、输入框与提示条依然保持温润圆角。
- **层级底色取代重框嵌套**：`bg-base` → `bg-layer-1` → `bg-layer-2` 配合极柔 `color-mix` 细线（杜绝 3–4 层黑框套娃）。
- **彻底修复历史缺陷**：
  - 预算条轨道改为柔和半透明轨道，填充按比例渲染，`0 B / 8.0 KiB` 不再表现为纯黑实条；
  - 移除 `.charter-empty { display: none }` 与隐藏 `.charter-hint` / `.charter-kicker` 的覆盖规则；
  - 全量兼容宿主 audited 的 33 个静态令牌 + 1 个动态变量（零新增未审计宿主变量，零颜色字面量，完整支持 warm-paper / light / dark / `forced-colors` / `prefers-reduced-motion` / 320px 窄屏）。

### 3.2 三大页面信息架构与人话文案

- **Workspace（工作区）**：
  - 空会话仅呈现**一张**宁静引导卡（3 个清晰动作：写下目标 / 从项目记忆导入(N) / 扫描历史提取），不再堆叠 4 个重复空框与不透明“打开”按钮；
  - 有内容后按「目标 → 交付物与下一步（含现代关系图折叠）→ 硬约束 → 执行与项目记忆」顺序呈现；
  - 添加表单默认收起为 `+ 添加` 按钮；执行记忆行展示置顶、探针状态、`agentRole` 标签、可折叠原文引文及一键“保存到项目记忆”。
- **Review Center（审阅中心）**：
  - 顶部不再重复“无压缩摘要”横幅；
  - 待审提案统一卡片展示（含 `proposedSupersedes` 前后对比、来源与 `agentRole` 胶囊、可折叠原文引文）；
  - 新增**项目记忆导入**面板（勾选后以唯一稳定 `pm-import-${entry.id}` ref 生成标准原子 Change Set `item.add`；显示源 `probe`/`evidence` 提示并说明探针需在目标会话重绑）；
  - 历史扫描明确披露覆盖率/降级与闲聊过滤数，展示原文引文预览；
  - **消息提案**收起至 `<details>`，绝不默认预填最新闲聊，选中低信号消息时给出温和提示；
  - 归档/历史时间线安静折叠在底部。
- **Diagnostics & Maintenance（诊断与维护）**：
  - 全量人话文案：彻底移除 `Standing 工具 envelope`、`Cap 使用率`、`id 开销`、`readiness 投影未开启` 等内部术语；
  - 顶部 3 格健康概览（实际注入内容 / 记忆与探针 / 就绪状态）；
  - 清晰的 `<h3>模型上下文预览</h3>` 卡片；
  - **执行记忆清单**真实空态可见，非空时按类型/证据/探针展示并支持一键运行探针；
  - 低频维护工具（验证器、证据完整性、校准状态、导出与恢复归档）扁平收起，零 4 层嵌套框。

### 3.3 现代贝塞尔依赖关系图（`DependencyGraph.tsx`）

- 圆角柔和节点卡片（`var(--ch-r-md)`）、状态圆点、底部微进度条与标识；
- 三次贝塞尔曲线（`M … C …`）+ 清晰箭头区分 `requires`、`staged`、`proposed`、`supersedes`；
- 悬停/聚焦节点时高亮上下游子图并淡化无关节点与连线；
- 悬浮胶囊工具栏（缩放、历史切换、图例）；保留 `44px` + `non-scaling-stroke` 连线命中区与根字号缩放。

## 4. 边界与后续版本分工

- **`0.5.0` 不包含**：`0.5.1` 的静态执行协议/尾锚重注/软性收工复核护栏、`0.5.2` 的自适应提前压缩、跨会话自动同步、模型直写项目记忆或后台探针轮询。
- **`0.3.4` 校准冻结面保持不变**：`CALIBRATION_PROMPT_VERSION = 2`、拆批重试走共享批执行底座、`0.3.4` fixture 零改动。
- **版本发布节奏**：在 `feat/0.5.0-redesign` 验收通过前 `package.json` 保持 `0.4.3`，不合并 `main`、不打 tag、不发布；`engines.dsh` 有界范围与 17 版本矩阵保持完整。

## 5. 验证策略

1. 单元测试：`tests/core/chatter-filter.spec.ts`、`tests/core/project-memory.spec.ts`、`tests/host/project-memory-service.spec.ts` 及更新后的 `tests/client/m0-render.spec.tsx`。
2. 静态与契约门禁：`npm run check`、`verify:tokens`（17 版）、`verify:ui-metrics -- --gate=final`、`compat-matrix`（17 版）、`recovery-smoke`、`package-smoke`。
3. 真实无头 Chrome 视觉验收：覆盖 **warm-paper（强制 `--dsw-radius-*: 0px` 还原用户截图条件）**、**light**、**dark** 三套主题下的 Workspace（空/有内容）、Review Center、Diagnostics（空/有内容）与现代贝塞尔关系图截图并逐张人工复核。
