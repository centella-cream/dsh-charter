# `dsh-charter` 0.5.0 E0 详细设计（v1）

> **状态：** `Superseded` —— 后端 Schema v4 与迁移语义继续沿用，GUI 与项目记忆范围已被 [2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md) 扩展并替代。
> **版本范围：** `0.5.0` E0（事实记忆闭环与事实引导底座 + `recordSchemaVersion: 4`）。
> **基准：** 2026-12-21，`0.4.3` 已发布（SHA-256 `42ae0df7…`，17 个声明 DSH 版本 `0.1.7-rc.2` 至 `0.3.0-rc.4`，641 tests）；`docs/0.5.x-series-plan` 分支（`4993eda`）。
> **权威边界：** 系列总纲见 [charter-05x-series.zh.md](charter-05x-series.zh.md)；版本范围由 [version-roadmap.zh.md](version-roadmap.zh.md) 与 [charter-memory-050.zh.md](charter-memory-050.zh.md)（v3）决定；`0.4.0` 执行记忆与增量采集基线由 [charter-execution-e0-v1.zh.md](charter-execution-e0-v1.zh.md) 持有；proposal/依赖/prompt/迁移规则由 [charter-workspace-v2.zh.md](charter-workspace-v2.zh.md) §6/§7/§8/§10 持有。本文只做实现形状冻结，不放宽任何既有红线。
> **替代/被替代：** 无 / [2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md)。
> **专题范围：** Q1–Q8 与评审 9 项细化（#1–#9）的最终冻结决策、Record Schema v4 精确形状与迁移/围栏、链式 supersede 状态机、共享批执行底座与 `sourceQuote` 反查合同、对称 canonical 事实引导投影、Wire/Tool/配置面与迁移/测试 fixture 矩阵。

---

## 1. 冻结决策总表（Q1–Q8 + 评审细化 #1–#9）

