# `dsh-charter` 0.4.0 完整契约功能升级方案（执行契约 · 执行记忆 · 压缩增量草案 · 历史补全 · 关系持续建设）

> **状态：** `Active —— 0.4.0 已于 2026-12-14 发布`。范围已冻结（2026-12-08 评审定稿）：用户决策
> 2026-11-24，2026-12-08 修订（压缩增量草案升为首要能力域，relation 域扩展为关系持续建设，
> 发布门禁 E1–E5）并经两轮评审收敛口径后定稿，见附录变更记录。
> **详细设计：** [charter-execution-e0-v1.zh.md](charter-execution-e0-v1.zh.md)（实现随其落地）。E1–E5 的代码与测试已落地并通过源码门禁（typecheck / Vitest /
> `npm run check` 含 build 与 smoke），candidate run `49225615419` 与 promotion run `49227037948` 已完成；
> 发布字节 SHA-256 `5f91344c…`，tag `v0.4.0` 指向 `2d02f9d`。已知推迟项（0.4.x，
> 2026-12-08 范围变更）：草案期候选边、关系维护诊断细化（边失效提示/覆盖度信号）、E1
> 信号④（正式折叠入信号②/收工清单诊断）、E2 facts evidence 的
> 产品写入路径——**0.4.3 已收口**：`charter_propose` 支持 decision/environment 事实提案
> （agent-tool provenance，pending-only），带消息 span 的扫描 fact 候选仍留 0.5.0；关系
> 维护诊断的边失效提示已随 0.4.3 交付（覆盖度信号同批），关系维护诊断推迟项**全部收口**。
> **版本范围：** `0.4.0`（完整契约功能升级）。与 0.3.4 草案校准补丁线
> （[charter-draft-calibration-v1.zh.md](charter-draft-calibration-v1.zh.md)）明确分层：
> 0.3.4 只提升草案质量与审阅效率；0.4.0 让契约**支撑执行并随会话演进持续增补**。
> **基准：** 2026-12-08，`main` @ `b8775af`；`0.3.5` 已发布（SHA-256 `b13f7c68…`）。
> **权威边界：** 版本范围由[版本路线](version-roadmap.zh.md)决定；proposal/依赖/validity 语义由
> [charter-workspace-v2.zh.md](charter-workspace-v2.zh.md) 决定（§6 关系规则、§7 proposal 时序、
> §8 prompt 投影、§10 迁移围栏）；prompt 投影规则由其 §8 决定；GUI 由
> [charter-gui-v1.zh.md](charter-gui-v1.zh.md) §4.9 冻结稿决定；草案抽取/语言归一/校准管线由
> [charter-draft-extraction-v1.zh.md](charter-draft-extraction-v1.zh.md) 与
> [charter-draft-calibration-v1.zh.md](charter-draft-calibration-v1.zh.md) 持有，0.4.0 只复用不重写。
> 本方案解除 0.2.0 的"不新增 decision/environment item kind"非目标——该解除已通过路线图
> §14.2.3 记录，属于有意识的版本级决策，不是漂移。
> **替代/被替代：** 无 / 无。
> **专题范围：** readiness 执行契约、停滞检测、执行记忆（record schema v3）、relation proposal
> 与关系持续建设、**压缩增量草案（每次压缩自动采集 + 增补已有契约）**、历史补全草案、
> 可选 LLM assessor。跨会话模板复用明确推迟（§2.3）。

## 0. 定位

0.3.x 解决了"契约被正确记录、草案可读"；但它有一条硬边界：草案只服务**空契约的首次初始化**
（客户端仅在 `objective === null && items.length === 0` 时请求草案，`src/client/draft-store.ts`
`ensureBootstrap`；Host 每次只取**最新一份**非空 compaction summary，
`src/core/structured-bootstrap.ts` `structuredFromEvents`）。之后的会话里：

1. 压缩会继续发生，新摘要沉淀的新约束**没有任何摄入路径**——旧约束随会话演进流失；
2. 一轮草案生效后，契约条目之间基本没有依赖结构，也没有后续维护——依赖图是静态的。

0.4.0 回答两个问题：**契约是否正在被执行**，以及**契约是否随会话演进持续增补**。核心转变：

1. 模型和用户随时能看到**现在该做什么**（ready queue），而不只是依赖拓扑；
2. 契约**停滞时会被发现**（确定性诊断），而不是靠人盯；
3. **每次压缩后，新摘要中的新增约束被自动采集为待审候选**，用户审阅后增补进已有契约
   （§1.5，首要能力域）——摘要外遗漏再由历史补全（§1.6）有界深扫兜底；
4. 执行过程中的**决策与环境事实可沉淀**（decision/environment + evidence），不再随压缩流失；
5. 依赖关系有**持续建设路径**：草案期关系候选、模型提案、既有条目的 pending relation、
   维护诊断（§1.4），依赖图随增补轮次生长，而不是一轮定终身；
6. 模型可以**提案**进度与依赖变化（永远由用户接受）。

这是模型可见能力 + record schema 的双重升级，因此是 minor 版本；0.3.4 的草案校准作为其
输入质量层继续存在，两者不混版。

## 1. 能力域与范围

### 1.1 执行契约 / readiness（模型可见）

