# `dsh-charter` 0.4.0 E0 详细设计（v1）

> **状态：** `Active —— 0.4.0 已于 2026-12-14 发布` —— E0 详细设计已随实现落地并经六轮审查回修（v1.9）；
> **本文与实现按 2026-12-08 收窄后的范围一致**（草案期候选边、关系维护诊断细化、E1 信号④
> 已正式移至 0.4.x，不视为本文遗漏）。
> 范围权威：[charter-execution-v1.zh.md](charter-execution-v1.zh.md)（`Active —— 0.4.0 已发布`，
> 范围已冻结 2026-12-08）。本文逐项冻结 Q1–Q15、schema v3 形状、op/wire 清单、
> prompt 投影规格、迁移/围栏 fixture 计划、配置面与披露要求。评审通过前不得据此开工的部分：
> 无——本文与实现同一变更集交付（用户指令 2026-12-08：详细设计并完整实现 0.4.0）。
> **基准：** 2026-12-08，`main` @ `51ecd7d`。
> **权威边界：** 范围由 charter-execution-v1 决定；proposal/依赖/prompt 规则由
> charter-workspace-v2 §6/§7/§8/§10 决定；抽取/校准管线由 extraction/calibration 两方案决定。
> 本文只做实现形状冻结，不放宽任何范围红线。

## 1. Q1–Q15 冻结决策

| # | 决策 | 实现落点 |
| --- | --- | --- |
| Q1 | **decision 进 standing prompt（有界：至多 16 条，`order+id` 序）；environment 不进 prompt**（含 stale 状态——比范围文档的试探倾向更紧：对齐 Q2"validity 不投影"原则，prompt 只承载用户确认的约束正文；environment stale 以 Diagnostics/notice 呈现） | `prompt.ts` 渲染 `"decisions":[...]`，仅在非空时出现该字段 |
| Q2 | validity/`verified` 不投影进 prompt | 无投影改动 |
| Q3 | progress proposal = 新 v3 op 组（`deliverable.progressPropose/progressAccept/progressReject`）+ record 有界 `progressProposals` 数组（≤64，objectiveProposals 同款生命周期）；`charter_propose` 扩展 `progressProposals` 与"既有条目 requires 提案"两类入参；**同批互引不放宽**（保守，0.4.x 再议，避免 A/B 扩面） | `schemas.ts` + `commands.ts` + `tool.ts` |
| Q4 | 工作区变更类别信号不进 v1（无探针实现；validator 探针留 0.4.x） | 无代码 |
| Q5 | 停滞 N 默认 **8**（可配 `stall.revisionThreshold`）；计数排除 metadata-only 写入与自动 deposit 新增 pending（deposit revision 识别：该 revision 的 `item.added` 全部属于 source=compaction-summary 的 proposalBatch）；冷却 = 信号清除后才重新武装；pending 积压由待审积压信号单独覆盖 | 新 `src/core/stall.ts` 纯函数 |
| Q6 | v2→v3 惰性迁移：首次业务 mutation 单 CAS（沿用 v1→v2 模式）；0.3.x future-schema 围栏零改动（v3 对 0.3.x strict parser 不可读 → 既有 fence）；fixture：v1/v2/v3 语料 + future v4 fence + prompt 字节等价 | `record.ts` + tests |
| Q7 | 历史补全**仅手动触发**（`charter/scanHistory`）；配置 `historyScan.enabled=true`（默认开启）、`maxMessages=200`、`maxTotalBytes=262144`；每次扫描都是显式用户动作，披露文本随面板展示 | wire + `draft-history-scan` |
| Q8 | **无显式 renderer 版本字段**：沿用"内容驱动形状"机制（有 requires 才用依赖形状；有 decisions 才出现 decisions 字段）；无 requires/decisions 时与 0.3.x 字节逐一同 | `prompt.ts` |
| Q9 | 水印 = record 顶层可选标量 `deltaWatermarkSeq`（≥0，单调不减）；**fork 重置**（子 Session 从 0 收自己的摘要）；空批次推进 = 经同一 per-Session mutation 队列的 **metadata-only 写**（只动 delta 字段，不动 revision/history/digest）；有界 `deltaScanReceipts`（≤8，诊断用） | `record.ts` + service |
| Q10 | **客户端辅助触发 + Host 权威执行**：watchSummary 增 additive `delta` 状态（latest/watermark/pending/degraded）；客户端看到落后且开关开启时调 `charter/collectDelta`；单飞、退避、预算、补采全部 Host 侧。已知边界（文档披露）：触发要求 Charter 面板在本 Host 进程内挂载过一次 | `types.ts` + service + client |
| Q11 | **零新增持久形状**：拒绝重现抑制 = L1 去重键集扩展到 accepted + pending + **rejected** 现存条目（rejected 实体本就持久保留，purge 后按键释放——与 §7.2 清除语义一致）；改写重现允许 + 提示 | 采集去重逻辑 |
| Q12 | 已决策：首采从最新摘要开始；0.4.0 起 bootstrap apply 写初始水印；存量无水印首采仅取最新一份 + notice | 采集逻辑 |
| Q13 | pending relation = 新 op 组：`deliverable.proposeRequires {itemId, requires}`（写既有 accepted deliverable 的 `proposedRequires`，端点=standing 或 pending-current deliverable，去重排序禁自环）+ `deliverable.requiresResolve {itemId, accept}`（accept 时整图校验后落入 `requires` 并清 proposed；reject 清 proposed）。**supersede 候选推迟 0.4.x**（误报成本未证，0.4.0 不实现）。`charter_propose` 同批互引维持禁止 | `commands.ts` + `tool.ts` |
| Q14 | 探针需真实 Gateway，仓库内不可执行 → 按已验证事实实现：角色面 = 现有 `messageCandidates`（**user-only**，UI 声明）；扫描源 = 消息（有界）+ summary 事件（必选，总是可读）；消息不可读时降级为 summary-only + notice。`inferred` = v3 itemBase 可选 `inferred?: true`（fork 继承；仅 message 来源语义有效）；evidence 完整性对 inferred 条目展示为"依据片段"状态；审阅默认不勾选；无 prompt 影响 | wire + core |
| Q15 | `snapshotEvents()` 读取失败/缺失 → 增量采集禁用 + `delta.degraded` 原因透出；单边界文件不变；支持矩阵实测探针归入发布前人工门禁（本仓库不可执行） | service 守卫 |