| 编号 | 议题 | 冻结决策 | 代码落点 |
| --- | --- | --- | --- |
| **Q1** | 历史扫描消息角色面 | 扫描源扩展为有界只读 **`user` 消息 + 有界截断 `assistant` 文本块 + `compaction-summary`**（绝不把原始大型 `tool/result` 正文直接灌入抽取模型，防止 token 爆炸与噪声污染）；在 17 版 DSH 兼容读路径加 try/catch，若 `assistant/message` 结构不兼容则自动降级为 `user + summary` 并在扫描结果顶层 `degraded` 与 UI 披露文案如实声明（as-built 注：实为 `CharterHistoryScanResult.degraded`，`coverage` 含 `scannedMessages`/`scannedAssistantMessages?`/`scannedSummaries`/`truncated`/`deduped`）。 | `src/host/service.ts`（`historyScanSources` / `readSessionSourceSlices`）+ `locale/*.json` |
| **Q2 + #1** | `charter_propose` 来源引用 & `sourceQuote` 归一化 | 采用 **Host 侧 `sourceQuote` 反查**（零新增只读工具面、天然防伪造）。抽取共享纯函数 `normalizeEvidenceMatchText(raw)`：Unicode **NFC** 归一 → 统一换行（`\r\n`/`\r` → `\n`）→ 连续空白折叠为单空格 → 去除首尾空白与成对外围引号（`""`/`''`/`“”`/`「」`/`` `` ``）；设置最小有效长度下限（**≥ 12 个非空字符，或含 CJK 时 ≥ 6 个非空字符**），不足下限视为不合法引文、不附着 evidence。 | `src/core/evidence-match.ts`（纯函数）+ `src/host/tool.ts` + `src/host/service.ts` |
| **#2** | 反查与扫描的匹配池边界 | 统一事件切片投影器（`readSessionSourceSlices`），同时服务 `scanHistory`、`sourceQuote` 反查与 `evaluateEvidenceIntegrity`：**`user` 消息单条截断 8 KiB（8,192 字符）**、**`assistant` 文本块单条截断 4 KiB（4,096 字符）**、**`compaction-summary` 单份截断 4 KiB（4,096 字符）**，反查遍历窗口受 `maxMessages`（默认 200）与 `maxTotalBytes`（默认 256 KiB）有界约束；仅当归一化后**在匹配池内精确唯一命中 1 条事件**时附着 evidence，0 命中或多命中均诚实保留纯 `agent-tool` provenance（并在 tool 返回 `message` 附信息性说明）。 | `src/host/source-evidence.ts` + `src/host/service.ts` |
| **#3** | `excerpt` 派生与规范 `digest` | `excerpt` **必须取自匹配到的原始会话源文片段**（以命中位置为中心/起始截断至 ≤ 512 UTF-8 bytes，规范化换行去控制符），**严禁使用模型改写或输入的文本**；同步修复 `applyHistoryScan`（`service.ts:1925`）把临时 `clientRef`（`hs-0`）混入 `evidence.digest` 的旧缺陷——统一用 `canonicalEvidenceDigest({ kind, sessionId, seq, projectionVersion: 1, text })`（其中 `text` 为同源切片规范化文本）计算 `digest`，确保 `evaluateEvidenceIntegrity` 跨请求可复现 `intact` / `changed` / `unavailable`。 | `src/host/source-evidence.ts` + `src/host/validators.ts` + `src/host/service.ts` |
| **#4** | `deltaCollection` 双类候选配额 | 契约候选（`invariant`/`deliverable`/`objective`）与事实候选（`decision`/`environment`）采用**分桶配额，互不挤占**：保留现有 `deltaCollection.maxCandidates = 24` 专供契约候选，新增独立 `deltaCollection.extractFacts = true`（仅 pending-only，永不自动生效）与 `deltaCollection.maxFactCandidates = 6`（每份摘要至多产出 6 条 pending fact）；两类候选合并受既有 `maxPendingItems` 总背压上限约束（到顶整体退避不推进水印）。 | `src/host/service.ts` + `src/host/fact-extraction.ts` |
| **Q3 + #7** | 链式 supersede、purge 断链与 reject 清理 | 放宽 `item.supersede` 允许对已是替代品的 `current` 条目继续替换，**最大链深硬上限 8 跳**（超限抛 `INVALID_TRANSITION`）；`validateState` 放宽 `item.supersedes !== undefined` 的合法生命周期为 `current \| superseded \| archived`（允许中间节点处于 `superseded`、链头执行 `item.archive`/`item.restore`）；`item.purge` 清理链中节点时执行**双向安全重连**（`pred ↔ succ` 拼接；清最老尾节点时剥离后继 `supersedes`；**禁止**在未同批清理 `superseded` 前驱时单独 purge 已归档链头，防止产生无后继的孤立 `superseded` 节点）。`item.accept` 处理携带 `proposedSupersedes` 的 pending 事实条目时原子完成 `supersede` 并剥离字段；**`item.reject` 必须清除 `proposedSupersedes`**；`validateState` 强制禁止任何 `review !== 'pending'` 条目携带 `proposedSupersedes`；P1-6 逃生路径同步级联剥离指向离任条目的 `proposedSupersedes`。 | `src/core/commands.ts` + `src/core/state.ts` + `src/core/fork.ts` |
| **Q4 + #8** | 只读文件探针 `probe` 范围与持久化上限 | `0.5.0` 仅允许 `environment` 条目绑定 `probe?: ValidatorSpec`；在 v4 schema 中以**按 `kind` 严格 discriminated union**（`validatorSpecSchema`）冻结尺寸与内容上限：`path` 相对路径、非空、无 `\0`、不含 `..` 段、≤ 512 UTF-8 bytes；`expectedDigest` 仅限 `workspace.file-digest` 且严格匹配 `^sha256:[a-f0-9]{64}$`；`contains` 仅限 `workspace.file-contains` 且 1..512 UTF-8 bytes；严禁任意 shell/子进程。**仅支持用户手动触发**（复用既有 `owner`-only `charter/runValidators`，零新增 Remote 方法），失配写 `validity.state = 'invalid'`，不可读/超时/越界写 `'unknown'`，不混用 `'stale'`。 | `src/core/schemas.ts` + `src/core/commands.ts` + `src/host/validators.ts` |
| **Q5** | M0 渲染测试基建选型 | 采用 **`@testing-library/react` + `jsdom`**（纯 `devDependencies`，零生产依赖增加，替代已弃用的 `react-test-renderer`）；在 Vitest 中通过测试文件顶部 `// @vitest-environment jsdom` 按文件隔离，不影响现有 Node 侧测试与构建产物；配合真实 CSS cascade/可见性辅助断言（加载构建产物样式或 `getComputedStyle` 校验关键 `.charter-hint` / `role="status"` / Tab 面板可见性），并纳入 17 版 DSH 兼容矩阵验证。 | `package.json`（devDependencies）+ `test/client/*.spec.tsx` |
| **Q6** | M2 矛盾事实检测默认值与门槛 | 默认关闭（`factConsolidation.contradictionScanEnabled = false`）；仅当历史扫描或增量采集开启该开关时，将当前 standing `decision` 正文作为对照输入，产出带 `proposedSupersedes` 的待审候选（默认不勾选、Review Center 并排展示旧→新对比）；须在人工标注样本上证明查准率 **≥ 85%** 后方可在后续版本评审默认开启。 | `src/host/fact-extraction.ts` + `src/host/service.ts` |
| **Q7 + #5 + #6** | **对称 canonical 事实引导投影**与计数一致性（纠偏 #6） | **`decision`（`pinned > order`，上限 16）与 `environment`（仅 `pinned === true` 按 `order + id`，上限 `PROMPT_MAX_PINNED_ENVIRONMENTS = 6`）统一进入 canonical `renderCharterPrompt`**（显式采用**对称 canonical 投影**，拒绝“decision 进 canonical、environment 放 `promptText()` 装饰期”的非对称做法——确保 `item.pin` 纳入 `planChangeSet` prompt 字节预览并由 `assertStateQuota` 原子拒绝超限，绝不静默回退丢弃）。从 `prompt.ts` 抽离单一纯函数 `selectProjectedFacts(items)`，同时驱动 `renderCharterPrompt`、`unprojectedDecisionCount`、新增 `unprojectedPinnedEnvironmentCount` 与 Diagnostics 分组状态（`pinned` / `projected` / `capped` / `not-pinned`），彻底杜绝计数与投影集漂移。无 pin 时与 `0.4.x` 逐字节等价；`forkRecord` 继承 `pinned` 且保持 `promptText`/`promptDigest` 逐字节等价。 | `src/core/prompt.ts` + `src/core/dependencies.ts` + `src/core/render.ts` + `src/client/*` |
| **Q8** | `0.5.1`/`0.5.2` 运行态策略不入 Schema v4 | `0.5.1`（护栏暂停、尾锚计数）与 `0.5.2`（提前压缩冷却、advisory 静默）均属插件配置或会话运行态，**不写入 Schema v4**；`0.5.0` 为整个 `0.5.x` 唯一一次 Schema 升级。 | `src/core/schemas.ts`（保持契约正本纯粹） |
| **#9** | `applyHistoryScan` 批次 provenance 升级 | 在 v4 `proposalSourceSchema` 中新增专属变体 **`kind: 'history-scan'`**（`{ kind: 'history-scan', sessionId, sessionCreatedAt, scanRunId, throughSeq, at }`），取代 0.4.0 的 `manual` 过渡态；保留一次勾选混合消息与摘要时的**单次原子 Apply**，逐条权威 span 留在规范化 `evidence` 中由 `evaluateEvidenceIntegrity` 核验；Review Center 可清晰区分“历史深扫”与真实 `manual` 批次。 | `src/core/schemas.ts` + `src/core/source-registry.ts` + `src/host/service.ts` |