- prompt 投影在现有 dependency-aware deliverable 结构上增加**派生执行状态**：
  `ready / waiting / blocked / done / conflict`（派生规则沿用 workspace-v2 §6.5 的
  prerequisite status × progress 分层，不新增持久字段；派生函数
  `src/core/dependencies.ts` `executionDisplay` 已实现，投影格式是 E0 工作）；`verified`
  作为 validity 维度的投影标注（是否进入 prompt 由 E0 决策，见 §4-Q2）。
- **ready queue**：prompt 与 UI 提供"当前可推进项"的显式有序列表（确定性排序：拓扑层 ×
  canonical order），替代模型自行从拓扑推断。
- **用户可写收工标准（declarative，非强制）**：用户可在契约中声明完成标准（如"所有 ready
  项 done 或 blocked 才可收工"），它作为**约束文本进入 prompt** + 插件提供确定性
  "收工清单"诊断（哪些 ready 项未完成）。**插件不拦截、不强制宿主/模型行为**——执行策略
  强制仍属宿主边界（延续路线图非目标）。
- prompt 变更遵守 workspace-v2 §8 全部规则：canonical JSON、确定性、字节预算、fork 等价、
  超限拒绝增长；readiness 投影是**模型可见变更**，必须过 §3 的执行类 A/B 门槛才可默认开启。

### 1.2 停滞检测（确定性优先）

确定性信号（仅用 record 内已有数据，v1 范围）：

- 连续 N 个 revision 无 progress/evidence/validity/条目变化（N 可配，默认 E0 冻结；信号④收工标准状态正式折叠入信号②/就绪队列诊断——2026-12-08 范围变更；
  **metadata-only 写入不计入**——扫描回执、水印推进等不产生业务 revision 的记录既不推进
  "最后变化 revision"，也不重置本信号；**自动 deposit 新增的 pending 条目同样不计入**——
  采集不是执行进展，持续压缩而无执行动作的会话不得因 deposit 逃过停滞检测，pending 积压
  由专门的"待审积压"信号覆盖）；
- ready queue 长期非空且无条目进入 done/blocked；
- evidence 绑定的输入 digest 全部 stale 且长期未重验；
- 用户声明的收工标准长期未满足但会话持续产生 revision；
- **待审候选积压**：增量草案/历史补全 deposit 的 pending 候选长期未审阅（信息性 notice，
  不催促、不自动降级）。

产出为 **Diagnostics 诊断 + 单条 notice + （可选）pending proposal 提示**，不自动改任何状态。
基于工作区文件变更类别（"只改 test/docs 没改 source"）的信号**不在 v1**：它需要工作区 diff
能力，先以注册 validator 探针评估可行性（§4-Q4），成熟前不进检测器。LLM judge 不在 v1
（见 §1.7 assessor，明确后置）。

### 1.3 执行记忆（record schema v3）

- 新 item kind：`decision`（已定决策 + 理由 + 时间/revision 锚点）与 `environment`
  （环境事实：版本、路径、账号约束等，绑定 evidence 与 validity/stale 规则）；
- **evidence 绑定**：v3 schema 对全部 kind 支持 evidence 字段（复用 v2
  `charterEvidenceSchema`：source ref + projectionVersion + digest + 有界 excerpt），
  应用/继承/fork/validity-stale 规则全部生效（存储与合同层已交付并测试）。**产品写入
  路径移至 0.4.x**（2026-12-08 范围变更）：为 fact 候选携带 source span 需要扩展候选
  生成合同（与冻结的校准解析器共享机制），与草案期候选边同批；0.4.0 的 facts 由用户
  依自身知识创建（无来源 span 可绑定），schema 层保持 evidence 能力以待 0.4.x 写入路径。
- **progress proposal**：模型可对既有 deliverable 提案 progress 变化（`charter_propose`
  扩展或新 op，E0 决策），落为 pending proposal，用户接受才写入；模型仍无直接写权限；
- **record schema v3**：新增 kind/字段对 v2 strict parser 不可读 ⇒ 正式
  `recordSchemaVersion: 3` + 迁移与围栏：
  - v2 → v3 惰性迁移：首次 0.4.0 业务 mutation 单 CAS 完成（沿用 v1→v2 模式）；
  - 0.3.x 打开 v3 记录触发既有 future-schema 只读围栏（可诊断导出，禁止覆盖写）；
  - 迁移 fixture 语料、prompt 渲染扩展、fork remap、archive/restore、exact-replay 全矩阵
    按 workspace-v2 §10.5/§10.6 同等规格执行；
  - **v3 持久形状清单（E0 冻结）**：decision/environment kind、`inferred` 来源标记（§1.6）、
    **压缩增量水印字段**（§1.5，有界标量，fork 语义见 Q9）、既有 deliverable 的 pending
    relation 形状（§1.4，优先评估复用 `proposedRequires` 既有字段 + 批次元数据，
    `src/core/schemas.ts` itemBase 已有该字段，避免新集合）；
  - **prompt 预算影响**：decision/environment 是否进入 standing prompt、以何优先级挤占
    预算，是 E0 的核心决策（§4-Q1），不允许"全部塞入"。

### 1.4 relation proposal 与关系持续建设（从 0.4.x 收回 0.4.0，扩展）

现状事实：一轮草案生效后，accepted 条目之间通常没有任何 `requires` 边——`charter_propose`
虽已支持 requires（`src/host/tool.ts`，指向**既有 active deliverable**），但既有条目本身
没有 pending relation 通道，草案候选也不携带依赖；依赖图因此是静态的。0.4.0 的关系持续
建设由四部分组成，全部遵守 workspace-v2 §6.4/§6.5 既有规则（端点必须是同一 record 的
deliverable、无环、canonical 顺序、接受时同一 Change Set 校验整图）：

