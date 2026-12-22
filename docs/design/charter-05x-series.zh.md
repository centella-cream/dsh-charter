# `dsh-charter` 0.5.x 系列架构总纲（事实记忆 · 目标引导 · 防提前终止 · 自适应提前压缩）

> **状态：** `Proposed` —— `0.5.x` 系列统筹方案（2026-12-20 拟定；按方案 A 顺序分版推进，每个子版本开工前须完成各自 E0 详细设计评审与冻结）。
> **版本范围：** `0.5.0`、`0.5.1`、`0.5.2`（`0.6.0` 明确拆为独立后继线）。
> **基准：** 2026-12-20，`0.4.3` 已发布（candidate `50641362026` / promotion `50642983060`，SHA-256 `42ae0df7…`）；声明并验证的 DSH 兼容矩阵共 17 个版本（`0.1.7-rc.2` 至 `0.3.0-rc.4`）。
> **权威边界：** 版本与范围权威为 [version-roadmap.zh.md](version-roadmap.zh.md)；核心不变量由 [charter-design-v1.md](charter-design-v1.md) 与 [charter-workspace-v2.zh.md](charter-workspace-v2.zh.md) 持有；`0.4.0` 执行契约基线由 [charter-execution-v1.zh.md](charter-execution-v1.zh.md) 与 [charter-execution-e0-v1.zh.md](charter-execution-e0-v1.zh.md) 持有；GUI 视觉与交互基线由 [charter-gui-v1.zh.md](charter-gui-v1.zh.md) 持有。本总纲提出的三项有界边界演进（§3.2）同步写入 [version-roadmap.zh.md](version-roadmap.zh.md) 接受评审，非静默漂移。
> **替代/被替代：** 无 / 无。
> **专题范围：** 面向 DeepSeek（DS）模型在 DSH 长程任务中的核心短板，统筹规划 `0.5.0`（事实记忆闭环与事实引导底座）、`0.5.1`（目标引导强化、长程尾锚重注与有界防提前终止）、`0.5.2`（自适应提前压缩与抗语义退化闭环）三个版本的协同目标、运行时能力映射、KV 缓存纪律与执行类 A/B 门禁。

---

## 0. 北极星与问题诊断

`0.1`–`0.4` 完成了“用户可审阅、可持久化、跨压缩不丢失的会话契约”底座，但在 DSH 实际驱动 DeepSeek 模型执行复杂长程任务时，仍暴露出四类叠加痛点：

| 痛点 | 当前代码与运行时根因 |
| --- | --- |
| **① 事实引导缺位** | `src/core/prompt.ts` 将 `environment` 事实完全排除在 standing prompt 之外，`decisions` 仅按 `order` 固定截断 16 条；历史扫描尚未产出带 span 的 fact 候选，`charter_propose` 事实提案缺来源绑定与收敛闭环。 |
| **② 目标引导偏弱** | `CHARTER_PROMPT_PREFIX` 仅是一句免责声明加裸 JSON，缺少指导模型如何消费契约的静态操作协议；且 `src/host/service.ts` 中 `readiness.enabled` 至今默认关闭，模型默认看不到 `ready` 状态与 `readyQueue`。 |
| **③ 长对话“中间遗忘”与提前终止** | DSH `RuntimeContextProjection` 仅在契约内容变化或旧快照被压缩替换时重发快照，连续 20–40 步工具调用期间契约沉在历史最前段；同时插件缺乏回合结束前的完成度复核，模型常在完成局部步骤后草率停止。 |
| **④ 压缩触发过晚与压缩语义退化** | 等到接近上下文窗口上限才触发默认压缩时，DS 模型早已进入长上下文注意力衰减区；而常规压缩摘要不理解契约权威边界，容易遗失关键决策与环境事实，反复压缩还可能导致递归语义漂移。 |

**`0.5.x` 系列的北极星目标**：把 `dsh-charter` 从“被动存档的会话契约”升级为**面向 DeepSeek 长程任务的主动事实引导、目标引导、有界防提前终止与抗上下文退化闭环**——让模型看得清目标与事实、探索和验证更充分、不会随便半途停手，并在上下文压垮推理质量前安全减压且不丢核心语义。

---

