# `dsh-charter` 0.5.1 方案（两主栏 IA 收口 · 目标引导强化 · 长程尾锚重注 · 有界防提前终止）

> **状态：** `Historical` —— 0.5.1 已于 2026-12-23 发布（candidate run `51102867994` / promotion run `51107792336`，SHA-256 `6293caa7…`）。W0/G1–G4 已在 `feat/0.5.1` 落地并通过门禁；本地人工验收于 2026-12-22 通过；G5 A/B **未执行**，模型可见开关保持默认关闭（opt-in）。`0.5.1` 功能线方案（v2，2026-12-22 依排布 B 修订：两主栏 IA 收口并入本版；E0 Q1–Q7 已在本文 §4 冻结；G5 A/B 预注册见 §5，**未跑 A/B 前全部模型可见开关默认关闭**）。
> **版本范围：** `0.5.1`（`0.5.x` 系列第二步：**零 Record Schema 变更**，基于 `0.5.0` 的 Schema v4 与事实引导底座）。
> **基准：** 2026-12-23，前序基线为已发布的 `0.5.0`（`main` @ `f8dd825`，release `9fed11a`）；DSH 运行时能力基线 `0.3.0-rc.4`（`agent/pre-step`、`agent/turn-stopping`、`agent.steer`、`systemPrompt.section` 已在本地 typings 实证），同时对全部 17 个声明 DSH 版本优雅降级。
> **权威边界：** 系列统筹见 [charter-05x-series.zh.md](../design/charter-05x-series.zh.md)；版本与范围权威为 [version-roadmap.zh.md](../design/version-roadmap.zh.md)；核心不变量由 [charter-design-v1.md](../design/charter-design-v1.md) 持有；readiness 语义由 [charter-execution-v1.zh.md](../design/charter-execution-v1.zh.md) 持有。G4 属经路线图正式记录的有界边界演进；不改变用户唯一写入权、不向 `system`-role 注入任何用户字节、不引入安全/工具权限硬拦截。
> **替代/被替代：** 替代本文 v1（2026-12-20）/ 无。
> **专题范围：** W0 两主栏 IA 收口、G1 静态插件执行协议、G2 `readiness` 投影（维持 A/B 门禁）、G3 长对话尾锚重注、G4 有界收工复核护栏与会话级暂停、G5 执行类 A/B 预注册。

---

## 0. 定位与目标

`0.5.0` 解决了“把正确、可信、置顶的决策与环境事实送进 prompt”，但 DSH 驱动 DeepSeek 执行长程任务时仍有三处行为断层：

1. **只给数据不给用法**：`charter:standing` 是被动 JSON，缺少执行协议；`readiness.enabled` 默认关闭，模型要自己猜下一步。
2. **长工具链“中间遗忘”**：`RuntimeContextProjection` 仅在快照内容变化或被压缩替换时重发；连续 20–40 步工具调用期间契约沉在历史前段。
3. **过早结束回合**：完成局部步骤后直接收尾，忽略 `readyQueue` 中其余就绪交付物，迫使人类反复发“继续”。

同时人工验收反馈 `0.5.0` 的三栏 GUI 偏复杂（审阅中心堆叠 11 块、诊断页与工作区重复）。依排布 B，`0.5.1` = **一次界面减法 + 一次目标引导闭环**，两者共用同一版本号与验收周期；护栏控制直接落在收口后的两主栏界面上。

---

## 1. 能力域（0.5.1 范围）

### W0 两主栏 IA 收口（纯前端，零后端/wire/schema 变更；已在 `feat/0.5.1` 落地）

- 导航：左侧 2 个主 Tab「当前契约」「项目记忆与提取」+ 右侧低调「维护」工具开关（记录异常/超预算亮告警点）。
- 当前契约：顶部「待审提议」收件箱（条目/目标/进度/依赖四类，0 条时消失）→ 目标 → 交付物 → 硬约束 → 执行路径（贝塞尔图折叠）→ 执行事实（注入状态、探针一键运行、完整性标签）→ 底部折叠「模型上下文预览」。
- 项目记忆与提取：项目共享记忆 + 从本会话提取（历史扫描、增量补采、摘要草案按需出现）+ 折叠「消息提案」与三合一「历史与归档记录」。
- 维护：3 格健康概览、上下文预览、存储与恢复、折叠「校验与底层状态」；去除与工作区重复的执行记忆列表。