- **(a) 既有条目的 pending relation proposal**：模型/用户对**既有 accepted deliverable**
  提案 `requires` 变化，落为 pending（v3 持久形状 E0 决策，见上）；用户接受时与依赖图校验
  （环/悬空/端点状态）在**同一 Change Set** 原子生效；拒绝进 tombstone 记录 disposition。
  当前 `deliverable.requires` op 只能直接写 accepted 条目（`src/core/commands.ts`），
  pending 通道是新增 op。
- **(b) 草案期关系候选（移至 0.4.x，2026-12-08 范围变更）**：候选边只来自校准层
  （需 prompt v3 扩展并重跑 0.3.4 冻结 A/B）、模型提案与用户手工；确定性抽取器**永不**
  从正文猜测依赖（红线继承）。0.4.0 不实现本项；模型提案（`charter_propose` requires）
  与用户手工通道已随 E3 落地。
- **(c) supersede 关系候选（条件项，E0 决策 Q13）**：压缩摘要是会话的"最新状态"，增量草案
  的校准层可产出"该候选取代既有条目 X"的 supersede 建议候选（`item.supersede` op 已存在，
  replacement 同 kind 约束不变）；默认不勾选，独立徽章，接受时与依赖边清理在同一
  Change Set（§6.4 规则 7–9）。若 E0 证明误报成本过高，推迟 0.4.x，不阻塞 0.4.0。
- **(d) 关系维护诊断（确定性）**：Change Set planner 的冲突提示沿用 0.2.2 已交付的
  `dependencyConflictDiff`（`src/core/dependencies.ts`）。**边失效提示与关系覆盖度信号移至
  0.4.x**（2026-12-08 范围变更，与候选边同批：二者共享依赖图候选泳道的 UI 批次）；
  0.4.0 交付的运行时保障是 §6.4 规则 + P1-6 级联清除（关系提案永不锁死生命周期操作）。
- `charter_propose` 工具面在 (a)(b) 基础上评估放宽"同一次调用内条目不可互引"的限制
  （core 已支持同批解析；工具面放宽是模型可见变更，进 §3 A/B，Q3/Q13 合并决策）。

### 1.5 压缩增量草案（首要能力域：每次压缩自动采集 + 增补已有契约）

> 用户决策（2026-12-08）：0.4.0 **必须**支持每次压缩触发后自动采集新增草案，并支持向
> 已有契约增补。本节是范围权威；E0（§4-Q9/Q10/Q11/Q12）冻结实现细节。

- **能力定义**：charter 非空后，会话每产生一份新的非空 compaction summary，插件**自动**
  对该摘要执行增量抽取，产出候选（objective/invariant/deliverable），以 pending proposal
  形式 deposit 进 Review Center（候选带 compaction-summary 来源标记；措辞定案 2026-12-08：
  标签语义，非独立 section）；用户审阅、可编辑、可增补依赖
  候选（§1.4(b)），接受后经标准 Change Set 写入已有契约。**自动的只是"采集与待审"，
  永不自动生效**：pending 不进 prompt（workspace-v2 §8.3）、模型无写权限、无自动 apply——
  全部红线不变。
- **代码可行性锚点**：全部事件（含历次 compaction/summary）经 `session.snapshotEvents()`
  可读（`src/host/session-events.ts`，Host 每次 bootstrap/草案请求都会全量重读；**该读取器
  自 DSH 0.2.1-rc.2 起标记 deprecated**，依赖已收敛在 `readSessionEvents` 单一边界，0.4.0
  需对其做兼容探针并保留回退，见 Q15）；结构化抽取 `structuredFromSummary` 是确定性纯函数
  （ref/lang/oversized/fold 稳定，extractorVersion 2）；proposalBatch 已有
  `compaction-summary` source（summarySeq/at/sessionId/digest）与 tombstone disposition
  （accepted/rejected/purged）（`src/core/schemas.ts`）；deposit 与 apply 都是既有原子
  Change Set 通道。**约束**：`proposalBatchSchema.source` 是单源对象（一次 apply 只接受一个
  batch），抽取 ref 是每份摘要内独立命名空间——**一摘要一批**（见下）可完全沿用 v2 形状，
  无需新存储正本；若 E0 选择合并批次，则需 v3 扩展 source 形状与 ref 命名空间，二者必择其一。
- **触发与水印**：
  - 触发观测点是 E0 决策（Q10）：Host 侧在事件流上检测 `summarySeq` 增长自动执行，或
    Host 暴露最新 summarySeq（additive view/watch 字段）由客户端触发采集请求。两者都必须
    满足：只在 Session live 且 record 可写时执行；单飞（同 Session 同时只有一个采集运行）；
    Host 重启/断连恢复后按水印补采，不重复 deposit。
  - **水印**：record 内持久"已采集到的最大 summarySeq"（v3 字段，见 §1.3）。只抽取
    `summarySeq > 水印` 的摘要；多份新摘要**按序逐份采集**，**每份摘要一个 proposalBatch、
    一次 deposit Change Set**（保持单源形状、ref 命名空间与 evidence 归属逐份可溯；
    合并批次方案需 v3 形状扩展，E0 统一定案，倾向一摘要一批）。
  - **空结果的落地路径**：`applyOps` 拒绝 0 个 op，且空 revision 会污染停滞信号与
    `charter_read` 返回的 revision——因此"零新候选也推进水印"**不能**用业务 Change Set 承载。
    方向（E0 冻结，Q9）：水印推进走**有界扫描回执**（metadata-only record 写入，沿用
    maintenance receipt 先例：不动 business revision、不进 view、不计入停滞统计），
    或空批次仅登记待推进、由下一次 deposit 顺带推进； deposit 失败不推进，下次重试。