## 1. DSH 0.3 运行时能力映射与 17 版本兼容契约

本系列全部能力严格建立在 DSH 已公开的运行时契约之上，绝不依赖私有存储、DOM 注入或内部 hack；对 DSH `0.1.7–0.2.x` 不具备的新钩子一律采用运行时特性探测与优雅降级，保证 17 个声明版本矩阵持续全绿：

| 目标能力 | 归属版本 | DSH 0.3 官方契约 | DSH 0.1 / 0.2 降级行为 |
| --- | --- | --- | --- |
| 事实记忆与置顶引导投影 | `0.5.0` | `ctx.systemPrompt.context`（`charter:standing`）+ `storageDomain` | 全版本一致支持 |
| 静态插件操作协议 | `0.5.1` | `ctx.systemPrompt.section`（`interpolate: false`，常量文本，零用户字节） | 支持 `systemPrompt.section` 即启用，否则仅保留 runtime context |
| 长对话防沉底尾锚重注 | `0.5.1` | `agent/pre-step` waterfall（追加紧凑 `user`-role 尾锚提醒） | 探测无此 hook 时静默跳过，Diagnostics 注明需 DSH 0.3+ |
| 有界防提前终止护栏 | `0.5.1` | `agent/turn-stopping` serial + `agent.steer(...)` + `signal.aborted` | 探测无此 hook 时降级为被动停滞/收工清单诊断，Diagnostics 注明需 DSH 0.3+ |
| 权威上下文压力感知 | `0.5.2` | 会话日志 `assistant/message.usage`（`inputTokens + cacheReadTokens + cacheWriteTokens`）+ `request/context.contextWindow` + 可选 `ctx.tokenMeter` | 缺失 usage/window 时回退字符启发式，**仅展示诊断，不触发自动压缩** |
| 自适应提前压缩 | `0.5.2` | 可选 `ctx.get('compaction')`：`compactNow(agent, signal)`（空闲维护串行）与 E0 验证后的可选 `compactRegion(start, end, agent, signal)` | 无 `ctx.compaction` 时自动压缩与手动按钮置灰并提示原因 |
| 压缩后自动重锚 | `0.5.2` | `RuntimeContextProjection` 监听 surface replacement 自动清 `retained`，下一步自动重注最新 `charter:standing` | 沿用现有每次请求投影机制，端到端集成测试覆盖 |

> **关键约束**：`@deepseek-ai/dsh-compaction` 不进入必需 `peerDependencies`，始终通过运行时 `ctx.get('compaction')` 特性探测接入，避免破坏现有 17 版本兼容边界。

---

## 2. 版本路线与拆版架构（方案 A）

采用**方案 A（稳健递进）**：先夯实组件测试防线与 Record Schema v4 事实记忆底座，再逐版引入目标引导/防提前终止与自适应提前压缩。

```text
0.4.3（已发布：GUI 视觉修订 + charter_propose 事实提案入口 + 关系诊断收口）
  │
  ▼
0.5.0  事实记忆闭环与事实引导底座 【唯一一次 Schema 升级：Record Schema v4】
       ├─ M0 渲染与组件测试基建前置（替代已弃用 react-test-renderer）
       ├─ M1 记忆写入回路（共享批执行底座 + 独立 fact 扫描 + sourceQuote Host 反查 + evidence 完整性）
       ├─ M2 记忆收敛（链式 supersede & proposedSupersedes + 只读文件探针绑定）
       └─ M3 确定性事实引导投影（decision pinned > order + 受控 pinned environment 进 prompt + Diagnostics 分组）
  │
  ▼
0.5.1  两主栏 IA 收口 + 目标引导强化、长程尾锚重注与有界防提前终止 【零 Schema 变更】
       ├─ W0 两主栏 IA（当前契约 / 项目记忆与提取 + 维护工具入口）
       ├─ G1 静态插件执行协议（systemPrompt.section，零用户字节、零缓存击穿）
       ├─ G2 readiness / readyQueue 过 A/B 转正默认开启 + 提示引导头优化
       ├─ G3 长对话防沉底尾锚重注（agent/pre-step，尾部 user-role 提醒）
       └─ G4 有界收工复核护栏（agent/turn-stopping + agent.steer，硬上限/逃生阀/熔断/一键暂停）
  │
  ▼
0.5.2  自适应提前压缩与抗语义退化闭环 【零 Schema 变更】
       ├─ C1 权威上下文压力感知（usage + contextWindow + 可选 tokenMeter + UI 压力读数）
       ├─ C2 缓存友好型自适应触发器（压力比例/DS 拐点双阈值 + 里程碑窗口 + 冷却/最小收益/尾窗保护）
       ├─ C3 压缩前后记忆保全闭环（压缩前轻量沉淀 → 宿主压缩 → 压缩后重锚 + deltaCollection 含 fact）
       └─ C4 模式分级（off / advisory 默认 / auto 可选）与长程多压缩 A/B 门禁
  │
  ▼
0.6.0  独立后继线（跨会话模板导入/同项目旧会话导入、草案期候选边、条件式 E6 assessor）
```

