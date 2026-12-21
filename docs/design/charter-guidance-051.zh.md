# `dsh-charter` 0.5.1 方案（目标引导强化 · 长程尾锚重注 · 有界防提前终止）

> **状态：** `Proposed` —— `0.5.1` 功能线方案（v1，2026-12-20 拟定；须在 `0.5.0` 发布并完成本版 E0 详细设计评审与 A/B 预注册后方可开工）。
> **版本范围：** `0.5.1`（`0.5.x` 系列第二步：**零 Record Schema 变更**，基于 `0.5.0` 的 Schema v4 与事实引导底座，专注强化 DS 模型的目标引导、长对话注意力保持与防提前终止）。
> **基准：** 2026-12-20，前序基线为 `0.5.0`（Record Schema v4 + M0 组件测试基建 + `decision`/`environment` 置顶事实投影）；DSH 运行时能力基线为 `0.3.0-rc.4`（同时保持对全部 17 个声明 DSH 版本的优雅降级）。
> **权威边界：** 系列统筹目标见 [charter-05x-series.zh.md](charter-05x-series.zh.md)；版本与范围权威为 [version-roadmap.zh.md](version-roadmap.zh.md)；核心不变量由 [charter-design-v1.md](charter-design-v1.md) 持有；readiness/ready queue 语义由 [charter-execution-v1.zh.md](charter-execution-v1.zh.md) 与 [charter-execution-e0-v1.zh.md](charter-execution-e0-v1.zh.md) 持有。本方案的 G4（有界软性收工复核护栏）属于经路线图正式记录的有界边界演进；不改变用户唯一写入权、不向 `system`-role 注入任何用户字节、不引入安全/工具权限硬拦截。
> **替代/被替代：** 无 / 无。
> **专题范围：** G1 静态插件执行协议（`ctx.systemPrompt.section`）、G2 `readiness`/`readyQueue` 转正默认开启与提示引导头优化、G3 长对话尾锚重注（`agent/pre-step`）、G4 有界防提前终止护栏（`agent/turn-stopping` + `agent.steer`）、G5 执行类 A/B 门禁与 DSH 0.1/0.2 优雅降级。

---

## 0. 定位与目标

`0.5.0` 解决了“把正确、可信、置顶的决策与环境事实送进 prompt”，但实测 DSH 调用 DeepSeek 模型执行长程任务时仍存在三处行为断层：

1. **只给数据不给用法**：当前 `charter:standing` 是被动 JSON，缺乏明确的执行协议说明；且 `readiness.enabled` 默认关闭，模型需要自己从依赖与进度里猜“下一步该做哪几项”。
2. **长步工具链“中间遗忘”**：DSH `RuntimeContextProjection` 仅在快照内容变更或被压缩替换时重发。模型连续跑 20–40 步读文件、改代码、跑测试时，契约快照沉在最顶部，目标感随上下文拉长迅速衰减。
3. **过早结束回合**：DS 模型常在完成一个子步骤或局部验证后直接收尾，忽略 `readyQueue` 中其余未完成且无阻塞的交付物，迫使人类反复发“继续”。

`0.5.1` 在**零 Record Schema 变更、零前缀缓存击穿**的前提下，通过四层协同机制补齐目标引导闭环，并用预注册 DS 长程 A/B 严格验证实际收益。

---

## 1. 能力域（0.5.1 范围）

### G1 静态插件执行协议（`ctx.systemPrompt.section`）

- **机制**：通过 `ctx.systemPrompt.section(...)` 注册一条极简、100% 静态的插件系统段 `charter:protocol`（`interpolate: false`，顺序定位在 `SECTION_ORDERS.PLAN_POLICY` 之后、具体工具段之前，精确 `order` 在 E0 冻结）。
- **红线与缓存保障**：
  - 文本完全由插件源码静态编写，**绝对不包含任何用户可编辑的契约字符**，100% 遵守 [charter-design-v1.md](charter-design-v1.md) §3.1.1（用户字节永不进 `system`-role）；
  - 文本在整个会话生命周期内保持常量不变（即使会话尚无契约也不动态插拔，或仅当配置开关切换时变动），**不破坏 DeepSeek KV 前缀缓存**。
