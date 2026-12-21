# `dsh-charter` 0.5.2 方案（自适应提前压缩 · 压缩前后事实保全与抗语义退化闭环）

> **状态：** `Proposed` —— `0.5.2` 功能线方案（v1，2026-12-20 拟定；须在 `0.5.1` 发布、完成 DSH `ctx.compaction` E0 运行时探针与 A/B 预注册后方可开工）。
> **版本范围：** `0.5.2`（`0.5.x` 系列第三步：**零 Record Schema 变更**，结合 `0.5.0` 的事实记忆闭环与 `0.5.1` 的目标引导机制，补齐“权威压力感知 → 缓存友好型自适应提前压缩 → 压缩前后事实保全与契约重锚”的抗语义退化闭环）。
> **基准：** 2026-12-20，前序基线为 `0.5.0`（Record Schema v4 + 事实记忆与置顶引导 + `deltaCollection` fact 抽取）与 `0.5.1`（静态执行协议 + `readiness` + 尾锚重注 + 有界防提前终止）；DSH 压缩契约基线为 `@deepseek-ai/dsh-compaction` `0.3.0-rc.4`（可选运行时探测，保持全部 17 个声明 DSH 版本兼容）。
> **权威边界：** 系列统筹目标见 [charter-05x-series.zh.md](charter-05x-series.zh.md)；版本与范围权威为 [version-roadmap.zh.md](version-roadmap.zh.md)；核心不变量由 [charter-design-v1.md](charter-design-v1.md) 持有；压缩增量采集基线由 [charter-execution-v1.zh.md](charter-execution-v1.zh.md) §1.5 持有。本方案仅在用户授权模式与强防抖约束下调用宿主 `ctx.compaction` 提前触发压缩，**绝不替换宿主压缩后端**，且压缩前后所有事实采集均保持 pending-only（永不自动生效）。
> **替代/被替代：** 无 / 无。
> **专题范围：** C1 权威上下文压力感知、C2 缓存友好型自适应提前压缩触发器（双阈值 + 里程碑窗口 + 冷却/最小收益/尾窗保护）、C3 压缩前后记忆保全与重锚闭环、C4 模式分级（`off` / `advisory` / `auto`）与长程多压缩 A/B 门禁。

---

## 0. 定位与要解决的核心矛盾

DeepSeek 模型在长上下文场景下存在一组真实的工程权衡：

- **压缩太晚**：拖到接近 128k 窗口溢出阈值（如 85%–95%）才由 DSH 被动压缩时，模型在 60k–110k 区间内早已发生注意力稀释、约束遗漏与探索退化；
- **压缩太勤**：无节制地高频提前压缩会反复击穿 DeepSeek KV 前缀缓存（`cacheReadTokens` 命中率暴跌、成本与延迟上升），并引发“摘要套摘要”的递归语义流失；
- **裸压缩丢事实**：DSH `CompactionEngine` 负责通用对话摘要，无法替用户维护权威的 `objective`/`invariants`/`decisions`/`environment` 列表；若压缩前后缺少结构化事实保全与契约重锚，提前压缩反而会加速语义退化。

`0.5.2` 的解法不是自己重写一套压缩器，而是**让 `dsh-charter` 成为宿主 `ctx.compaction` 之上的“契约感知减压编排层”**：用权威计量感知上下文压力 → 在甜点区与干净阶段边界缓存友好地提前减压 → 压缩前轻量抢救未记录事实、压缩后自动重注最新完整契约并增量回收新事实。

---

## 1. 能力域（0.5.2 范围）

### C1 权威上下文压力感知（零猜测优先）

- **三级计量源（按权威性依次回退）**：
  1. **一级权威源（DSH 0.3 会话日志）**：直接读取当前 Session 最近一次有效 `assistant/message.usage` 与 `request/context.contextWindow`：
     - 实际请求上下文占用：`promptTokens = inputTokens + (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0)`（严格遵守 `@deepseek-ai/dsh-llm` `TokenUsage` 互斥计数契约）；
     - 窗口占用率：`pressureRatio = contextWindow ? promptTokens / contextWindow : undefined`；
  2. **二级精确预估源（可选服务）**：运行时特性探测 `ctx.get('tokenMeter')`，用于压缩刚完成或本回合追加大块工具输出后的实时增量补充；
  3. **三级启发式兜底（DSH 0.1/0.2 或缺失 usage/window）**：基于当前 surface 文本长度做保守估算——**严格仅用于 Diagnostics 信息展示，绝不作为 `auto` 提前压缩的触发依据**。