### 为什么按 3 个独立版本拆分（而非合并成巨型 `0.5.0`）

1. **一次性付清 Schema 迁移成本**：只有 `0.5.0` 升级 `recordSchemaVersion: 4`（含惰性迁移与 `0.4.x` future-schema 围栏）；`0.5.1` 与 `0.5.2` 的策略均落在插件配置与会话运行态（零 schema 升级），迭代与回滚代价极低。
2. **三个模型可见行为变量独立归因**：事实投影变化（`0.5.0`）、目标协议与续跑护栏（`0.5.1`）、提前压缩触发时机（`0.5.2`）各自都会显著改变 DS 模型轨迹。分版发布确保每版都能通过独立 A/B 证明收益与副效应（如误催促率或前缀缓存命中变化），不会相互掩盖。
3. **测试防线先于高风险改动**：`0.5.0` M0 先把真实 DOM/CSS 渲染测试基建补齐，避免重演 `0.4.3` 初版单测全绿但浏览器不可见的盲区。

---

## 3. 红线坚守与有界边界演进

### 3.1 不可妥协的红线（全 `0.5.x` 严格保持不变）

1. **用户唯一写入权**：模型永不直接使契约条目生效、归档、修改进度或置顶；所有模型侧产出均经 `charter_propose` 或采集管线落入 `pending`，由用户经原子 Change Set 接受。
2. **用户正文隔离红线**：任何用户可编辑字符绝不进入 `system`-role 消息；`0.5.1` G1 系统协议段必须是 100% 静态的插件常量文本。
3. **存储与确定性不变量**：单次 Apply 一次原子 `update()`；预算超限拒绝增长，绝不静默丢弃；`validity`/`attested` 永不决定 standing prompt 投影；`forkRecord` 保持 canonical `promptText` 与 `promptDigest` 逐字节等价。
4. **安全执行边界**：探针严格限定只读工作区文件（严禁 shell/子进程）；绝不替换 DSH 压缩后端；所有新 Remote 方法均绑定 Session 资源并先授权后读库。
5. **模型可见变更纪律**：未经预注册执行类 A/B 达标，模型可见增强不得静默默认开启。

### 3.2 经版本路线正式立项的 3 项有界演进

沿用 `0.4.0` 解除 `0.2.0`“不新增 `decision`/`environment`”的正式治理流程，本系列提出以下 3 项有界演进（同步记入 [version-roadmap.zh.md](version-roadmap.zh.md)）：

| 演进项 | 归属版本 | 既有旧边界 | 新有界合同 |
| --- | --- | --- | --- |
| **受控置顶环境事实进 prompt** | `0.5.0` | `0.4.0 E0 Q1`：`environment` 永不进 standing prompt | 仅允许**用户显式 `pinned === true` 且 accepted+current** 的 `environment` 子集（硬上限 ≤ 6 条，计入 `maxPromptBytes`）进入 standing prompt；无置顶项时与 `0.4.x` 逐字节等价。 |
| **有界软性收工复核护栏** | `0.5.1` | `charter-execution-v1` §1.1：插件不干预模型回合 | 允许通过 DSH 0.3 `agent/turn-stopping` + `agent.steer` 执行**软性收工检查**：硬性每回合上限（默认 2、上限 ≤ 5）、尊重用户取消、具备合法停手逃生阀与无进展自动熔断、UI 支持一键暂停；绝不强制安全/工具权限。 |
| **自适应调用宿主提前压缩** | `0.5.2` | `charter-design-v1` §2.3：插件完全被动等待压缩 | 仍**不替换**压缩后端，仅在用户授权模式（默认 `advisory`，`auto` 可选）与强防抖约束下调用宿主 `ctx.compaction` 提前减压，并由插件负责压缩前后的事实保全与重锚。 |