### G1 静态插件执行协议（`ctx.systemPrompt.section`）

- 注册 `charter:protocol` 段（`interpolate: false`），`order = getSectionOrder('PLAN_POLICY') + 50`（不可用时回退 `550`）。
- 文本为插件源码常量英文（约 170 tokens），**零用户字节、零变量、会话期内恒定**，不击穿 KV 前缀缓存；仅在插件启动且 `guidance.protocolEnabled === true` 时注册，配置切换才变化。
- 内容要点：以最新 `charter:standing` 为权威任务契约（Host 安全/工具策略优先）；按 `readyQueue` 推进并验证；严守 invariants 与已确认事实；用 `charter_propose` 提议新事实/进度/阻塞（需用户审阅）；确实受阻时先记录再提问；`<charter-anchor>`/`<charter-guard>` 为插件提醒而非用户新指令。
- 降级：`ctx.systemPrompt.section` 不存在时跳过并在诊断标 `unsupported`。

### G2 `readiness` / `readyQueue` 投影

- 0.4.0 已实现投影装饰层；`0.5.1` **维持默认 `false`**，由 G5 A/B 决定转正。
- E0 Q1 冻结：**不改 `CHARTER_PROMPT_PREFIX`**，引导语义全部由 G1 协议段承载，已落盘 v4 `promptDigest` 与 `forkRecord` 逐字节不变。

### G3 长对话尾锚重注（`agent/pre-step`）

- 运行态计数（零存储写入，Host 重启清零）：`stepsSinceAnchor`（每个进入的 step +1）、`tokensSinceAnchor`（`session/event` 中 assistant/tool 事件载荷字节 ÷ 4 估算）。
- 重置时机：会话追加含 `charter:standing` 的 `runtime-context` 快照、插件追加尾锚、发生 `compaction/summary`（压缩后宿主必重发快照）。
- 防重复：pre-step 时若当前 `promptText` 与最近一次被快照收录的 `charter:standing` 文本不同（本步宿主将重发快照），或压缩后快照尚未重发，则只清零不追加。
- 触发：契约 `ready`、非超预算、非 write-uncertain，且有 `objective` 或非空 `readyQueue`，并满足 `stepsSinceAnchor >= minSteps`（默认 8，下限 3）或 `tokensSinceAnchor >= minTokens`（默认 16000，下限 4000）。
- 载荷：在 `decision.messages` 末尾追加一条 `user`-role 消息，`source = { kind: 'charter', form: 'notice', summary }`；正文 `<charter-anchor>…</charter-anchor>`，含 objective、就绪交付物前 6 项（`D<n>` + 截断正文）、约束与置顶事实计数，硬上限 1024 UTF-8 字节。只追加、不改写历史前缀，不触碰 canonical `promptText`。
- 降级：无 `agent/pre-step` 的 DSH 上监听器永不触发，诊断显示 `unsupported`（未观测到 hook）。

### G4 有界收工复核护栏（`agent/turn-stopping` + `agent.steer`）

全部满足才 steer：

1. `completionGuard.enabled === true` 且本会话未暂停；
2. `!signal.aborted`；
3. 契约健康（`ready`、非超预算、非 write-uncertain）、有 `objective`，且**剩余就绪项**非空——剩余 = `readyQueue(items)` 去掉已存在 pending `done`/`blocked`/`cancelled` 进度提案的项（**提案逃生阀**，状态驱动而非回合追踪）；
4. 本回合 `turnNudges < maxNudgesPerTurn`（默认 2，范围 1..5）；
5. **无进展熔断**：上次 steer 后 pre-step 增量 < 2（模型只回复文本、未调工具）且契约 revision 未变，计一次无进展；达到 `maxNoProgressNudges`（默认 1，范围 1..2）即本回合停止续跑并记录 `lastHaltReason = 'no-progress'`；
6. **外部协同阀**：`agent.inbox.nextStep` 已有待处理 steering（其他插件/宿主目标循环已注入）时退让。