---

## 2. Record Schema v4 精确形状、Ops 与迁移围栏（冻结）

### 2.1 版本常量与严格隔离围栏
- `CHARTER_RECORD_SCHEMA_VERSION = 4 as const`。
- 冻结 `charterRecordV3Schema`（strict）与 `charterItemV3Schema`（strict），沿用 v2→v3 的隔离方式：v4 全部新增字段与 `history-scan` 批源均不进入 v3 strict schema，确保已发布的 `0.4.x` Host 打开 v4 记录时必然命中 `future-schema` 只读围栏（允许诊断与导出，禁止普通 edit、初始化与 restore 覆盖）。

### 2.2 新增/扩展 Schema 形状（全部严格 `.strict()`）

```ts
// 1. 持久化只读探针（仅 environment 条目允许，严禁 shell/可执行命令）
export const validatorSpecSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('workspace.path-exists'),
    path: workspaceRelativePathSchema, // 非空、无 '\0'、无绝对路径、无 '..' 段、≤ 512 UTF-8 bytes
  }).strict(),
  z.object({
    kind: z.literal('workspace.file-digest'),
    path: workspaceRelativePathSchema,
    expectedDigest: digestSchema, // ^sha256:[a-f0-9]{64}$
  }).strict(),
  z.object({
    kind: z.literal('workspace.file-contains'),
    path: workspaceRelativePathSchema,
    contains: z.string().min(1).refine(v => utf8Bytes(v) <= 512),
  }).strict(),
])

// 2. v4 事实条目扩展（全部可选，缺省 = 未使用）
export const decisionItemV4Schema = z.object({
  kind: z.literal('decision'),
  ...factItemBase,
  ...inferredField,
  pinned: z.literal(true).optional(),
  proposedSupersedes: identifierSchema.optional(), // 仅 review === 'pending' 合法
}).strict()

export const environmentItemV4Schema = z.object({
  kind: z.literal('environment'),
  ...factItemBase,
  ...inferredField,
  pinned: z.literal(true).optional(),
  probe: validatorSpecSchema.optional(),
  proposedSupersedes: identifierSchema.optional(), // 仅 review === 'pending' 合法
}).strict()

// 3. v4 proposalSourceSchema 新增变体（解决 #9）
const historyScanProposalSourceSchema = z.object({
  kind: z.literal('history-scan'),
  sessionId: z.string().min(1).max(256),
  sessionCreatedAt: z.number().int().nonnegative(),
  scanRunId: identifierSchema,
  throughSeq: z.number().int().nonnegative(),
  at: z.number().int().nonnegative(),
}).strict()
```