## 2. record schema v3 形状（冻结）

- `CHARTER_RECORD_SCHEMA_VERSION = 3`；v2 schema 原样保留为 `charterRecordV2Schema`（strict）。
- item kind 增加 `decision`、`environment`：共享 itemBase，**不携带** progress/requires/proposedRequires
  （validateState + validateDependencyGraph 强制）；standing 判定不变（accepted+current）。
- itemBase 增加可选 `inferred?: true`（v3；fork 继承；仅 message 来源语义有效）。
- record 顶层增加（全部可选，缺省 = 未使用）：
  - `deltaWatermarkSeq?: number`（≥0 整数；一致性校验单调不减）；
  - `deltaScanReceipts?: DeltaScanReceipt[]`（≤8，FIFO 裁剪）：`{ at, throughSeq, deposited, deduped, empty, reason? }`；
  - `progressProposals?: ProgressProposal[]`（≤64）：`{ id, itemId, progress, origin, review: pending|accepted|rejected, createdRevision, reviewedAtRevision? }`；accepted 语义 = 已应用（保留 itemId + progress 元数据）。
- **op 清单（新增 6 个）**：`deliverable.progressPropose {itemId, progress, clientRef}`、
  `deliverable.progressAccept {proposalId}`、`deliverable.progressReject {proposalId}`、
  `deliverable.proposeRequires {itemId, requires}`、`deliverable.requiresResolve {itemId, accept}`；
  item 输入 schema 增加 `decisionInput`/`environmentInput`（无 progress/requires 字段，strict）。
- 授权：progressPropose/proposeRequires 允许 `agent-tool`（pending-only 语义，模型永不直接生效）；
  其余全部 owner/user。
- 迁移：`migrateRecordV2ToV3` = 纯函数（字段全部可选 ⇒ 只重打版本戳）；v1 组合迁移
  v1→v2→v3；stateDigest/prompt 字节不变（无 decisions 字段）。首次业务 mutation 经
  `commitRecord` 写出 v3 字节；只读打开零写入。future fence：`observedVersion > 3` → 既有
  `future-schema` 路径，0.3.x 读 v3 命中同一 fence（其 v2 strict parser 不可读 v3）。