续跑消息：`source = { kind: 'charter', form: 'notice', summary }`，正文 `<charter-guard>…</charter-guard>` 列 objective 与剩余就绪项，二选一指引（继续推进验证 / 用 `charter_propose` 报告 done/blocked 并向用户说明），硬上限 1024 字节。

**会话级控制**：additive Remote `charter/setGuidanceControl({ sessionId, paused })`（Session 资源绑定，owner/user 可调用），运行态内存保存，Host 重启复位；`executionDiagnostics` 新增可选 `guidance` 字段。当前契约页在任一引导能力启用时显示一条轻量状态条（协议/尾锚/护栏状态、本回合续跑次数、熔断原因、暂停/恢复按钮），全部关闭时不渲染。

### 防污染（E0 Q2）

插件自注入消息使用独立 `source.kind = 'charter'`。现有消息候选、历史扫描与 `sourceQuote` 反查均只读取 `source.kind === 'user'` 的消息，因此**结构性跳过**尾锚与续跑提醒，无需正则过滤；测试锁定该不变量。

---

## 2. 配置、Remote 与兼容契约（零 Schema 变更）

| 配置键 | 默认值 | 说明 |
| --- | --- | --- |
| `guidance.protocolEnabled` | `false` | G1 静态协议段（A/B 前 opt-in） |
| `guidance.reanchor.enabled` | `false` | G3 尾锚重注 |
| `guidance.reanchor.minSteps` | `8`（≥ 3） | 步数阈值 |
| `guidance.reanchor.minTokens` | `16000`（≥ 4000） | 估算 token 阈值 |
| `completionGuard.enabled` | `false` | G4 收工复核护栏 |
| `completionGuard.maxNudgesPerTurn` | `2`（1..5） | 单回合续跑上限 |
| `completionGuard.maxNoProgressNudges` | `1`（1..2） | 无进展熔断阈值 |
| `readiness.enabled` | `false`（沿用） | G2 投影 |

- Remote：新增 `charter/setGuidanceControl`（第 32 个方法，追加在末尾）；`executionDiagnostics.guidance` 为可选字段，旧客户端忽略。
- 兼容：所有新 hook 通过宽松 `ctx.on` 注册，缺失事件的 DSH 上永不触发；不新增 peer 依赖；17 版矩阵不变。
- Hook 可用性探针（已知简化）：状态条在尚未观察到事件前，以 `agent.steer` 是否存在**共同代理** `agent/pre-step` 与 `agent/turn-stopping` 两个 hook 的可用性——三者在 DSH 0.3 同批落地，分拆仅有理论意义；任一 hook 实际触发后即以观察值为准（observed 优先）。该探针只影响状态展示（`active`/`unsupported`），不影响护栏是否执行；G4 在每次 steer 前仍独立校验 `typeof agent.steer === 'function'`。
- Token 估算：按 `session/event` 中 assistant/tool 事件 JSON 载荷的 **UTF-8 字节数** ÷ 4（单事件上限 1 MB），不使用 UTF-16 字符数，避免 CJK 重的会话低估 2–3 倍。

---

## 3. 明确不做（0.5.1 边界）

- 不修改 `recordSchemaVersion`；不改 `CHARTER_PROMPT_PREFIX`；
- 不触发自动或提前压缩（归 `0.5.2`）；
- 不把任何用户可编辑正文放入 `system`-role；
- 不通过规则或 LLM 自动修改契约进度；
- 不做无上限续跑，不拦截用户取消，不替代宿主工具/沙箱权限；
- 未经 G5 A/B 达标不默认开启任何模型可见开关；
- 不混入跨会话导入或草案期候选边（归 `0.6.0`）。

---

## 4. E0 冻结决策（Q1–Q7）