- **协议内容要点（精炼控制在 ~150–220 tokens）**：
  1. 当上下文中出现 `<system-reminder>` 携带的最新 `charter:standing` 时，以其中的 `objective`、`invariants`、`deliverables`/`readyQueue`、`decisions`、`environment` 作为本会话权威任务契约（Host 权限、安全与工具策略始终优先）；
  2. 围绕 `objective` 按 `readyQueue` 系统推进、全面探索并验证全部就绪交付物，不要在只完成局部步骤时提前结束；
  3. 严守全部 `invariants` 与已确认的 `decisions`/`environment`，避免重复踩坑或违背既定约束；
  4. 发现新的关键环境事实、架构决策、交付物进展变化或阻塞原因时，主动调用 `charter_propose` 提议（提议需用户审阅后才生效）；
  5. 若确实因缺少人类决策或外部阻塞无法继续，先清晰记录阻塞/进展提案，再明确向用户提问。
- **配置开关**：`guidance.protocolEnabled`（可配置关闭；经 G5 预注册 A/B 达标后默认开启，未达标前 opt-in）。

### G2 `readiness` / `readyQueue` 投影转正与提示结构优化

- **`readiness.enabled` 转正路径**：
  - `0.4.0` 已在 `src/host/service.ts` 与 `src/core/prompt.ts` 实现 `readyById` 与 `readyQueueKeys` 投影，但受当时 A/B 门禁约束默认 `false`；
  - `0.5.1` 完成面向 DS 模型的预注册执行类 A/B（对照组：当前被动 JSON；实验组：`readiness` + G1 静态协议），达标后将 `readiness.enabled` 默认切换为 `true`（保留配置开关可关）。
- **提示引导头审视（兼容纪律）**：
  - 评估将 `CHARTER_PROMPT_PREFIX` 从纯免责声明升级为“任务契约权威定位 + 非越权声明”的清晰双句引导头；
  - **严格兼容要求（E0 Q1）**：任何前缀改动均会影响 `promptText` / `promptDigest` 计算；若修改前缀，须评估是否放在投影装饰层（如 `promptText(session)` 与 `readiness` 同层，保持落盘 canonical `snapshot.promptText` 与 `forkRecord` 兼容），或明确版本化渲染器与测试 fixture 迁移口径。

### G3 长对话防“中间遗忘”尾锚重注（Recency Re-Anchor，基于 `agent/pre-step`）

- **问题**：同一会话在未修改契约且未触发压缩的情况下连续执行数十步，`charter:standing` 会远离当前生成窗口。
- **机制（DSH 0.3 `agent/pre-step` waterfall）**：
  - 按 Session 维护纯运行态计数器（零存储写入、重启按当前 surface 重算）：
    - `stepsSinceAnchor`：自表面最近一次出现 `charter:standing` 或尾锚消息以来经历的 step 数；
    - `tokensSinceAnchor`：该区间内累计新增的输入/输出估算或 `assistant/message.usage` 增量；
  - 在 `agent/pre-step` 中先 `await next()` 获取即将进入本步的 `messages`：
    1. 若 `next()` 本身刚由 `RuntimeContextProjection` 附带了新的 `runtime-context` 快照（例如契约刚更新或刚发生压缩重注），则直接清零计数、**绝不重复追加**；
    2. 否则，当契约处于 `ready` 且非空、有活跃 `objective` 或未完成 `readyQueue`，且满足 `stepsSinceAnchor >= minSteps`（如默认 `8` 步）或 `tokensSinceAnchor >= minTokens`（如默认 `16000` tokens）时，在 `messages` 末尾追加一条极紧凑的 **`user`-role 尾锚提醒**。