## 3. prompt 投影规格（Q1/Q8 冻结）

```text
Current user-authored session charter. …
{"objective":…,"invariants":[…],"deliverables":[…]}
```

- 无 decisions 时与 0.3.x 输出**逐字节相同**（依赖形状规则不变）。
- 有 standing decision 时，JSON 追加 `,"decisions":["<text>",…]`：standing decision 按
  `order+id` 排序，**至多 16 条**（超出部分不投影，Diagnostics 显示"未投影 decision N 条"），
  文本经 `encodePromptText`。decisions 与 requires 形状正交（四种组合都确定）。
- environment 永不投影。validity/evidence/origin 永不投影（§8.3 不变）。

## 4. readiness / 停滞 / 收工清单（E1 冻结）

- 派生状态复用 `dependencies.ts` `executionDisplay`（已实现）；**ready queue** =
  `not-started + satisfied` deliverable 按拓扑层 × order 排序，至多 32 条。
- **prompt readiness 投影是模型可见变更**：`readiness.enabled` **默认 false**（灰度/可关），
  开启时 deliverables 每项追加 `"ready":true|false`（按 executionDisplay === 'ready'），
  ready queue 作为 `"readyQueue":["D2",…]` 注入（≤32）。A/B 预注册（执行类指标）后才允许默认开。
- **收工标准**：用户以普通 invariant 条目书写（进 prompt）；插件提供确定性"收工清单"诊断
  （未 done/blocked 的 ready 项列表）——纯派生，不拦截、不强制。
- **停滞检测**（新 `src/core/stall.ts`，纯函数、表驱动测试）：输入 record + 配置，输出
  `{ stalled: boolean, sinceRevision, reason }`。信号：①连续 N=8 个 revision 无
  progress/evidence/validity/非 deposit 条目变化；②ready queue 非空且期间无条目进入
  done/blocked；③standing deliverable 的 evidence 全 stale 且超过 N revision 未重验；
  ④收工标准 invariant 存在但 ready queue 持续非空且会话持续产生 revision。
  metadata-only 写入与自动 deposit 不重置也不触发信号。产出 = Diagnostics 诊断 + 单条
  notice；⑤待审积压信号 = deposit/pending 候选最老未审阅 age 超阈值（信息性）。

## 5. 压缩增量草案（E4 冻结）

- **配置**（profile 级，绝不进 record）：`deltaCollection.enabled=true`、`maxCandidates=24`
  （单次 deposit 候选上限）、`maxSummaryBytes=65536`（单摘要抽取输入上限）、
  `backoffMs=60000`（失败退避基数，至多 3 次后 degraded 停机）。
- **触发**：watchSummary additive `delta: { latestSummarySeq, watermarkSeq, pending, degraded? }`；
  客户端在 `enabled && latest > watermark && !pending && !degraded` 时调用
  `charter/collectDelta {sessionId}`；Host 单飞（per-Session in-flight map）、按水印补采
  （一次调用循环处理所有落后摘要，逐份 deposit）、失败退避后置 degraded。
- **采集管线（逐份摘要）**：`structuredFromSummary`（确定性）→ `filterContractDraftItems`
  （契约性过滤）→ **L1 跨契约去重**（规范化键 = 0.3.3 折叠键；键集 = accepted + pending +
  rejected 现存条目；命中 → deduped 账本）→ `maxCandidates` 截断（超出计入账本）→
  （可选校准，见下）→ **deposit**。
- **deposit = Host 内部 `this.edit`**：actor `{kind:'host'}`、`proposalSource =
  {kind:'compaction-summary', summarySeq, at, sessionId, projectionVersion, digest}`（复用
  `bootstrapProposalSource` 摘要投影 digest）、ops = `item.propose × N`（+ objective 候选
  `objective.propose`，两种 objective 状态都合法）、`hostAttachments.evidenceByClientRef`
  附着 `compaction-summary` evidence（summarySeq + digest + 有界 excerpt ≤512B）。
  **一摘要一批**（Q 冻结）：ref 命名空间每份摘要独立（沿用 `d-*` 语法，Host 内部重映射）。
  deposit 成功 → 推进水印 + 写扫描回执；零候选 → metadata-only 推进（Q9）。