- `decisionInputSchema` 与 `environmentInputSchema` 同步扩展可选 `proposedSupersedes?: identifierSchema`（仅 `item.propose` 允许传入，`item.add`/`item.supersede` 显式拒绝携带 `proposedSupersedes`）。
- `invariant` 与 `deliverable` 条目不携带 `pinned`、`probe` 或 `proposedSupersedes`（v4 `charterItemSchema` 保持严格区分）。

### 2.3 新增/扩展 Ops 与授权矩阵

| Op | 入参形状 | 合法调用方 | 状态迁移与约束 |
| --- | --- | --- | --- |
| `item.pin`（新增） | `{ type: 'item.pin', itemId, pinned: boolean }` | `owner` / `user`（**严禁 `agent-tool`/`host`**） | 仅作用于 `kind ∈ {'decision','environment'}` 且 `review === 'accepted' && lifecycle === 'current'`；幂等检查（状态未变抛 `INVALID_TRANSITION`）；置顶后走 `buildSnapshotUnchecked` + `assertStateQuota`（超 `maxPromptBytes` 整批原子拒绝）。 |
| `item.probe.set`（新增） | `{ type: 'item.probe.set', itemId, probe: ValidatorSpec \| null }` | `owner` / `user`（**严禁 `agent-tool`/`host`**） | 仅作用于 `kind === 'environment'` 且 `review === 'accepted' && lifecycle === 'current'`；`probe === null` 清除绑定；若绑定变更且既有 `validity.state ∈ {'valid','invalid','unknown'}`，自动转 `stale`（对齐文本编辑失效规则）。 |
| `item.propose`（扩展） | `item.proposedSupersedes?: string` | `owner` / `user` / `host` / `agent-tool`（pending-only） | 仅当 `item.kind ∈ {'decision','environment'}` 时允许；目标必须为同 record、同 `kind` 的 `accepted + current` 条目（否则抛 `INVALID_CHANGE_SET`），且目标当前链深 `< 8`（超限统一抛 `INVALID_TRANSITION`，与 §1 Q3 一致）。 |
| `item.accept`（扩展） | `{ type: 'item.accept', itemId }` | `owner` / `user` | 若待审条目携带 `proposedSupersedes: targetId`：① 校验 `targetId` 仍为同 `kind` `accepted + current`（同批若两个 `item.accept` 争抢同一 `targetId`，第二个抛 `INVALID_CHANGE_SET` 整批回滚）且链深 `< 8`（超限抛 `INVALID_TRANSITION`）；② 将 `target` 转为 `lifecycle: 'superseded', supersededBy: item.id`，级联剥离其他条目指向 `target.id` 的 `proposedSupersedes`；③ 将 `item` 转为 `review: 'accepted', lifecycle: 'current', supersedes: target.id` 并清除 `proposedSupersedes`；产出 `item.accepted` + `item.superseded` changes。 |
| `item.reject`（扩展） | `{ type: 'item.reject', itemId }` | `owner` / `user` | 将 `review` 设为 `'rejected'`，同时**剥离自身的 `proposedSupersedes`**（解决 #7），并执行级联引用清理。 |
| `item.supersede`（扩展） | 沿用现有入参 | `owner` / `user` | 解除 `item.supersedes !== undefined` 深度-1 拒绝；改为检查前驱链深 `< 8`（`supersedeChainDepth(items, item.id) < 8`）；同 `kind`、无环约束不变；级联剥离其他条目指向 `item.id` 的 `proposedSupersedes` 与 `proposedRequires`。 |
| `item.archive`（扩展） | 沿用现有入参 | `owner` / `user` | 解除 `item.supersedes !== undefined` 阻断，允许归档链头（`accepted + current`），保留完整前驱链以支持后续 `item.restore`；同步级联剥离其他条目指向 `item.id` 的 `proposedSupersedes` 与 `proposedRequires`。 |
| `item.purge`（扩展） | 沿用现有入参 | `owner`（维持 owner-only） | 对 `purgeIds` 中每个条目：允许清理 `archived` / `superseded` / `rejected`；若被清理节点存在**未被同批清理的 `superseded` 前驱**但不存在**未被同批清理的后继**（即清理已归档链头却留下孤立 `superseded` 前驱），抛 `INVALID_TRANSITION` 拒绝；否则对每条幸存的 `(pred, succ)` 自动重连 `pred.supersededBy = succ.id` 与 `succ.supersedes = pred.id`（仅剩 `succ` 时移除 `succ.supersedes`）；清理全部 `proposedRequires` 与 `proposedSupersedes` 悬空引用。 |