- **采集管线（分层复用，不新增模型调用面）**：
  - **L0/L1 确定性抽取（本层零模型调用）**：`structuredFromSummary` 抽取 +
    `filterContractDraftItems` 契约性过滤（`src/host/draft-calibration.ts`，纯本地）+
    跨契约去重（见下）。抽取层本身在任何配置下都不发模型请求；整条管线的模型调用只来自
    下面两层的既有开关。
  - **语言归一（沿用 0.3.3 开关，决策 2026-12-08：沿用现状默认开）**：`languageFollow`
    默认开启（`DEFAULT_CHARTER_CONFIG.languageFollow = true`），仅在草案语言与目标语言
    **不一致**时触发后台翻译（`ctx.get('llm')`，两段式、缓存、pristine 守卫全部复用）；
    同语言会话零模型调用，跨语言会话默认会有翻译调用（可关）。README/披露文本必须写明
    "自动采集会按 languageFollow 现状默认触发跨语言翻译"与关闭方法。
  - **校准（沿用 0.3.4 开关，opt-in + consentVersion）**：开启时增量草案经
    `calibrateBootstrap` 同款管线（Host 纯本地 planner、每批 one-shot、拆批重试、跨批
    归并、覆盖账本）。**校准 prompt 已内置对当前 accepted 契约的去重段**（accepted 段
    始终注入，"ACCEPTED CHARTER (dedupe against these)"；`hasObjective` 独立决定是否允许
    objective 候选，二者不是互斥关系，`src/host/draft-calibration.ts`），增量场景直接
    受益，不需要新 prompt 语义。
  - 抽取器版本升级（extractorVersion > 2）必须保持对旧水印记录的采集确定性，或显式
    声明重新采集语义（E0 冻结）。
- **去重（三层，全部确定性可解释）**：
  1. 抽取内折叠：`normalizeForDedupe`/前缀包含折叠（0.3.3 既有）；
  2. **跨契约去重（新增，确定性）**：候选与当前 accepted + pending 条目做规范化键全等/
     前缀包含比对（复用折叠键函数），命中者不 deposit，进覆盖账本（deduped 计数）；
  3. 语义级去重：仅校准层（opt-in）承担， prompt 内对 accepted 段比对。
  - **拒绝重现抑制（Q11）**：被拒候选的规范化键在本 Session 内抑制重现（持久化形状
    E0 决策：优先复用 proposalBatch tombstone + 采集账本，不新增正文 digest 集合）；
    新摘要用不同措辞重述同一约束时允许再次出现（带"历史相似候选曾被拒绝"提示，不静默）。
- **objective 候选走 proposal 语义**：增量草案的 objective 候选一律 deposit 为
  `objective.propose`（pending objective proposal，既有机制）；接受时若已有 objective 则
  为 redirect 并强制填写 reason（core 既有校验），永不直接 initialize/redirect。
  已有 objective 时是否仍产出 objective 候选由 `hasObjective` 既有过滤决定
  （Host 组装输入前过滤 + 归并校验双保险，0.3.4 §6.6 同款）。
- **审阅与 apply 合同**：
  - deposit = 一个 durable Change Set：`item.propose` ops + proposalBatch
    （source=compaction-summary，含被去重/被排除候选的 tombstone 或账本摘要）+
    Host trusted-attachment 附着 evidence（`evidenceByClientRef`，
    `src/core/commands.ts` `ApplyOpsInput.hostAttachments`，evidence
    kind=compaction-summary + summarySeq + digest + 有界 excerpt；通道与 0.3.4 相同，
    扩展到新 deposit 方法）；
  - Review Center 待审列表（来源标记），默认不勾选，`uncertain` 默认不勾选；单次 deposit 候选数/
    字节上限进配置（默认值 E0 冻结；受 `maxPendingItems`/`maxProposalBatches` 既有上限
    约束，`src/core/limits.ts`）；
  - 接受 = 用户在审阅后提交的标准 Change Set（可编辑文本、可增删、可增补依赖候选），
    全部 workspace-v2 §6.4/§8 规则适用；**超 prompt/record 预算整批拒绝**（§8.5），
    UI 在审阅期显示预算预估，避免"审阅完才发现超限"；
  - rejected/过期候选的 record 占用与清理路径（批量审阅已有；是否提供"清除全部已拒增量
    候选"入口）是 E0 决策（Q10）。
- **开关、失败与披露**：
  - `deltaCollection.enabled`（profile 级配置，绝不进 record）总开关，**默认开**（用户
    决策：自动采集是首要能力）；关闭后回退纯手动（保留手动"采集增量草案"入口）。
  - 后台采集失败：静默重试有界次数（退避），仍失败则停止并出**单条** notice + 诊断可见
    （失败原因、跳过的 summarySeq 区间）；不弹窗轰炸，不阻塞正常编辑。
  - 无遥测；采集只读当前 Session 事件；候选正文在用户接受前不离开本机（翻译/校准调用
    按既有披露与开关）。