- **可观测性（UI / Diagnostics）**：
  - 在 Diagnostics 面板（以及 Workspace 轻量状态指示，不增加视觉噪音）展示：当前上下文占用 token、模型窗口上限、压力百分比、距建议提前压缩阈值距离、距上次压缩已过轮次与新增 token、以及本会话累计压缩次数。

### C2 缓存友好型自适应提前压缩触发器

- **运行时特性探测（零兼容回归）**：
  - Host 通过 `ctx.get('compaction')` 可选探测 `compactNow` 与 `compactRegion`，**不将 `@deepseek-ai/dsh-compaction` 列为必需 `peerDependencies`**；未挂载或旧版 DSH 时自动降级为只读压力诊断，17 版本兼容矩阵零破坏。
- **双触发信号（满足任一 + 全部防抖护栏才成立）**：
  1. **压力自适应提前阈值**：`promptTokens >= min(Math.floor(contextWindow * triggerRatio), maxContextTokens)`
     - 初始推荐甜点参数（可配，最终由 E0/C4 A/B 标定）：`triggerRatio = 0.58`，`maxContextTokens = 64000`（在 128k 窗口下既避开 DS 后半段注意力退化，又给足单段连续推理与 KV 缓存复用空间）。
  2. **阶段/里程碑窗口触发（可选，默认随模式启用）**：
     - 当某个 standing `deliverable` 刚经用户 Apply 进入 `done`（说明一个子阶段已收口），且当前上下文压力已跨过次级门槛（`promptTokens >= min(Math.floor(contextWindow * milestoneRatio), milestoneTokens)`，初始参考 `0.38` / `36000`）时，趁阶段边界干净主动建议或折叠已完成阶段的探索轨迹。
- **四重防抖与 DeepSeek KV 缓存保护护栏**：
  1. **强冷却期**：距上次成功压缩至少间隔 `cooldownTurns`（默认 `3` 轮）**且**累计新增上下文至少 `minDeltaTokens`（默认 `16000` tokens），杜绝反复重建前缀缓存；
  2. **最小净收益门槛**：若当前可压缩历史跨度过小（预估可回收少于 `minCompactableTokens`，默认 `12000` tokens，或表面消息数不足）则跳过，避免“为了省 3k token 付出整段缓存失效代价”；
  3. **递归漂移预警**：当单会话累计压缩次数 ≥ `maxRecommendedCompactions`（默认 `4`）时，在 Diagnostics 提示用户检查契约与置顶关键决策/环境事实，必要时引导 fork 或新开阶段会话；
  4. **锁与故障安全**：触发前检查会话无进行中的 `compaction/start` 锁；完整捕获 `ManualCompactionError`（`busy` / `cancelled` / `changed` / `summary` / `commit` / `persistence`）与任意运行异常并指数退避，**压缩失败绝不影响正常对话与契约正本**。
- **执行时机分层**：
  - **主路径（必选、安全基线）——回合空闲边界 `compactNow`**：
    - 监听 `turn/end` 后等待 agent 回到 `idle` 状态，调用 `ctx.compaction.compactNow(agent, signal)`；
    - DSH 0.3 内部经 `agent.runMaintenance()` 串行化该压缩，期间用户新发消息自动 FIFO 排队，压缩结束后无缝执行，零状态竞态。
  - **进阶路径（E0 探针验证通过后条件开放）——超长单回合内分段压缩 `compactRegion`**：
    - 针对 DS 模型在单个 turn 内连续跑 20–40 步工具调用（始终未进入 `idle` 但上下文已越过高压拐点）的场景；
    - 须先在 E0 对真实 DSH 0.3 `dsh-compaction` 完成运行时探针（验证 `agent/pre-step` 中调用 `compactRegion` 的锁行为、与后端默认压力压缩的互斥、以及保留最近 `keepRecentSteps` 步完整工作尾窗的 `toolPairingBalancedBefore` / `toolPairingBalancedAfter` 裁剪安全性）；
    - 验证通过后以独立配置项 `proactiveCompaction.allowMidTurnRegion`（默认 `false`）提供；探针不通过则严格限定仅走主路径 `compactNow`。

### C3 压缩前后记忆保全与抗语义退化闭环

把 `dsh-charter` 既有能力与 `0.5.0`/`0.5.1` 能力串成完整防退化闭环：