### 2.4 惰性迁移与 Fork 语义
- **惰性迁移**：`migrateRecordV3ToV4` 仅重打 `recordSchemaVersion: 4`（v4 字段全部可选，零字段改写，`promptText` / `promptDigest` / `stateDigest` 逐字节不变）；组合只读投影支持 `v1 → v2 → v3 → v4`；只读打开零写入，首次 `0.5.0` 业务 mutation 单次 CAS 落盘 v4。
- **Fork（`src/core/fork.ts`）**：
  - `pinned` 与 `probe` 原样继承；
  - `proposedSupersedes` 随 item IDs 一起 remap（目标未入子集时剥离）；
  - `supersedes` / `supersededBy` 完整多跳链 remap；
  - `history-scan` 批次沿用既有 `fork` 批次包装规则保留血缘；
  - `validity` 仍全部重置为 `unassessed`，且 `buildSnapshotUnchecked` 校验子/父 `promptText` 与 `promptDigest` **逐字节一致**。

---

## 3. M1 实现合同：共享批执行底座、独立 Fact 解析器与 Evidence 验真

### 3.1 通用批执行底座抽取（零 0.3.4 回归）
- 新建 `src/host/llm-batch-runner.ts`，从 `src/host/draft-calibration.ts` 抽离泛型执行器：
  ```ts
  export interface BatchRunnerSpec<TItem, TPrepared, TParsed> {
    readonly buildPrepared: (selected: readonly TItem[], truncated: boolean) => TPrepared
    readonly toStreamOptions: (prepared: TPrepared, model: ResolvedModel, signal: AbortSignal) => GenerateOptions
    readonly parseResponse: (rawText: string, prepared: TPrepared) => TParsed
    readonly mergeResults: (left: TParsed, right: TParsed) => TParsed
    readonly emptyResult: () => TParsed
  }
  ```
- **拆批重试缺陷根治**：二分拆批重试时调用 `spec.buildPrepared(left/right, ...)`，彻底消除 `runCalibrationBatchResilient` 硬编码调用 `buildPreparedCalibrationRequest` 覆盖自定义 `historySystem` 的问题。
  > **As-built 附注（0.5.0 实现收口）：** 实际落地的 `BatchRunnerSpec<TItem, TPrepared, TParsed>` 接口收敛为 `{ errorPrefix, buildPrepared, parseResponse, truncatedOf? }`（见 `src/host/llm-batch-runner.ts`）：`stream` 选项组装内置于 `runOneLlmBatch`，二分拆批结果以结果数组返回并由各调用方在外层合并，功能与冻结目标（保留自定义 `system` 提示词、隔离校准解析器）完全一致。
- **0.3.4 冻结边界**：`src/host/draft-calibration.ts` 仅将底层执行委托给 `llm-batch-runner.ts`；`CALIBRATION_PROMPT_VERSION = 2`、系统提示词、`parseCalibrationResponse`、`filterContractDraftItems`、`filterCalibrationCandidates` **逐行保持不变**，全部 `0.3.4` fixture 零改动全绿。

### 3.2 独立 Fact 解析器（`src/host/fact-extraction.ts`）
- `FACT_EXTRACTION_PROMPT_VERSION = 1`；输入为 `SessionSourceSlice[]`（每片带稳定 `ref` 如 `m-12` / `a-15` / `s-40`、`kind`、`seq`、`text`）及可选对照段（当前 standing `decision`/`environment` 正文 + `id`，仅在矛盾检测开启时注入）。
- 严格 JSON 输出契约：
  ```ts
  interface ExtractedFactCandidate {
    kind: 'decision' | 'environment'
    text: string
    sourceRef: string           // 必须命中本批输入的切片 ref
    quote?: string              // 用于在源切片内定位 excerpt 原文
    supersedesId?: string       // 仅当 contradictionScanEnabled && 命中现有同 kind standing id 时采纳
  }
  ```