- **存量衔接（Q12，已决策 2026-12-08）**：0.4.0 升级时已由 0.3.x 初始化的 charter 没有
  水印——首次增量采集以"当前最新一份摘要"为起点，**水印之前的存量摘要不自动回填**；
  旧摘要与其涵盖而未入约的内容由 §1.6 手动深扫覆盖（含显式"采集全部历史摘要"入口），
  UI 在 notice 说明该边界。首次 bootstrap apply（0.4.0 起）将所采 summarySeq 写为初始
  水印。L1 跨契约去重兜底存量 charter 的重复内容。

### 1.6 历史补全草案（手动深扫，与增量草案互补）

> 定位：增量草案（§1.5）只覆盖"水印之后的新摘要"；历史补全是**手动触发的兜底深扫**，
> 覆盖三类增量路径不触及的内容：① 从未进入任何 compaction summary 的摘要外遗漏；
> ② 早于首个摘要的会话内容；③ **水印之前的存量摘要**（0.3.x 升级遗留、或因拒绝/跳过
> 未入约的旧摘要——决策 2026-12-08：这部分不自动回填，只经本入口手动采集）。
> 与 0.3.4 校准严格分离（校准只能基于 compaction summary；本能力是独立的增量入口，
> 不得绕过空契约门禁复用 `applyBootstrap`）。

- 有界读取当前会话历史，产出带 **source span（seq/角色/引用片段）+ `inferred` 标记**的
  候选约束/交付物；候选在扫描区（独立 section）内审阅，默认不勾选；应用后进入待审列表
  （message 来源标记 + `inferred` 徽章）；
  接受后 provenance 记 `message` 来源 + `inferred` 标记（v3 schema 承载）。存量摘要回扫
  产出的候选 provenance 仍是 `compaction-summary`（不带 `inferred`）——两类候选在分组内
  可区分，扫描源在候选上可溯。
- **读路径前提（Q14，E0 必须先探针后决策）**：
  - 现有 message 候选面只有 `role: 'user'`（`src/host/types.ts` `CharterMessageCandidate`）；
    assistant/tool 角色的约束内容不在候选面内。覆盖它们需要扩展 Host 投影（wire/授权/
    字节上限变更），或明确接受 user-only 范围并在 UI 声明。不得默认假设基建已覆盖。
  - 压缩后被 shadow 的历史消息是否仍可经 `queryMessages` 读取、digest 是否稳定，无既有
    合同；若不可读，该能力的实际覆盖窗口是"压缩点之后"，UI/文档必须如实声明。
  - 扫描源（原始消息 / compaction summary 事件 / 两者）在 E0 决策；summary 事件持久可读
    是已验证事实（§1.5 锚点），消息可读性不是。**存量摘要回扫（③）以 summary 事件为源，
    是本能力的必选源**（不依赖消息可读性探针的结论），复用 E4 管线，随 E5 交付。
- **重复扫描合同**：对已有 accepted 条目与历次扫描产出的去重、被拒候选的抑制、重跑时
  分组替换/追加语义与 scanRun 生命周期（对标 0.3.4 `calibrationRunId`），E0 冻结。
- **`inferred` 语义**：候选文本是模型推断，evidence digest 绑定引用片段而非条目主张；
  来源丢失/digest 不匹配对 inferred 条目的诊断语义（workspace-v2 §7.5 的
  intact/missing/mismatch 不直接适用）、`inferred` 是否影响 prompt 投影与审阅默认值，
  E0 冻结。
- **apply 合同**：与 §1.5 同通道——`item.propose` + Host trusted-attachment
  （evidence kind=message + seq + selection digest + 有界 excerpt，
  `charterEvidenceSchema` 已支持该 kind）；review 期 diff 展示"片段 → 推断"。
- 预算与隐私：单次扫描的消息数/字节上限、只读当前 Session、扫描不进入 prompt、
  结果不自动生效——沿用 0.3.4 校准的调用合同模式（批拆分、单批超时、并发上限、
  opt-in + consentVersion、失败整批降级）。校准层（若开启）可对历史补全候选做聚合/
  语言归一，管线组合在 E0 画出（`calibrateBootstrap` 是 bootstrap-bound wire，需要
  新方法或参数化，不得混用 bootstrap 命名空间）。

### 1.7 可选 LLM assessor（后置，非优先项）

- 只读评估"语义上是否完成/停滞"，输出 proposal/diagnostic，**永不写入契约**；
- 仅在 §1.2 确定性检测上线并证明不足后立项（与 `charter.diagnostics` 同样的条件式立项）；
- 复用 0.3.4 的 opt-in/consent/预算/降级全套合同。

## 2. 非目标与推迟项

### 2.1 非目标（继承 + 新增）

- 不做通用记忆/知识库/跨项目画像；不做任意关系图（关系类型仍封闭枚举）；
- 插件不强制执行策略、不拦截宿主/模型行为（收工标准是声明性的）；
- 模型永不直接写契约（progress/relation proposal、增量草案、历史补全全部需用户接受）；
- **增量草案永不自动生效、永不自动 apply、pending 候选永不进入 prompt**；
- **确定性抽取器永不从正文猜测依赖关系**（继承 §10.2 红线；关系候选只来自 §1.4(b) 三源）；
- 不做遥测/上传；停滞与执行诊断全部本地派生；
- 不跨 Session 读取历史（当前 Session 之外的来源不可达时如实显示 unavailable，
  不伪造）；压缩链上游旧 Session 的内容不在 0.4.0 覆盖范围（已知限制，UI 声明）。