```text
[压力接近/跨过阈值]
   │
   ├─ 1. 压缩前（Pre-Compaction Flush，有界、非阻塞、可关）
   │     复用 0.5.0 独立 fact 解析器扫描未覆盖区间，将高价值 decision/environment
   │     候选取样落入 Review Center 待审队列（绝不自动生效；超时直接跳过不阻塞压缩）
   │
   ├─ 2. 执行宿主压缩（ctx.compaction.compactNow / 可选 compactRegion）
   │     完整保留 DSH compaction/start → compaction/summary → compaction/end 日志
   │
   └─ 3. 压缩后（Post-Compaction Re-Anchor & Delta Catch-up）
         ├─ DSH RuntimeContextProjection 侦测 surface replacement 自动清空 retained
         │  → 下一步模型请求必然在压缩摘要之后立刻重注最新完整 charter:standing
         │    （objective + invariants + deliverables + readyQueue + pinned decisions + pinned environment）
         ├─ 若 0.5.1 尾锚重注启用，自动清零步数/token 计数避免冗余注入
         └─ 立刻触发 deltaCollection（含 0.5.0 fact 抽取路径），把摘要中新沉淀的
            约束/决策/环境事实采集入 Review Center 供用户审阅
```

- **端到端断言锁定**：集成测试必须覆盖“提前压缩 → `RuntimeContextProjection` 清空 `retained` → 下一步请求中最新 `charter:standing`（含置顶 `decision` 与 `environment`）必定出现在压缩摘要之后 → `deltaCollection` 水印推进并产出待审候选”的完整链路。

### C4 模式分级、Remote/UI 与授权边界

- **三种运行模式（`proactiveCompaction.mode`）**：
  - `off`：完全关闭（仅保留 Diagnostics 压力读数）；
  - **`advisory`（首版默认）**：达到压力阈值或里程碑窗口时，在 Charter 面板展示非打扰式提示（显示当前 token 占用、建议压缩原因与一键「立即安全压缩」按钮，以及「暂不提醒（本冷却期内静默）」），由用户点击触发；
  - `auto`（opt-in，经 C4 A/B 达标后再评审是否升为默认）：达到压力/里程碑门槛且通过四重防抖护栏时，在安全边界自动调用 `ctx.compaction` 减压，并在 Diagnostics/状态条透明披露最近一次提前压缩的时间、压缩前/后估算 token 与触发原因。
- **Additive Remote 方法与权限**：
  - 新增 `charter.triggerCompaction`（绑定 Session 资源，**严格 `owner`-only**，先过 Gateway principal/resource 授权，再检查 agent idle / `ctx.compaction` 可用性后调用 `compactNow`，绝不修改契约存储）；
  - `charter.executionDiagnostics`（additive 可选字段）增加 `compactionPressure` 快照（当前占用、窗口、比例、计量源、模式、能力支持状态、冷却剩余与最近一次提前压缩回执）。

---

## 2. 明确不做（0.5.2 边界）

- 不修改 `recordSchemaVersion`（维持 `0.5.0` 的 Schema v4，零持久化迁移）；
- 不实现或替换 DSH `CompactionEngine` 摘要后端，不魔改上游压缩提示词；
- 不把压缩前后的自动采集事实静默写入生效契约（严格 pending-only）；
- 不在无权威 `usage`/`contextWindow` 时基于启发式字符数自动触发压缩；
- 不在未通过 E0 真实锁语义探针前开放回合内 `compactRegion`；
- 不混入跨会话模板/旧会话导入、草案期候选边或 E6 assessor（归 `0.6.0`）。

---

## 3. E0 详细设计待冻结问题清单（开工前置）