- **尾锚载荷规格**：
  - 严格有界（硬上限如 ≤ 1024 UTF-8 bytes），只包含：当前 `objective`、当前 `readyQueue` 简表（最多前 6 项 `D<n>` + 截断正文）、当前生效约束与置顶事实计数提醒（提示模型以最新 `charter:standing` 为准）；
  - 携带专属可识别元数据/标记（E0 Q2 冻结），确保**永不被 `messageCandidates` 或历史扫描误采集为用户新约束**；
  - 不改写任何历史前缀（**零 KV 缓存击穿**），不改写存储层 canonical `promptText` / `promptDigest`（**零 `forkRecord` 影响**）。
- **降级**：DSH `0.1.7–0.2.x` 若无 `agent/pre-step` hook，自动静默禁用并在 Diagnostics 标明“需 DSH 0.3+”。

### G4 有界防提前终止护栏（Completion Guard，基于 `agent/turn-stopping` + `agent.steer`）

- **边界定位**：这是一个**有界、可中断、可一键关闭的软性收工复核护栏**，用于拦截 DS 模型“做到一半就停手”的惯性，绝不构成无限循环或安全硬拦截。
- **确定性触发门禁（以下 6 条全部满足才调用 `agent.steer(...)`）**：
  1. `completionGuard.enabled === true` 且本会话未被用户手动暂停；
  2. `!signal.aborted`（用户取消/打断绝对优先，零延迟放行）；
  3. 契约状态健康（`status === 'ready' && !overBudget && !writeUncertain`），存在活跃 `objective` 且确定性 `readyQueue(items)` 非空（仍有 `open` / `in_progress` 且前置已满足的交付物）；
  4. 本回合续跑次数 `turnNudges < completionGuard.maxNudgesPerTurn`（默认 `2`，配置硬上限 `5`）；
  5. **未命中合法停手逃生阀（Escape Hatches）**：
     - **提案逃生阀**：本回合最后一步内模型已调用 `charter_propose` 对当前剩余 `readyQueue` 项提交了 `done` 或 `blocked` 进度提案（因模型无权自接受，用户审阅前不应反复催促同一项）；
     - **无进展熔断阀**：若上一次续跑触发后，模型在紧接着的下一步里**零工具调用且零新的 `charter_propose`**（说明模型在向用户提问澄清、缺少关键输入或已触达能力边界），立刻熔断停止续跑并把控制权交还用户；
     - **外部协同阀（E0 Q4）**：若本次 `agent/turn-stopping` 已有其他宿主/插件机制（如 DSH 原生 `TOOL_GOAL`/`TOOL_RALPH`）向 `agent` 注入了下一轮 steering，本护栏检测后主动退让，避免双重注入冲突提示。
  6. 距上次续跑状态一致且未发生异常。
- **续跑提示规格（通过 `agent.steer(...)` 发送）**：
  - 明确列举当前 `objective` 与尚未完成且就绪的 `readyQueue` 项（含 `D<n>` 键与简短描述，有界截断），并给出清晰二选一动作指引：
    - ① 若剩余项仍可自主推进，请继续全面探索、实现并运行必要验证；
    - ② 若已完成、受阻或需要用户决策，请调用 `charter_propose` 报告 `done`/`blocked` 状态并向用户明确说明阻塞点或问题；
  - 与 G3 一致携带插件自生成标记，**严禁被历史扫描/消息提案通道误当作用户输入约束反灌进契约**。
- **UI 可见性与用户控制**：
  - Workspace 状态条与 Diagnostics 面板展示：护栏当前状态（`active` / `paused` / `off` / `unsupported-dsh`）、本回合续跑次数（如 `1/2`）与熔断原因（如有）；
  - 提供轻量会话级一键控制：「暂停本会话护栏 / 恢复护栏」（通过 additive Session-scoped Remote 操作会话运行态，仅 `owner`/`user` 可调用，零持久 schema 写入）；
  - 当连续熔断或模型提前停手时，在 Diagnostics 呈现清晰可操作提示（引导用户审阅待审进度提案、调整交付物或给出下一步指令）。