### 2.2 与 0.3.4 的分界（防混版）

| 主题 | 0.3.4 | 0.4.0 |
| --- | --- | --- |
| 草案语言/聚合/可读性 | ✓（校准） | 不重复建设，直接复用 |
| 首次初始化草案（空契约） | ✓（bootstrap+校准） | 不改语义，保持 0.3.x |
| 压缩增量草案（自动采集+增补） | ✗（明确非目标：校准绑定 bootstrap） | ✓（首要能力域） |
| 历史补全草案 | ✗（明确非目标） | ✓（手动深扫） |
| readiness/ready queue | ✗ | ✓ |
| 停滞检测 | ✗ | ✓（确定性 v1） |
| decision/environment/evidence | ✗ | ✓（schema v3） |
| relation proposal 与关系持续建设 | ✗ | ✓ |
| assessor | ✗ | 条件立项，后置 |

### 2.3 明确推迟

- **跨会话复用**：若做，形态是"模板导出/导入 + 来源绑定"（导出为显式用户动作、导入产生
  带 provenance 的 pending 候选），**不是记忆存储**；排 0.4.x 或更后，不进 0.4.0。
- 工作区变更类别信号（§1.2）待 validator 探针结论。
- `appliesTo`/Focus 投影实验不在 0.4.0（workspace-v2 §6.6/§9 保持实验态）。

## 3. 验收与 A/B（执行类指标）

0.4.0 的 A/B 与 0.3.4 的文本质量 A/B **严格分离**，新增执行类指标（全部本地采集、
预注册门槛、盲评/对照会话设计在 E0 冻结）：

- **ready queue drain**：ready 项从出现到完成/阻塞的中位轮次与修订数；
- **evidence coverage**：accepted 条目中带有效（非 stale）evidence 的比例；
- **提前收工率**：会话结束时仍存在未处理 ready 项的比例（对照声明的收工标准）；
- **返工率**：supersede/redirect/重新打开的条目比例；
- **增量草案管道质量**：deposit→审阅转化率、候选编辑率（误报代理）、被拒候选重现率、
  去重账本命中率；
- **关系建设指标**：accept 时带 ≥1 条候选依赖/后续补建依赖的条目比例、pending relation
  接受/拒绝比（信息性，不设为门槛）；
- 停滞检测的查准/查全（对人工标注的停滞会话样本）。

模型可见变更（readiness 投影、relation/progress 工具面扩展）默认**灰度/可关**，A/B 不达标
时不宣称执行表现改善并保持关闭——沿用 0.3.4 的"不达标 ⇒ 默认关 + 不宣称"纪律。
增量草案采集本身**不是**模型可见变更（deposit 不进 prompt；用户接受才改变 prompt，与普通
编辑同性质），不设 A/B 门槛，但管道质量指标进验收记录。

发布门禁：**E1–E5 全部完成并通过各自退出条件（完整 0.4.0，不拆版；用户决策 2026-12-08
由 E1–E4 扩为 E1–E5）**、v2→v3 迁移语料 + downgrade 围栏 round-trip（0.3.x 读 v3 只读
隔离、字节不变）、当前全部已声明版本兼容矩阵（现为 15 个，含 DSH `0.3.0-rc.1`/`0.3.0-rc.2`）+ 当前未跟踪 DSH 版本探针
（npm `latest`/`next`，通过后再入声明）、exact artifact 全套、prompt 确定性/fork 等价/字节预算
fixture、执行类 A/B 预注册执行记录、增量草案隐私/预算/失败矩阵门禁（§1.5）。

## 4. 开放问题（E0 详细设计必须逐项冻结）