- **空批次/失败语义**：`applyOps` 拒绝 0 op ⇒ 零候选批次不产生业务 Change Set；
  metadata-only 写经同一 mutation 队列，`assertRecordConsistency` 全程校验，
  水印单调校验防回退；失败不推进水印，退避后重试，3 次失败 → degraded + 单条 notice +
  Diagnostics 可见（跳过的 seq 区间进回执 reason）。
- **校准复用（opt-in）**：`calibration.enabled && consent` 时，Host 在 deposit 前对 L1 候选
  内部调用校准管线（`planCalibrationBatches`/`runCalibrationPlan`，accepted 段 = 当前
  standing 正文），以校准候选替换 L1 候选（`mergedFrom` excerpt 附着 evidence）；
  失败整批回退 L1（0.3.4 同款降级）。无新增 wire/runId 语义（deposit 是 Host 内部动作）。
- **语言归一**：沿用 `languageFollow`（默认开；跨语言触发有界后台翻译，两段式 + 缓存 +
  pristine 守卫）；关闭则 deposit 源语言。
- **budget 硬约束**：deposit 走既有 admission（maxItems/maxPendingItems/maxRecordBytes/
  prompt 超限整批拒绝）→ 到顶时采集暂停（backpressure，Q10）：本次调用终止 + degraded
  notice"待审已满，请清理后自动恢复"，水印不推进（防丢候选）。

## 6. 历史补全（E5 冻结）

- **wire**：`charter/scanHistory { sessionId, source?: 'messages'|'summaries'|'both',
  targetLanguage? }` → `{ ok, scanRunId, candidates: HistoryCandidate[], coverage,
  degraded? }`；`charter/applyHistoryScan { sessionId, scanRunId, refs }`（审阅后显式 apply，
  对标 calibrateBootstrap runId 生命周期：TTL 30min、`HISTORY_RUN_EXPIRED`）。
- **扫描**：messages（`messageCandidates`，user-only，≤maxMessages/≤maxTotalBytes，
  超限截断并在 coverage 声明）+ summary 事件（必选源；存量摘要回扫在此落地）。
- **候选生成**：模型调用复用校准调用合同（分批 one-shot、受限并发、拆批重试、批级隔离、
  opt-in + consent、注入防御、严格 JSON）；输出候选带 `inferred: true`（message 来源）或
  纯 summary 来源（无 inferred）；每候选绑定 source span（seq/有界 excerpt）。
- **apply**：标准 Change Set（`item.propose` + trusted-attachment evidence kind=message +
  selection digest）或 summary evidence；候选在扫描区（独立 section）审阅，应用后进入
  待审列表（message 来源标记 + `inferred` 徽章），默认
  不勾选；重跑幂等：同 scanRunId join；scanRun 缓存 TTL 与校准同款。
- **角色面边界**：user-only（Q14），UI 文案明示"当前读取用户消息与压缩摘要"。

## 7. 配置与披露汇总（新增）

| 配置 | 默认 | 说明 |
| --- | --- | --- |
| `deltaCollection.enabled` | true | 增量自动采集总开关（决策 2026-12-08） |
| `deltaCollection.maxCandidates` | 24 | 单次 deposit 候选上限 |
| `deltaCollection.maxSummaryBytes` | 65536 | 单摘要抽取输入上限 |
| `readiness.enabled` | false | prompt readiness 投影（模型可见，A/B 后才可默认开） |
| `stall.revisionThreshold` | 8 | 停滞信号 N |
| `historyScan.enabled` | true | 历史补全扫描（默认开启，手动触发 + 披露） |
| `historyScan.maxMessages` / `maxTotalBytes` | 200 / 262144 | 单次扫描上限 |

披露：README/user-guide 增量采集与跨语言翻译默认行为（`languageFollow` 沿用）、
`deltaCollection`/`readiness`/`historyScan` 开关；历史补全设置面板披露复用校准多批披露
模板（数据范围改为"用户消息与压缩摘要"）。

## 8. 兼容与迁移 fixture 计划