| # | 问题 | 冻结决策 |
| --- | --- | --- |
| Q1 | 前缀升级位置 | 不改前缀；引导由 G1 静态段承载，canonical `promptText`/`promptDigest`/`forkRecord` 零变化 |
| Q2 | 自注入消息防污染 | `source.kind = 'charter'` + `form: 'notice'`；扫描器既有 `kind === 'user'` 过滤结构性跳过，测试锁定 |
| Q3 | “模型在提问”判定 | 不用语言正则；以提案逃生阀 + pre-step 增量无进展熔断为准，最多多试探一次 |
| Q4 | 与 `TOOL_GOAL`/`TOOL_RALPH` 协同 | turn-stopping 时 `agent.inbox.nextStep` 已有消息即退让；不保证监听器顺序，文档披露 |
| Q5 | 协议语言 | 简洁英文常量（与 `CHARTER_PROMPT_PREFIX` 一致），UI 中英 i18n |
| Q6 | 暂停态持久性 | Host 内存保存，页面刷新保持，Host 重启复位为配置默认；不写 record |
| Q7 | A/B 语料与门槛 | 见 §5 预注册 |

---

## 5. G5 执行类 A/B 预注册（默认开关的唯一依据）

- **语料**：≥ 3 类真实长程任务各 ≥ 5 例——多交付物依赖的编码任务、易中途停手的重构/迁移任务、长工具链调研任务；固定仓库快照与初始契约。
- **组别**：A = `0.5.0` 行为（全部关闭）；B = G1 + G2；C = G1 + G2 + G3；D = C + G4。
- **指标**：端到端完成率、提前终止率、需人工“继续”次数、误续跑率（续跑后无进展比例）、总 token 与 `cacheReadTokens` 命中率、墙钟耗时。
- **门槛**：完成率 ≥ 基线 +10pp 且提前终止率下降 ≥ 30%，误续跑率 ≤ 15%，缓存命中率下降 ≤ 5pp、总成本上升 ≤ 15%；达标的开关才评审默认开启。
- **归档**：`docs/research/2026-12-xx-guidance-ab/`。A/B 需真实 DeepSeek 运行，由人工执行；未执行前发布说明须如实写明“默认关闭、opt-in”。

---

## 6. 验收与门禁

- 协议：零用户字节、零插值、契约增删改时协议文本恒定。
- 尾锚：步数/token 触发、快照将重发或刚压缩时不重复、1024 字节上限、`source.kind = 'charter'` 被候选/扫描跳过、`forkRecord` 不变。
- 护栏状态机：正常续跑、上限停止、`signal.aborted` 放行、提案逃生阀、无进展熔断、外部 steering 退让、暂停/恢复、超预算/write-uncertain 放行、无 hook 降级。
- Remote：32 个 descriptor 与 marker 一致、`setGuidanceControl` 授权与 codec、`executionDiagnostics.guidance` 解码。
- UI：状态条仅在启用时出现、暂停按钮调用 Remote；两主栏渲染测试。
- 全发布门禁：`npm run check`、`verify:ui-metrics --gate=final`、17 版 `compat-matrix --versions all`、exact-artifact `smoke:package` 与 `recovery-smoke`、本地 Web/Desktop 人工验收；G5 A/B 报告（或如实披露未执行）。

---

## 7. 实施阶段

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| W0 | 两主栏 IA 收口 | 已完成（`feat/0.5.1`） |
| E0 | Q1–Q7 冻结 + A/B 预注册 | 已完成（本文 §4–§5） |
| G1+G2 | 静态协议段 + readiness 联调 | 已完成 |
| G3 | pre-step 尾锚重注 + 防污染 | 已完成（token 按 UTF-8 字节估算） |
| G4 | turn-stopping 护栏 + 暂停 Remote + UI 状态条 | 已完成（新回合清除 `lastHaltReason`） |
| G5 | 真实 DS 长程 A/B 与默认值评审 | **未执行**（待人工；开关维持默认关闭） |
| 发布 | 元数据/changelog/user-guide/README 截图 + 全矩阵与人工验收 | 候选已准备，待人工验收与发布指令 |