| # | 问题 | 约束/倾向 |
| --- | --- | --- |
| Q1 | decision/environment 是否进入 standing prompt、预算优先级 | 默认倾向：decision 进（有界条数），environment 仅 stale 警告进；预算超限拒绝增长 |
| Q2 | `verified`/validity 是否投影进 prompt | 倾向不投影（v2 既定：validity metadata 不进 standing prompt），除非 A/B 证明收益 |
| Q3 | progress proposal 的 op 形状与工具面；`charter_propose` 同批互引是否放宽 | 复用 `charter_propose` 扩展 vs 新 op；防伪造（Host-only provenance）不变；放宽属模型可见变更，进 A/B |
| Q4 | 工作区变更类别信号的 validator 探针 | 先探针后决策；v1 停滞检测不依赖它 |
| Q5 | 停滞阈值 N 与冷却；信号计数明确排除自动 deposit 的新增 pending（采集不是执行进展） | 可配置；默认值由真实会话语料校准；pending 积压只由"待审积压"信号覆盖 |
| Q6 | v3 迁移窗口与 0.3.x 围栏文案 | 沿用 v1→v2 惰性迁移 + future-schema fence 模式 |
| Q7 | 历史补全的扫描预算与触发方式 | 手动触发优先；seq/字节上限进配置 |
| Q8 | readiness 投影的 prompt 格式变更版本化 | renderer version 升级 + 无依赖时字节回退等价策略是否保留 |
| Q9 | 增量水印的 v3 持久形状、fork/remap 与降级语义；**空批次水印推进的写入路径**（metadata-only 扫描回执 vs 并入下一次 deposit） | 标量水印优先；fork 后水印指向父 Session 事件流时的语义必须显式定义（含"沿用/重置/禁用增量"三选）；回执写入不得动 business revision、不进 view、不计入停滞统计（`applyOps` 拒绝 0 op，空业务 revision 不可用） |
| Q10 | 增量采集触发点（Host 事件流 vs 客户端经 view 触发）、单飞/退避/失败 notice、deposit 与已拒候选的 record 预算与清理入口、**backpressure**（`maxPendingItems`/`maxProposalBatches` 到顶后的行为） | Host 自动倾向：断连恢复补采更可靠；notice 永远单条；清理入口不得自动 purge（purge 仍 owner-only 用户动作）；到顶时**暂停采集 + 单条 notice、不推进水印**（防丢候选），待用户清理后自动恢复 |
| Q11 | 拒绝重现抑制的持久形状 | 优先 proposalBatch tombstone + 采集账本；不新增正文 digest 集合；措辞变化允许重现 + 提示 |
| Q12 | 存量 charter（0.3.x 初始化）的水印初始化与首次增量范围 | **已决策（2026-12-08）**：首采从最新一份摘要开始，水印前存量摘要不自动回填，由 §1.6 手动深扫（含"采集全部历史摘要"入口）覆盖；notice 说明边界 |
| Q13 | pending relation op 形状；supersede 候选是否进 0.4.0 | 优先评估复用 item `proposedRequires` 字段 + 批次元数据；supersede 候选默认不勾选、误报超阈值则推迟 0.4.x |
| Q14 | 历史补全读路径：压缩后消息可读性探针、角色面（user-only vs 扩展）、扫描源（messages/summaries） | 探针先行；不可读则如实声明覆盖窗口；summary 事件可读性已验证；**存量摘要回扫（§1.6 ③）以 summary 事件为必选源** |
| Q15 | `snapshotEvents()` deprecated 读取器的兼容探针与回退 | 该 API 自 DSH 0.2.1-rc.2 起 deprecated（依赖已收敛在 `readSessionEvents` 单一边界）；E0 探针其在支持矩阵各版本上的可用性，保留稳定回退；DSH 提供非 deprecated 公开读取器时单文件迁移 |

## 5. 实施阶段（提案，E0 后细化）

| 阶段 | 内容 | 退出条件 |
| --- | --- | --- |
| E0 详细设计（先行） | schema v3 ADR（含水印/`inferred`/pending relation 形状）、prompt 投影规格、迁移/围栏 fixture 计划、Q1–Q15 决策、A/B 协议预注册、增量/历史补全管线组合图 | 设计评审通过；路线图/权威文档同步修订 |
| E1 readiness + 停滞检测 v1 | 派生状态、ready queue、收工标准声明与清单诊断、停滞检测（record 内信号 + 待审积压 notice；metadata-only 回执不计入信号） | 派生规则表驱动测试；prompt 预算/确定性门禁；UI 落地 |
| E2 执行记忆 schema v3 | schema v3（decision/environment、`inferred`、水印、pending relation 形状）、迁移/围栏、decision/environment CRUD 与 evidence 合同（schema/存储层；产品写入路径移至 0.4.x）、progress proposal | v2↔v3 round-trip 全矩阵；downgrade 围栏验证 |
| E3 relation proposal 与关系持续建设（工具面先行） | pending relation op、`charter_propose` 工具面扩展、生命周期级联清除（P1-6） | 依赖图/Change Set 既有全量测试零回归 + 新增矩阵；模型可见工具面变更过 §3 A/B 门禁（边失效提示/覆盖度信号移至 0.4.x，2026-12-08 范围变更） |
| E4 压缩增量草案 | 水印与空批次回执、触发/单飞/退避、deposit 合同（一摘要一批 + attachment）、跨契约去重、Review Center 来源标记（compaction-summary provenance chip + 批次区；措辞 2026-12-08 定案：标签语义，非独立 section）、手动采集/降级 notice、开关/披露、增量校准复用与语言归一、`snapshotEvents` 探针结论落地（Q15） | 隐私/预算/失败矩阵门禁；水印幂等（重复触发零重复 deposit）；0.3.x 存量 charter 首采行为验收；同语言默认零模型调用验证 + 跨语言默认翻译受 `languageFollow` 开关与披露验证；**README/用户指南更新落地**（"历史草案仅在空契约出现"与"重新检查"入口语义改写、自动采集 + 跨语言翻译披露、`deltaCollection` 开关文档） |
| E5 历史补全 | 读路径探针结论落地、有界扫描（含存量摘要回扫入口）、source span、`inferred` 候选流、重跑幂等合同 | 隐私/预算门禁；Q14 决策落实验收；扫描区审阅与待审来源标记验收；**README/用户指南的历史补全与存量回扫章节更新** |
| E6（条件） | assessor 立项评估 | 仅当 §1.2 证明不足 |

依赖关系：E4 依赖 E2（水印字段）与 E1（停滞检测共享待审积压信号）；E5 依赖 E2（`inferred`
标记）；E3 可与 E1 并行先行（纯 op/工具面/诊断）。**草案期候选边已随 2026-12-08 范围变更
整体移至 0.4.x**，不在 E4/E5 交付内。单分支或按阶段分分支由 E0 决定；每阶段独立验收、
`npm run check` 全绿才推进。