---

## 4. DeepSeek 成本与 KV 前缀缓存纪律

DeepSeek API 的前缀缓存（`cacheReadTokens`）对长程任务成本与首 token 延迟至关重要，整个 `0.5.x` 必须把“护缓存”作为一级架构约束：

1. **系统段保持常量不变（`0.5.1` G1）**：`charter:protocol` 静态注册、永不随契约条目增删变动，保证整段前缀缓存不被破坏。
2. **重锚只做尾部追加（`0.5.1` G3）**：尾锚重注只在当步消息尾部追加一条紧凑 `user`-role 提醒，不改写历史前缀，实现**零前缀缓存击穿**。
3. **提前压缩必须迟滞与冷却（`0.5.2` C2）**：绝不在低 token 或短间隔下反复压缩；通过“双门槛（窗口比例 + DS 退化 token 拐点）+ 冷却轮次/最小新增 token + 最小可压缩收益”把单次长程会话的压缩频率控制在合理甜点区，平衡推理质量收益与前缀缓存重建成本。

---

## 5. 跨版执行类 A/B 评估体系

`0.5.x` 的核心价值是提升真实 DS 模型长程任务表现，必须用统一、可复现的执行类指标集门控默认开关（与 `0.3.4` 文本质量 A/B 严格分离）：

| 指标维度 | 核心指标 | 主要验证版本 |
| --- | --- | --- |
| **目标推进与完整性** | 端到端任务通过率、`readyQueue` 交付物清空率、需求/约束覆盖率 | `0.5.0`、`0.5.1`、`0.5.2` |
| **防提前终止有效性** | 提前终止率（未完成即停手的比例）、有效续跑转化率、误触发/无效续跑率 | `0.5.1` |
| **抗压缩语义退化** | 压缩后约束违背率、关键 `decision`/`environment` 事实遗忘与重复探索次数 | `0.5.0`、`0.5.2` |
| **成本与性能** | 总输入/输出 token、DeepSeek `cacheReadTokens` 命中率、有效成本变化、总步数与墙钟耗时 | `0.5.1`、`0.5.2` |

每版执行类 A/B 均须在开工前（E0）预注册任务语料、对照基线与通过门槛；未达门槛的模型可见开关必须保持默认关闭（opt-in）并在文档中如实披露。

---

## 6. 专题方案索引与开工门槛

| 版本 | 专题方案文档 | 状态 | 开工前置 |
| --- | --- | --- | --- |
| `0.5.0` | [2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md)（后端 v4 语义沿用 [charter-memory-050-e0.zh.md](charter-memory-050-e0.zh.md)） | `Historical`（0.5.0 已发布） | `feat/0.5.0-redesign`：双层记忆（项目共享记忆 + 会话 v4）、闲聊过滤、`agentRole`、`charter.css` 重写与贝塞尔依赖图已落实；17 版 `compat-matrix` 与 Desktop 人工验收通过，2026-12-22 已发布 |
| `0.5.1` | [2026-12-23-charter-guidance-051.zh.md](../history/2026-12-23-charter-guidance-051.zh.md) | `Historical`（0.5.1 已发布） | `0.5.1` 于 2026-12-23 发布；E0 Q1–Q7 已冻结、A/B 已预注册但**未执行**；W0 与 G1–G4 已实现并通过门禁，模型可见开关默认关闭 |
| `0.5.2` | [charter-compaction-052.zh.md](charter-compaction-052.zh.md) | `Proposed`（v1） | `0.5.1` 发布 + E0 详细设计冻结（含 `compactRegion` 锁语义实测探针 + A/B 预注册） |
| 全线范围权威 | [version-roadmap.zh.md](version-roadmap.zh.md) / [version-roadmap.md](version-roadmap.md) | `Active` | 已同步 `0.5.0` / `0.5.1` / `0.5.2` / `0.6.0` 边界 |