---

## 2. 配置、Remote 与兼容契约（零 Schema 变更）

### 2.1 新增插件配置（全部具备保守安全默认值与硬边界）

| 配置键 | 类型与初始默认值 | 说明 |
| --- | --- | --- |
| `guidance.protocolEnabled` | `boolean`（A/B 达标前 `false`，达标后评估转 `true`） | 启用静态系统协议段 `charter:protocol` |
| `readiness.enabled` | `boolean`（沿用 0.4.0 字段，经 G5 A/B 达标后升为默认 `true`） | 投影 `ready` 与 `readyQueue` |
| `guidance.reanchor.enabled` | `boolean`（默认 `false`，A/B 达标后评估转 `true`） | 启用长对话尾锚重注 |
| `guidance.reanchor.minSteps` | `number`（默认 `8`，下限 `3`） | 触发尾锚重注的最小步数间隔 |
| `guidance.reanchor.minTokens` | `number`（默认 `16000`，下限 `4000`） | 触发尾锚重注的最小增量 token 间隔 |
| `completionGuard.enabled` | `boolean`（首版默认 `false` opt-in，经 G5 A/B 达标后再评审默认态） | 启用基于 `agent/turn-stopping` 的软性收工复核护栏 |
| `completionGuard.maxNudgesPerTurn` | `number`（默认 `2`，范围 `1..5`） | 单回合最大续跑次数硬上限 |
| `completionGuard.maxNoProgressNudges` | `number`（默认 `1`，范围 `1..2`） | 连续无工具调用且无提案时的自动熔断阈值 |

### 2.2 Additive Remote 扩展（零破坏）
- 新增 Session-scoped 方法 `charter.setRuntimeControl`（或按 E0 命名，绑定 Session 资源，先鉴权后操作），用于切换当前会话运行态的护栏暂停/恢复；`charter.executionDiagnostics`（additive 可选字段）返回 `guidance` / `completionGuard` 运行态与能力可用性（`hookSupported: boolean`、`paused: boolean`、`lastTurnNudges: number`、`lastHaltReason`）。
- 旧客户端/旧 DSH 忽略新增可选字段，零破坏。

---

## 3. 明确不做（0.5.1 边界）

- 不修改 `recordSchemaVersion`（维持 `0.5.0` 的 Schema v4，零持久化迁移）；
- 不触发自动或提前上下文压缩（归 `0.5.2`）；
- 不把任何用户可编辑正文放入 `system`-role；
- 不通过规则或 LLM 自动修改契约进度（`done`/`blocked` 仍由用户审阅提案生效）；
- 不做无上限循环续跑，不拦截用户取消信号，不替代宿主工具/沙箱权限策略；
- 不混入跨会话导入或草案期候选边（归 `0.6.0`）。

---

## 4. E0 详细设计待冻结问题清单（开工前置）