| # | 问题 | 约束与当前倾向 |
| --- | --- | --- |
| Q1 | DSH 0.3 真实 `dsh-compaction` 后端对回合内 `compactRegion` 的锁与并发语义 | E0 必跑真实 DSH 0.3 集成探针：确认 `agent/pre-step` 中调用 `compactRegion` 是否被活跃 turn 拒绝、以及如何安全保留最近 `keepRecentSteps` 工作尾窗；未证实安全则首版仅启用空闲边界 `compactNow` |
| Q2 | 与 DSH 宿主自身自动 `pressure` 压缩的防竞态协调 | 若 DSH 自身压力阈值已设得低于插件阈值，插件自动检测到已压缩（监听 `compaction/summary`）并刷新冷却期，绝不二次连压 |
| Q3 | DeepSeek 128k 窗口的默认提前压缩拐点标定 | 在预注册基准语料上对比 `48k` / `64k` / `80k` 与无提前压缩（基线）的推理质量、约束违背率与含 `cacheReadTokens` 的总费用，以数据定默认参数 |
| Q4 | 压缩前 Pre-Compaction Flush 的延迟预算与降级策略 | 严格有界超时（如 ≤ 6s）且可单独关闭（`preCompactionFlush: boolean`）；仅在存在未扫描新增对话且模型可用时执行，失败/超时直接跳过并继续压缩 |
| Q5 | `advisory` 模式的防打扰与静默策略 | 同一冷却周期内仅提示一次，用户点“暂不提醒”写入会话运行态并顺延一个冷却周期，绝不弹窗阻断工作流 |
| Q6 | 里程碑压缩是否应仅在 `advisory` 默认提醒、而在 `auto` 下可独立开关 | 倾向独立配置 `triggerOnMilestone: boolean`（`advisory` 下默认 `true`，`auto` 下由 E0/A/B 决定），避免小任务刚完成一步就被过度压缩 |
| Q7 | 压缩后若原 `charter:standing` 未落在 `shadowedSeqs` 内（例如局部 `compactRegion` 只替换了更早区段）的保底重锚 | 依赖 `0.5.1` G3 尾锚或检查最新 `charter:standing` 是否位于新摘要之前；若契约快照早于新摘要且未被替换，则在摘要之后自动补发一次尾锚确保契约语义覆盖摘要 |

---

## 4. 验收与门禁

- **压力计量测试**：覆盖 `assistant/message.usage`（含 `cacheReadTokens` / `cacheWriteTokens` 求和验证）+ `request/context.contextWindow`、可选 `ctx.tokenMeter`、缺失 usage/window 时回退诊断且禁止自动触发。
- **防抖与缓存保护测试**：覆盖双阈值、里程碑触发、冷却轮次与 `minDeltaTokens`、最小净收益跳过、活跃 `compaction/start` 锁让步、`ManualCompactionError` 退避、递归压缩次数预警。
- **闭环保全集成测试**：覆盖压缩前 flush 超时不阻塞、压缩触发、压缩后 `RuntimeContextProjection` 自动重注（含置顶 `decision` 与 `environment`）、局部 `compactRegion` 保底重锚（若开启）、压缩后 `deltaCollection` 产出待审事实、`0.5.1` 尾锚计数重置。
- **安全与降级测试**：验证 `charter.triggerCompaction` 严格 `owner`-only + Session 资源校验；验证无 `ctx.compaction`（DSH 0.1/0.2）时零报错降级；M0 组件测试覆盖压力卡片与 `advisory` 提示交互。
- **C4 长程多压缩 A/B 报告**：归档至 `docs/research/`，量化压缩后约束违背率、事实遗忘率、端到端任务完成率、DeepSeek `cacheReadTokens` 命中率与总费用变化，决定 `auto` 模式是否推广为默认。
- **全发布门禁**：`npm run check`、`verify:ui-metrics --gate=final`、`verify:compaction`、全 17 版 DSH `compat-matrix --versions all`、`smoke:package`（exact-artifact）、`recovery-smoke`、刷新 README 中英截图、本地 Web/Desktop 人工验收。

---

## 5. 实施阶段（提案，E0 冻结后执行）

| 阶段 | 内容 | 退出条件 |
| --- | --- | --- |
| E0 | 详细设计冻结（Q1–Q7、DSH 0.3 `ctx.compaction` 真机探针、拐点与 A/B 预注册） | 探针证据与评审通过；A/B 预注册归档 |
| C1 | 权威上下文压力感知（`usage`/`contextWindow`/可选 `tokenMeter`）+ Diagnostics 压力视图 | 计量精度与回退单测/组件测试全绿 |
| C2 | 缓存友好型自适应触发器 + 空闲 `compactNow` 主路径（+ 视 E0 探针结论可选 `compactRegion`）+ `triggerCompaction` Remote | 触发、防抖、锁冲突、授权与 0.1/0.2 降级测试全绿 |
| C3 | 压缩前有界 flush + 压缩后重锚/`deltaCollection` 闭环端到端测试 | 全闭环集成测试与 `verify:compaction` 全绿 |
| C4 | 真实 DS 模型长程多压缩 A/B 评测与报告归档 + 锁定默认阈值与模式 | A/B 报告归档；默认参数与文档一致 |
| 发布 | 元数据/changelog/user-guide/README 截图 + 全矩阵与本地 Web/Desktop 验收 | 全门禁 PASS，等待发布指令 |