- **复用双通道**：
  1. **`scanHistory`（手动深扫）**：按请求扩展支持抽取 `invariant`/`deliverable`/`decision`/`environment` 四类候选（契约类与事实类清晰分段，审阅勾选后经 `applyHistoryScan` 以 `kind: 'history-scan'` 批源 + 规范 `evidence` 原子落入 Review Center）；
  2. **`deltaCollection`（压缩后自动增量采集）**：在既有契约抽取管线旁执行独立 fact 抽取（仅当 `deltaCollection.extractFacts === true` 且模型可用；失败或无模型时静默降级，**绝不影响契约增量采集主路径**），受 `maxFactCandidates = 6` 独立配额约束，经 L1 去重（accepted + pending + rejected）后同批 deposit 入 Review Center（`compaction-summary` 来源 + 规范 evidence）。

### 3.3 `sourceQuote` 反查与 `evaluateEvidenceIntegrity`（`src/host/source-evidence.ts`）
- **规范化函数（`src/core/evidence-match.ts`）**：
  - `normalizeEvidenceMatchText(text)`: NFC → 统一换行 → 折叠空白为单空格 → 去首尾空白与成对外围引号；
  - `isEligibleSourceQuote(normalized)`: ASCII 长度 ≥ 12 或含 CJK（`\p{Script=Han}`）且非空字符数 ≥ 6；上限 512 UTF-8 bytes（超长在 `charter_propose` 入参校验阶段截断或报错，冻结为**超过 512 字节直接拒收返回 `INVALID_ARGUMENT`**，保持工具参数严格）。
- **唯一命中算法**：
  1. 用 `readSessionSourceSlices(session)` 构建有界匹配池（user ≤ 8 KiB、assistant ≤ 4 KiB、summary ≤ 4 KiB，受 `maxMessages`/`maxTotalBytes` 限制）；
  2. 对每条切片计算 `normSlice = normalizeEvidenceMatchText(slice.text)`，检查 `normSlice.includes(normQuote)`；
  3. **仅当命中切片数 === 1** 时成功：在原始未折叠文本中定位匹配窗（规范化位置映射回原串偏移），截取 ≤ 512 UTF-8 bytes 的**会话原文**作为 `evidence.excerpt`，计算 `canonicalEvidenceDigest({ kind, sessionId, seq, projectionVersion: 1, text: slice.text })` 作为 `evidence.digest`；
  4. **命中 0 条或 ≥ 2 条**：不伪造任何 evidence，保留纯 `agent-tool` provenance，并在 `charter_propose` 返回 `message` 附信息提示（如 `sourceQuote did not uniquely match (matches=0|2); stored without span evidence`）。
- **`evaluateEvidenceIntegrity` 扩展（`src/host/validators.ts`）**：
  - 签名扩展为接受可选 `sourceLookup?: (kind: 'message' | 'compaction-summary', seq: number) => { text: string; sessionId: string } | undefined`（Host 在 `service.ts:3564` 复用单次 `readSessionSourceSlices` 索引表传入，O(1) 核验）：
    - `workspace-file`：维持现有逻辑不变；
    - `message` / `compaction-summary`：若 `evidence.sessionId !== currentSessionId` 或 `evidence.seq === undefined` 或在会话事件流中找不到对应 `seq`（例如已 fork 或历史不可读）→ 返回 `'unavailable'`；否则重算 `canonicalEvidenceDigest` 与 `evidence.digest` 比对 → 一致返回 `'intact'`，不一致返回 `'changed'`（兼容 0.4.0 旧版含 `hs-0` `clientRef` 的历史摘要证据：旧 digest 无法匹配新算法，如实返回 `'unavailable'` 或 `'changed'`，绝不伪造 `intact`）。

---

## 4. M3 确定性事实引导投影与 Diagnostics 规格（对称 Canonical 冻结）