| # | 问题 | 约束与当前倾向 |
| --- | --- | --- |
| Q1 | `CHARTER_PROMPT_PREFIX` 升级放投影装饰层还是改 canonical 渲染器 | 强烈倾向放投影装饰层（与 `readiness` 同层，仅投影时装饰），确保已落盘 v4 `promptDigest` 与 `forkRecord` 零破坏 |
| Q2 | G3 尾锚与 G4 steering 消息的自识别标记，防止污染历史扫描/消息候选 | 优先利用 DSH `UserMessage.source` 结构化标识（若协议允许插件自定义或通用元标记），辅以固定结构化前缀做双重过滤，保证扫描器 100% 跳过插件自注入提醒 |
| Q3 | 合法停手“模型正在向用户提问”的判定策略 | 不引入脆弱的正则语言猜谜作为唯一依据；以确定性的“提案逃生阀 + 无工具调用/无提案自动熔断（`maxNoProgressNudges = 1`）”为主，保证最多多试探一次即优雅交还用户 |
| Q4 | 与 DSH 原生 `TOOL_GOAL` / `TOOL_RALPH` 的 `agent/turn-stopping` 协同 | 在 E0 实测多个 `agent/turn-stopping` 监听器共存顺序与 `agent.inbox` 可观测性，避免与宿主目标循环插件同时注入重复 steering |
| Q5 | `guidance.protocolEnabled` 文本中英文策略 | 系统协议保持简洁英文（DS 模型对简洁英文指令遵循与 token 效率更优，与 `CHARTER_PROMPT_PREFIX` 语言一致），UI 说明走完整中英 i18n |
| Q6 | 会话暂停护栏状态在页面刷新/Host 重启后的行为 | 运行态内存保存，页面刷新保持（由 Host 持有），Host 重启复位为插件配置默认值；不写入契约 record 以免污染 revision |
| Q7 | G5 预注册 DS 长程 A/B 语料与默认开启门槛 | 须覆盖至少 3 类真实长程编码/调研任务（含多交付物依赖、易中途停手、长工具链场景），明确完成率、提前终止率、误催促率与成本门槛 |

---

## 5. 验收与门禁

- **协议与缓存测试**：验证 `charter:protocol` 零用户字节、零变量插值、契约增删改时 `system/message` 零变更（前缀缓存友好）。
- **尾锚重注测试**：验证步数/token 达标触发尾锚、`RuntimeContextProjection` 刚重发快照时绝不重复注入、尾锚字节上限、被历史扫描/消息候选 100% 过滤、`forkRecord` 逐字节不变。
- **防提前终止护栏状态机测试**：覆盖正常续跑、达到 `maxNudgesPerTurn` 停止、用户 `signal.aborted` 立即放行、`charter_propose` `done`/`blocked` 逃生阀、无工具调用自动熔断、一键暂停/恢复、`overBudget`/`writeUncertain` 放行、以及在 DSH 0.1/0.2 缺失 hook 时的优雅降级。
- **M0 组件测试**：补齐 Workspace 状态条与 Diagnostics 护栏/重锚状态卡片及一键暂停交互的渲染测试。
- **G5 执行类 A/B 报告**：归档至 `docs/research/`，作为决定 `readiness.enabled`、`guidance.protocolEnabled`、`guidance.reanchor.enabled` 与 `completionGuard.enabled` 默认值的唯一证据。
- **全发布门禁**：`npm run check`、`verify:ui-metrics --gate=final`、全 17 版 DSH `compat-matrix --versions all`、`smoke:package`（exact-artifact）、`recovery-smoke`、本地 Web/Desktop 人工验收。

---

## 6. 实施阶段（提案，E0 冻结后执行）

| 阶段 | 内容 | 退出条件 |
| --- | --- | --- |
| E0 | 详细设计冻结（Q1–Q7、DSH 0.3 hook 共存探针、G5 A/B 预注册协议） | 评审通过；A/B 预注册归档 |
| G1+G2 | 静态 `charter:protocol` 系统段 + 提示引导头装饰层 + `readiness` 联调 | 零用户字节进 system-role 与零前缀变动测试全绿 |
| G3 | `agent/pre-step` 尾锚重注 + 自生成消息防污染过滤 | 防重注、字节上限、扫描过滤与 fork 等价测试全绿 |
| G4 | `agent/turn-stopping` 有界收工复核护栏 + 会话暂停 Remote + UI/Diagnostics 呈现 | 状态机全矩阵与 0.1/0.2 降级测试全绿 |
| G5 | 真实 DS 模型长程 A/B 执行与报告归档 + 依门禁锁定默认开关 | A/B 报告归档；默认开关与文档一致 |
| 发布 | 元数据/changelog/user-guide 同步 + 全矩阵与本地 Web/Desktop 验收 | 全门禁 PASS，等待发布指令 |