**完整 0.4.0（用户决策 2026-11-24；2026-12-08 扩围）：E1–E5 全部是 0.4.0 发布门禁，不设
任何拆版回退**——任一阶段未达标即推迟整个 0.4.0，不允许以部分能力先行发布。E6（assessor）
为条件立项，不属于发布门禁。

## 附录：变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-24 | 创建（Proposed）：0.4.0 由"草案校准主线"重新定位为"完整契约功能升级"（用户决策）；校准降级为 0.3.4 补丁线；本文收录 readiness/停滞检测/执行记忆(schema v3)/relation proposal/历史补全/条件式 assessor 六域，推迟跨会话模板；E0 详细设计与 Q1–Q8 为开工前置。 |
| 2026-11-24 | **完整 0.4.0（用户决策）**：删除 E1-only 拆版回退——E1–E4 全部为 0.4.0 发布门禁，任一阶段未达标即推迟整个版本；E5 维持条件立项。§3 发布门禁与 §5 阶段说明同步。 |
| 2026-12-08 | **压缩增量草案升级为首要能力域（用户决策）**：新增 §1.5——每次压缩自动采集新增草案（水印增量、默认零模型调用、deposit 进 Review Center、标准 Change Set 增补已有契约、objective 走 proposal、永不自动生效）；原"历史补全草案"改为互补的手动深扫（§1.6），吸收评审结论（读路径前提探针、重跑幂等合同、`inferred` 语义、apply/attachment 合同）。**relation 域扩展为关系持续建设**（§1.4）：既有条目 pending relation、草案期关系候选（确定性抽取禁止猜依赖写入非目标）、supersede 候选（条件项）、关系维护诊断。**schema v3 持久形状清单**纳入水印/`inferred`/pending relation。停滞检测新增待审积压信号；A/B 新增增量管道与关系建设指标；发布门禁由 E1–E4 扩为 **E1–E5**；开放问题扩为 Q1–Q14；实施阶段重排（E4=增量草案、E5=历史补全）。基准更新至 `main` @ `b8775af`（0.3.5 已发布）。*注：本条的"默认零模型调用""Q1–Q14"表述已被下条 v2 修订取代，按变更记录惯例原文保留。* |
| 2026-12-08 | **评审修订（v2）**：①修正"默认零模型调用"表述——抽取层零调用；`languageFollow` 现状默认开，跨语言会话的自动采集默认触发后台翻译（用户决策：沿用该默认；披露同步）。②存量覆盖对齐（用户决策：首采只从最新摘要开始）——§1.6 定位扩为三类（摘要外遗漏/首摘要之前/水印前存量摘要），存量摘要回扫以 summary 事件为必选源，Q12 记录决策。③采集批次改为**一摘要一批**（`proposalBatchSchema.source` 单源形状、ref 每摘要独立命名空间、evidence 归属逐份可溯；合并批次需 v3 形状扩展，E0 二选一并记倾向）。④空批次水印推进定义落地方向：有界扫描回执（metadata-only，不动 business revision、不计入停滞信号），并入 Q9；§1.2 增加 metadata-only 不计入注记。⑤`snapshotEvents()` deprecated 事实入文 + 新增 Q15 兼容探针。⑥E3 收窄为工具面先行，草案期候选边移入 E4/E5，依赖注记同步。⑦Q10 增加 backpressure（到顶暂停采集、不推进水印、不自动 purge）。⑧E4 退出条件改为"同语言零调用 + 跨语言受开关验证"；兼容矩阵写实数 13。⑨同步 docs/README(.zh)、user-guide(.zh) 过时表述与路线图错位段落。**确认决策（2026-12-08）**：增量采集默认开启并沿用 `languageFollow` 默认；存量首采从最新摘要开始；E1–E5 全门禁不拆版维持。开放问题 Q1–Q15。 |
| 2026-12-08 | **评审定稿（v3，范围冻结）**：①路线图 §14.2.3 残留的"默认路径零模型调用"改为"抽取层零调用 + 跨语言按 `languageFollow` 默认有界翻译（可关）"；②兼容门禁改为"13 个已声明版本 + 未跟踪 `latest`/`next` 探针"；③[charter-design-v1](charter-design-v1.zh.md) 双语抽取器表述澄清（抽取器零调用；`languageFollow` 可触发翻译）；④停滞信号明确排除自动 deposit 的新增 pending（§1.2 + Q5）；⑤§1.6 存量回扫措辞改"复用 E4 管线、随 E5 交付"；⑥E4/E5 退出条件加入 README/用户指南更新；⑦状态头标注范围已冻结，E0 详细设计为开工前置。 |
| 2026-12-08 | **范围变更（第三轮审查定案，用户认可方向）**：①草案期候选边（E4）移至 0.4.x——实现依赖校准 prompt v3 升级并重跑 0.3.4 冻结的 A/B（发布门禁层级），§5 E4 退出条件与 §1.4(b) 同步收窄；②E1 停滞信号④正式折叠入信号②（收工标准清单=就绪队列确定性诊断，已实现），§1.2 同步。E1–E5 其余范围与门禁不变；发布门禁（A/B、Gateway 矩阵、人工验收）仍未执行，不宣称可用。 |