### 4.1 单一真源选择器（`src/core/prompt.ts` 导出）
```ts
export const PROMPT_MAX_DECISIONS = 16
export const PROMPT_MAX_PINNED_ENVIRONMENTS = 6

export interface ProjectedFactsSelection {
  readonly projectedDecisions: readonly CharterItem[]      // pinned 优先（内部 order+id），其余 order+id 补足至 16
  readonly cappedDecisions: readonly CharterItem[]         // 超出 16 条的 standing decisions
  readonly projectedEnvironments: readonly CharterItem[]   // 仅 pinned === true 的 standing environments，按 order+id 至多 6
  readonly cappedPinnedEnvironments: readonly CharterItem[] // pinned 超出 6 条的 standing environments
  readonly unpinnedEnvironments: readonly CharterItem[]    // 未 pinned 的 standing environments（不进 prompt）
}

export function selectProjectedFacts(items: readonly PromptItem[]): ProjectedFactsSelection
```
- `unprojectedDecisionCount(items)`（`src/core/dependencies.ts`）直接返回 `selectProjectedFacts(items).cappedDecisions.length`，与 Diagnostics `"capped"` 列表 100% 同源（解决 #5）。
- `renderCharterPrompt` 调用同一 `selectProjectedFacts(items)`：
  - `decisionsField`：`projectedDecisions.length === 0 ? '' : ',"decisions":[...]'`；
  - `environmentField`：`projectedEnvironments.length === 0 ? '' : ',"environment":[...]'`（**位于 `decisions` 之后、`readyQueue` 之前**）；
  - 无 `pinned` `environment` 时 `"environment"` 字段完全省略，输出与 `0.4.x` 逐字节一致。

### 4.2 预算拒绝与 `item.pin` 上限规则
- 对 `environment` 执行 `item.pin { pinned: true }` 时：
  1. 若当前已置顶 standing `environment` 数量将超过 `PROMPT_MAX_PINNED_ENVIRONMENTS`（6 条），直接在 `applyOps` 中抛出 `QUOTA_EXCEEDED`（清晰提示“最多置顶 6 条环境事实，请先取消其他置顶”），避免出现“已置顶却静默没进 prompt”的困惑；
  2. 随后由 `buildSnapshotUnchecked` + `assertStateQuota` 统一校验 canonical `snapshot.promptText` 是否超过 `maxPromptBytes`，超限则原子拒绝整批 Change Set；
  3. 对 `decision` 执行 `item.pin { pinned: true }` 允许置顶至多 `PROMPT_MAX_DECISIONS`（16 条；第 17 条置顶同样抛 `QUOTA_EXCEEDED`），保证用户看到 `pinned` 徽章就 100% 确定该条目位于 standing prompt 中！

### 4.3 Diagnostics 执行记忆分组视图
- 在 Diagnostics 面板新增「执行记忆清单（Execution Memory）」卡片：
  - 按 `kind`（`decision` / `environment`）分栏；
  - 每条展示：`text`、投影状态标签（`pinned` / `projected` / `capped` / `not-pinned`）、`evidence` 完整性标签（`intact` / `changed` / `unavailable` / `none` + 可折叠来源 `#seq` 与原文摘录）、`validity` 标签（`valid` / `invalid` / `stale` / `attested` / `unassessed`）；
  - `environment` 若已绑定 `probe`，提供一键「运行环境探针」手动按钮（批量调用既有 `charter/runValidators`）。

---

## 5. Wire / Tool / 配置与披露汇总（冻结）

### 5.1 工具面变更（`src/host/tool.ts`）
- `charter_propose.items[]` 仅新增 1 个可选字段：
  - `sourceQuote?: string`（最大 512 UTF-8 bytes，仅 `kind ∈ {'decision','environment'}` 允许；对 `invariant`/`deliverable` 传入 `sourceQuote` 时显式拒绝并返回清晰错误，避免静默忽略）。
- `charter_propose` 暂不新增模型直接写 `proposedSupersedes` 入参（`proposedSupersedes` 在 0.5.0 由历史扫描/矛盾检测或用户审阅路径产出，保持工具面精简）。
- `charter_read` 零字段破坏；standing/all 视图对 `decision`/`environment` 条目如实透出 `pinned` 与 `probe`（只读）。

### 5.2 Remote 契约（零破坏性变更）
- **零新增独立 Remote 方法（保持接口精简）**：
  - 绑定探针执行：复用既有 `owner`-only `charter/runValidators`（客户端从权威 snapshot 读取 `environment.probe` 组装 `{ itemId, validator }` 发起手动运行，Host 侧复核 `owner` 权限与 `validatorSpecSchema`）；
  - `charter/scanHistory` 与 `charter/applyHistoryScan`：additive 扩展候选类型支持 `decision` / `environment` 及可选 `proposedSupersedes`（旧字段不变）；
  - `charter/executionDiagnostics`：additive 新增可选 `memorySummary?: { decisionsProjected, decisionsCapped, environmentsPinned, environmentsUnpinned, invalidProbes }`（旧客户端忽略未知字段）。

### 5.3 新增配置项