- 语料：v1 fixture（既有）→ v3 投影 prompt/state 字节等价；v2 fixture → v3 投影等价；
  v3 round-trip（parse → 重序列化 → digest 不变）；future v4 → fence 只读；
  v2 record + proposedRequires → fork remap 保持（既有 fork 测试扩展 decision/environment）。
- prompt fixture：无 decisions 字节等价（v2 golden）；有 decisions 形状确定性；fork 等价。
- 停滞/待审积压：表驱动（deposit-only revision、metadata-only、混合 revision 语料）。
- 增量采集：水印幂等（重复触发零重复 deposit）、backpressure、退避 degraded、
  校准失败回退 L1、语言归一降级。
- 历史补全：预算截断 coverage、runId TTL、inferred provenance、summary-only 降级。

## 9. 明确不做（0.4.0 实现边界）

- supersede 候选（Q13 推迟 0.4.x）；`charter_propose` 同批互引放宽；工作区 diff 信号（Q4）；
  assessor（E6 条件立项）；跨 Session 读取；prompt readiness 默认开启（须 A/B）。
- 真实 Gateway 验收、A/B 执行、截图/人工验收不在本变更集（roadmap 人工门禁，发布前执行）。

## 附录：变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-08 | 创建（E0 v1）：冻结 Q1–Q15、schema v3/op/wire 形状、prompt 规格、E1–E5 实现合同、配置与披露、fixture 计划。Q1 采纳收紧倾向（environment 不进 prompt，对齐 Q2）；Q13 supersede 候选推迟 0.4.x；Q10 采用客户端辅助触发 + Host 权威；Q11 零新增持久形状。 |
| 2026-12-08 | **实现修订（E0 v1.1，随实现提交）**：①readiness 投影改为**投影层装饰**（`promptText()` 输出时附加 ready queue；存储快照与 digest 保持 canonical——配置依赖的渲染不能进 snapshot，否则破坏 assertSnapshotIntegrity 确定性）；②增量采集仅收**带显式标签**的 objective 候选（首段回退是 bootstrap 启发式，非增量信号）；③fork 丢弃 progressProposals（子会话执行记忆重启，pending 提案不跨 fork 存续）；④watermark 语义冻结为"下一个待采集 seq"（摘要事件 seq 从 0 开始）；⑤Host 授权扩展冻结：host actor 仅限 pending proposal ops（item.propose/objective.propose/progressPropose/proposeRequires），agent-tool 同面。 |
| 2026-12-14 | **默认值修订**：历史补全扫描改为默认开启；仍为显式手动动作，扫描不再额外要求校准 consent（披露随扫描区展示，点击即触发）。扫描结果保留在按 Session 的客户端草稿中，切出会话不丢；模型返回的聚合候选按句子/分号/列表边界拆成原子条目。应用扫描候选后推进 delta watermark，避免同一批压缩摘要立即被自动采集为第二批。 |
| 2026-12-08 | **实现修订（E0 v1.2，E5 落地）**：历史补全按 §6 冻结合同实现——`charter/scanHistory`/`charter/applyHistoryScan` additive Remote；扫描源 = summary 事件（必选，总是可读）+ user 消息候选面（user-only，不可用时降级 summary-only + degraded 声明）；候选经校准同款执行器（分批 one-shot/拆批重试/批级隔离/严格 JSON，`mergedFrom` 绑定唯一 source span，scan 期对 accepted 契约 L1 去重）；apply = `item.propose` + trusted-attachment evidence（message span → `inferred: true`；summary span 无 inferred），runId TTL 30min（`HISTORY_RUN_EXPIRED`）；配置节 `historyScan`（默认开）。v1 已知边界：消息来源批次级 proposalSource 暂记 compaction-summary 主 span（逐条证据为权威）；Review Center 手动触发按钮与分组深化随客户端批次落地。 |
| 2026-12-08 | **审查回修（E0 v1.3）**：①remote-smoke 白名单更新（P0-1，check/CI 恢复绿）；②自动采集触发改为 Pane 挂载期间 30s 定时轮询 + summary 帧触发（P0-2；summary 流只随契约写入跳动，压缩本身不产生帧）；③Q12 落地——bootstrap apply 三路径写初始水印（+1），无水印存量会话首采仅取最新一份摘要，历史不回填；④catch-up 重写为按摘要处理 + 单次尾部水位推进（消除 O(N²) 与逐 seq metadata 写）；⑤metadata-only 写入加 v3 版本门（绝不提升 0.3.x 记录版本）；⑥relation 级联——reject/archive/supersede/purge 级联清除他项对被移除条目的 proposedRequires（P1-6 逃生路径）；⑦progressProposals `max(64)` + pending 上限 64 + commitRecord 按 actor 派生 origin（P1-7）；⑧oversized 候选 deposit 前过滤、失败按 `backoffMs × 次数` 退避且 deltaStatus 透出（P1-8 部分）；⑨E5 六项修复——dedupe 索引重建、summary 来源不再标 inferred、scanRun 绑定 Session、mutationId 内容派生（同 run 分批 apply 合法）、扫描 owner-only + `source` 参数；⑩P2——dedupe `shorter` 笔误与键集收窄至 accepted+pending+rejected、v2 条目 schema 拆分（inferred 仅 v3，fence 完整性）、stall 时钟剔除 agent pending proposal、readiness 装饰改为 E0 冻结 JSON 形状（`ready`/`readyQueue`）、executionDiagnostics null 对齐。**已记录偏差**：deltaStatus 采用独立方法而非 watchSummary additive 字段（strict schema 防旧客户端解析失败，沿 0.3.3 新方法先例）；校准复用/草案期候选边/语言归一/停滞信号④/Relation wire 可见面/E1–E5 客户端 UI 面仍未实现，属范围决策项（见交付报告）。 |
| 2026-12-08 | **UI 与 E4 收口（E0 v1.4）**：①客户端面落地——Review Center 新增进度提案审核（accept/reject）、依赖提案审核（requiresResolve accept/discard）、历史补全扫描区（扫描→勾选→应用，来源/`inferred`/`uncertain` 徽章，coverage 声明）；Diagnostics 新增执行诊断卡（停滞信号/就绪队列=收工清单/待审积压，30s 轮询）；Workspace 新增执行事实创建卡（decision/environment）；新增 `charter/progressProposals` additive 读方法（strict view schema 不加字段，沿新方法先例）；中英 locales 全量成对。②E4 收口——delta deposit 前接**校准复用**（opt-in：`calibration.enabled` 时内部 performCalibration，accepted 段去重，失败整批回退 L1）与 **languageFollow 翻译**（客户端 pollDelta 传界面语言 target；翻译失败保留源文），E4 全项闭环。**明确推迟 0.4.x**：草案期候选边（依赖校准 prompt v3 扩展，涉及 prompt 版本升级与校准 A/B 重跑，独立立项）。 |
| 2026-12-08 | **二轮审查回修（E0 v1.5，与代码逐条对账）**：修正 v1.3/v1.4 中与实现不符的三处声明——历史扫描 dedupe 实为**候选级**（对模型输出按 accepted+pending+rejected 规范化键去重，coverage.deduped 计数；slice 级 dedupe 及其错位索引已移除）、pollDelta **现已**携带界面语言 target（跨语言翻译真实接通）、E4 "全项闭环"修正为"除候选边外闭环"。本轮新增：collectDelta 空契约门（bootstrap 域守卫）、delta 校准与历史扫描的 **consentVersion ≥ 披露版本**门（自动路径不静默弹出同意）、progressProposals **总长 64 硬上限**（防 v3 strict parse 自毁）、视图不再携带 progressProposals（strict wire 合同，改经 charter/progressProposals）、历史扫描改用无上限 user-message 读取器（扫描预算自治，公开 20 条调试面不变）、scanHistory 透传真实 peer actor（owner-only 实效）、applyHistoryScan 批次 provenance 改 `manual`（逐条 evidence 为权威 span，避免合成投影 integrity 失配）、delta 校准候选 evidence 使用 mergedFrom excerpt。**仍未实现（需范围决策）**：草案期候选边、关系维护诊断细化（边失效提示/覆盖度信号）、delta 手动采集入口与 degraded notice UI。 |
| 2026-12-08 | **三轮收口（E0 v1.6）**：①校准候选 evidence 真正接入 mergedFrom excerpt（v1.5 声明与代码不符，已修正）；②progressProposals 满载改为**裁剪最旧 settled 再纳入**（仅全 pending 时死锁，P2-2）；③历史扫描 user-message 读取包 try/catch（事件读取失败降级 degraded，P2-4）；④E1 诊断接入 `unprojectedDecisions`（Q1）；⑤UI——delta 手动采集入口 + degraded notice（Review Center）、facts 行编辑入口（openEditor）；⑥**正式范围变更（记录为 0.4.x 推迟）**：草案期候选边（实现需校准 prompt v3 升级并重跑 0.3.4 冻结的 A/B，属发布门禁层级）、E1 信号④正式折叠入信号②（收工清单=就绪队列诊断已实现）——范围/路线图文档同步。 |
| 2026-12-08 | **四轮收口（E0 v1.7）**：①facts 行补 TextEditor 内联编辑（P1-1，`openEditor`/item.edit 通道对 decision/environment 有效）；②E3 **边失效提示与关系覆盖度信号正式移至 0.4.x**（与候选边同批：共享依赖图候选泳道 UI 批次）——scope §1.4(d)/§5 E3 行、roadmap 同步，0.4.0 交付的运行时保障为 §6.4 规则 + 级联清除；③`unprojectedDecisions` 接入 executionDiagnostics wire 与 Diagnostics 卡（Q1）；④delta 手动采集入口与自动路径一致携带界面语言；⑤progress 满载裁剪定位为**有界队列语义**（最旧 settled 先出后纳入新提案；仅全 pending 死锁，受 pending 上限约束）；⑥delta degraded **恢复路径**：notice 重试按钮携带 `retry:true`（清退避窗口与次数上限后重试；自动轮询保持上限），`stop()` 清理 delta 轮询定时器（防重挂载孤儿定时器）。 |
| 2026-12-08 | **五轮收口（E0 v1.8）**：①E4 "Review Center 独立分组"措辞定案为**来源标记语义**（compaction-summary provenance chip + 批次区展示；独立 section 的增量价值不抵 UI 批次成本——历史补全扫描区仍是独立 section）——scope E4 行与 user-guide 同步；②执行诊断接入 `pendingBacklogOverdue`（待审积压"长期未审阅"独立提示，阈值 = stall.revisionThreshold）；③E0 头部版本号对齐 v1.8；④**有界队列语义确认**：progress 满载裁剪的 settled 提案**不设 tombstone、不可追溯**（有意取舍：进度提案是可再生的执行元数据，非契约正本；需要可追溯进度历史的场景应使用 deliverable.progress 变更记录），已同步用户指南。 |
| 2026-12-08 | **六轮收口（E0 v1.9）**：①compat matrix 回归修复——execution-source spec 补 gateway client mock（window 依赖致 0.1.7-rc.2/0.2.0-rc.1 失败），13 个声明版本全 PASS（实证重跑）；②**E2 范围变更**：facts evidence 的产品写入路径移至 0.4.x（候选携带 span 需扩展与冻结校准解析器共享的候选生成合同，与候选边同批）——schema/存储/fork/validity-stale 合同层已交付并测试，scope §1.3/§5 E2 行同步；③Review Center inactive/pending 列表四 kind 标签 + 归档条目 restore 按钮（facts 生命周期闭环）；④compatibility.md 记录 0.2.3-alpha.4 unsupported（Cordis peer 不兼容）。 |
| 2026-12-20 | **0.4.3 补丁线（E0 v1.10，方案 `docs/history/2026-12-20-charter-043-plan.zh.md`）**：R1 W6 生效层视觉修订（16px 节标题、14px 选中加粗 tab、工具卡 14/16px 与软边框、文档行去残余框、等宽字体通道、`.charter-warningline` 与 `:not([role="status"])` 诊断可见性修复）；R2 记忆提案通道——`charter_propose` 支持 decision/environment 事实提案（显式拒绝 `requires`、agent-tool provenance、接通 Review Center 待审列表与角标；带 span 的扫描 fact 候选留 0.5.0）；R3 关系维护诊断收口——`relationCoverage`（optional wire）+ `affectedRelations` 接入 Diagnostics（`.charter-execution__meta`）与 Change Set 面板（`D<n>` 显示与同批修复消退）；R4 文档同步。 |