| 配置键 | 默认值 | 说明 |
| --- | --- | --- |
| `deltaCollection.extractFacts` | `true` | 压缩增量采集时同步复用独立 fact 解析器抽取待审 `decision`/`environment`（pending-only，模型不可用自动降级跳过） |
| `deltaCollection.maxFactCandidates` | `6` | 单份摘要增量采集的 fact 候选独立配额（不挤占 `maxCandidates = 24`） |
| `historyScan.includeAssistantText` | `true` | 历史深扫是否纳入有界截断（4 KiB）的 `assistant` 文本块（兼容降级为 user+summary，UI 披露数据范围） |
| `factConsolidation.contradictionScanEnabled` | `false` | 历史扫描/增量采集是否对照现有 standing `decision` 产出 `proposedSupersedes` 冲突替换建议（opt-in，达 85% 查准率门槛后另行评审） |

---

## 6. 迁移、测试与门禁 Fixture 计划（冻结）

| 类别 | 必测用例矩阵 |
| --- | --- |
| **M0 渲染与可见性** | jsdom + `@testing-library/react` 覆盖 Workspace（facts 创建/编辑/pin/probe 绑定与运行/归档）、Review Center（四 kind 待审 + evidence 徽章 + `proposedSupersedes` 旧→新并排审阅 + `history-scan` 批次来源标签）、Change Set（`item.pin` 字节增量预览与受影响边提示）、Diagnostics（记忆分组 + `capped` 状态 + `role="status"` 可见性回归）。 |
| **M1 批执行器 & Fact 抽取** | `0.3.4` 全部校准 golden fixture 零修改全绿；拆批重试保留自定义 `historySystem` 专项回归测试；`scanHistory` 与 `deltaCollection` 双通道分桶配额（24 契约 + 6 fact）与 backpressure 测试；`assistant` 不可读时自动降级 `user + summary` 测试。 |
| **M1 `sourceQuote` & Evidence** | 归一化边界（NFC、多空格、换行、外围引号、最小长度拒绝）；唯一命中（原文 `excerpt` ≤ 512B + 规范 `digest`）/ 0 命中 / 多命中降级；`evaluateEvidenceIntegrity` 覆盖 `message` / `compaction-summary` / `workspace-file` 的 `intact` / `changed` / `unavailable`；旧 0.4.0 `hs-0` 历史证据诚实降级不伪造 `intact`。 |
| **M2 链式 Supersede & Probe** | 2/3/8 跳链式 supersede 成功与第 9 跳拒绝；`item.archive`/`item.restore` 作用于链头；`item.purge` 清理尾节点、中间节点重连（`A ↔ C`）、孤立前驱拒绝、整链同批清理；`item.accept` 原子执行 `proposedSupersedes` 与同批争抢同一目标回滚；`item.reject` 清除 `proposedSupersedes`；目标离任时 P1-6 级联剥离；`validatorSpecSchema` 全部非法路径/digest/超长 `contains` 拒绝；探针运行 `valid`/`invalid`/`unknown` 与绑定修改触发 `stale`。 |
| **M3 事实引导投影** | `selectProjectedFacts` 与 `renderCharterPrompt`、`unprojectedDecisionCount`、Diagnostics 分组一致性；`decision` `pinned > order`（16 条）与 `environment` 仅 `pinned`（6 条）；第 7 条 env pin / 第 17 条 decision pin 与超 `maxPromptBytes` 原子拒绝；无 pin 与 `0.4.x` golden 逐字节等价；**`forkRecord` 含多跳链 + `pinned` + `probe` + `proposedSupersedes` 逐字节等价**。 |
| **Schema v4 迁移与围栏** | `v1/v2/v3 → v4` 只读投影零写入 + 首次 mutation 单 CAS 落盘；round-trip `stateDigest`/`promptDigest` 不变；`charterRecordV3Schema` strict 解析 v4（含 `pinned`/`probe`/`proposedSupersedes`/`history-scan`）必然触发 `future-schema` 只读围栏；v4 读未来 v5 触发围栏。 |

---

## 7. 明确不做（0.5.0 冻结边界）

- 不引入 `0.5.1` 静态系统协议、尾锚重注与防提前终止护栏（见 [2026-12-23-charter-guidance-051.zh.md](../history/2026-12-23-charter-guidance-051.zh.md)）；
- 不引入 `0.5.2` 自适应提前压缩触发与压力计量（见 [charter-compaction-052.zh.md](charter-compaction-052.zh.md)）；
- 不引入 `0.6.0` 跨会话模板/旧会话导入、草案期候选边或 E6 assessor；
- 不允许 `validity`/`attested` 影响 standing prompt 投影；
- 不新增独立 Remote 方法，不引入任意 shell/子进程探针，不做后台轮询或读路径隐式写库。
