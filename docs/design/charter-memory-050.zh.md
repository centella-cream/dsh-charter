# `dsh-charter` 0.5.0 方案（事实记忆闭环与事实引导底座 · Record Schema v4）

> **状态：** `Superseded` —— 已被 [2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md) 扩展并替代（v1 验收未通过，原分支已归档至 `archive/0.5.0-v1`）。
> **版本范围：** `0.5.0`（`0.5.x` 系列第一步：渲染测试基建前置 M0、事实记忆写入回路 M1、记忆收敛 M2、确定性事实引导投影 M3，含 `0.5.x` 唯一一次 `recordSchemaVersion: 4` 升级与惰性迁移/降级围栏）。目标引导与防提前终止归 `0.5.1`，自适应提前压缩归 `0.5.2`，跨会话记忆与草案期候选边拆至 `0.6.0`。
> **基准：** 2026-12-20，`0.4.3` 已发布（candidate `50641362026` / promotion `50642983060`，SHA-256 `42ae0df7…`）；声明兼容矩阵覆盖 17 个 DSH 版本（`0.1.7-rc.2` 至 `0.3.0-rc.4`）。
> **权威边界：** 系列统筹目标见 [charter-05x-series.zh.md](charter-05x-series.zh.md)；版本范围由 [version-roadmap.zh.md](version-roadmap.zh.md) 决定；0.4.0 执行记忆语义由 [charter-execution-v1.zh.md](charter-execution-v1.zh.md) 与 [charter-execution-e0-v1.zh.md](charter-execution-e0-v1.zh.md) 决定；proposal/依赖/prompt/迁移围栏规则由 [charter-workspace-v2.zh.md](charter-workspace-v2.zh.md)（§6/§7/§8/§10）决定；GUI 冻结稿为 [charter-gui-v1.zh.md](charter-gui-v1.zh.md)。本方案仅申请一项经路线图记录的有界演进（允许**用户显式 `pinned` 的精简 `environment` 子集**进入 standing prompt，解除 0.4.0 E0 Q1 的全禁限制）；其余核心红线全部不变（模型永不直接写契约、pending 不进 prompt、validity 不影响 standing prompt、fork 保持 prompt 逐字节等价、事实不参与依赖图、确定性抽取永不猜依赖、validator 仅限只读工作区文件检查）。
> **替代/被替代：** 无 / [2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md)。
> **专题范围：** M0 渲染与组件测试基建（前置）、M1 事实记忆写入回路（扫描与增量 fact 候选 + 模型提案 span 反查绑定 + 规范 evidence 完整性）、M2 记忆收敛（链式 supersede 与待审 supersede 提案 + 只读文件探针绑定）、M3 确定性事实引导投影（`decision` `pinned > order` + 受控 `pinned environment` 事实投影 + Diagnostics 分组视图）、Record Schema v4 与迁移围栏。

---

## 0. 定位与在 `0.5.x` 中的角色

`0.4.x` 完成了“执行记忆的存储、生命周期与最小提案入口”（`decision`/`environment`、`charter_propose` pending 通道、progress 提案、待审积压与关系诊断）。在 [0.5.x 系列总纲](charter-05x-series.zh.md) 中，`0.5.0` 承担**事实记忆闭环与事实引导底座**两项核心任务：

1. **补齐带来源、可收敛的会话内事实记忆闭环**：让会话过程中产生的关键技术决策（`decision`）和运行时/仓库环境事实（`environment`）能够被带 span 采集、被模型带引文提议、被可审计地替代收敛，并用只读文件探针发现环境漂移。
2. **打通面向 DeepSeek 模型的事实引导投影，并一次性付清 Schema v4**：
   - 将 `decision` 投影从固定前 16 条升级为 `pinned > order` 优先级；
   - 打破 0.4.0 `environment` 永不进 prompt 的盲区，允许用户显式置顶（`pinned`）的精简环境事实子集进入 standing prompt，避免模型在长程任务与压缩后反复猜测版本、路径和构建命令；
   - 一次性完成 `recordSchemaVersion: 4` 升级与 `0.4.x` 降级围栏，使后继 `0.5.1`（目标引导与防提前终止）与 `0.5.2`（自适应提前压缩）均保持**零 Schema 变更**；
   - M1 抽离出的独立 fact 解析器同时服务于历史扫描与压缩增量采集（`deltaCollection`），为 `0.5.2` 的压缩后事实保全闭环打好接口。

全部写入路径维持“提案 → 用户审阅接受 → 原子 Change Set”纪律，永不自动生效。

---

## 1. 能力域（0.5.0 范围）

### M0 渲染与组件测试基建（前置阶段，进入 M1–M3 之前完成）

- **背景教训**：仓库运行在 React 19 上，现有 `react-test-renderer` 已弃用，且无法校验真实 DOM 布局、CSS cascade 覆盖与 `display: none` 可见性（0.4.3 初版即因此出现“单测全绿但多项 UI/CSS 变更在浏览器中不可见”的事故）。
- **交付**：
  - E0 评审并确定渲染测试依赖方案（ADR：评估 `@testing-library/react` + `jsdom`/`happy-dom` 或轻量浏览器验收脚本，确保兼容 17 个声明 DSH 矩阵且不污染生产包）；
  - 补齐 0.4.x 既有交互的组件测试覆盖（facts 创建/编辑/归档/待审接受、progress 提案审核、delta 手动采集与重试、history scan 勾选/应用、Change Set 受影响关系提示、Diagnostics 卡交互）；
  - 固化浏览器/AT 人工验收清单（沿用 `charter-gui-v1` §8 明暗主题 × 中英 × 键盘走查矩阵）。

### M1 事实记忆写入回路（完成 E2 后半，兼为 0.5.2 增量采集铺路）

- **共享批执行底座 + 独立 fact 抽取路径（E0' 推荐定案，评审冻结）**：
  - **现状缺陷**：现有 `scanHistory`（`src/host/service.ts`）直接调用 `planCalibrationBatches` / `runCalibrationPlan`（`src/host/draft-calibration.ts`），但校准管线的 `filterContractDraftItems` 与 `filterCalibrationCandidates` **会主动丢弃 decision history 与状态事实**，且 `runCalibrationBatchResilient` 拆批重试时会用校准系统提示词覆盖 `historySystem`。
  - **方案**：从 `draft-calibration.ts` 抽离通用批执行底座（有界并发、单批/全局超时、拆批重试时保留调用方自定义 `buildBatch` 与 `parseResponse`），**保持 0.3.4 `CALIBRATION_PROMPT_VERSION = 2`、`parseCalibrationResponse` 与契约性过滤器完全冻结不动**（零 0.3.4 fixture 回归风险）；历史扫描与事实抽取走独立 prompt 与独立严格 JSON parser。
- **双采集入口复用独立 fact 解析器**：
  - **历史深扫（`scanHistory`）**：支持抽取 `decision`（已定方案与理由）与 `environment`（运行时版本、路径、构建/测试约束）候选，绑定唯一 message/summary span，审阅勾选后经 `hostAttachments.evidenceByClientRef` 附着 evidence 落入 Review Center 待审列表。
  - **压缩增量采集扩展（`deltaCollection`，opt-in 可配）**：允许 `deltaCollection` 在采集新 compaction summary 的契约候选之外，复用同一独立 fact 解析器从摘要中提取新增 `decision`/`environment` 待审事实（带 `compaction-summary` 来源标记，默认受控上限，永不自动生效），直接打通 `0.5.2` 压缩后事实回流链路。
  - **消息角色面决策（E0' Q1）**：现有 `messageCandidates` 与历史扫描仅覆盖 `role: 'user'`，但真实会话中 `environment` 事实大量来自 `assistant`/`tool` 回合。E0 须先验证在 17 个声明 DSH 版本上只读有界截断读取 `assistant`/工具摘要的可行性与预算控制（并更新用户披露文案），或明确接受 `user + compaction-summary` 边界并在 UI 如实说明。
- **`charter_propose` 事实携带可选来源引用（Host 侧引文反查）**：
  - **现状约束**：`charter_read`（`src/host/tool.ts`、`src/core/standing-envelope.ts`）仅返回契约快照，不暴露任何会话消息或 `seq`，模型无权也无法直接构造合法 `seq`。
  - **E0' 方案（推荐 (a)）**：
    - **(a) Host 侧引文反查（推荐）**：`charter_propose` 的 `decision`/`environment` 条目新增可选字段 `sourceQuote?: string`（短原文片段，有界长度）。Host 在当前 Session 可读事件流中做确定性规范化子串匹配：仅当**唯一命中**某条消息或摘要时，由 Host 生成规范 `seq` + `digest` 并经 `hostAttachments` 附着 evidence；零命中或多命中时不伪造、诚实保留 `agent-tool` provenance（并在 tool 返回值附信息性提示）。零新增只读工具面，天然防伪造。
    - **(b) 受限消息窗口只读面（备选）**：扩展只读工具面暴露近期消息 `seq` 索引供模型引用；属模型可见工具面扩面，须纳入预算与 A/B 评估。
- **规范 Evidence Digest 与完整性校验**：
  - 修正现有 `applyHistoryScan` 生成 `evidence.digest` 时混入临时 `clientRef`（`hs-0`）的问题，统一 `message` / `compaction-summary` evidence 的规范内容 digest；
  - 扩展 `evaluateEvidenceIntegrity`（`src/host/validators.ts`，目前对非 `workspace-file` 证据一律返回 `unavailable`），支持对当前会话 `message`/`compaction-summary` 证据核验 `intact` / `changed` / `unavailable`；
  - UI：Workspace facts 卡与 Review Center 待审事实行展示可折叠 evidence 徽章（来源类型 + `#seq` mono 标识 + 有界摘录 + 完整性状态）。

### M2 记忆收敛（防记忆腐化，全部保持用户裁决）

- **链式 supersede 解禁 + 待审 supersede 提案（v4 schema）**：
  - **核心状态机扩展**：解除当前 `src/core/commands.ts`（`item.supersede` / `item.archive`）仅允许深度-1 替换的限制（`item.supersedes !== undefined` 抛 `INVALID_TRANSITION`），允许同 kind `item.supersede` 对已是替代品的 current 条目继续替换（保留无环校验、`validateState` 双向链一致性与 `item.purge` 安全断链/归档链头规则，细节在 E0 Q3 冻结）。
  - **待审 supersede 提案形状（v4）**：`CharterItem`（pending 状态）新增可选字段 `proposedSupersedes?: identifierSchema`（指向同 record 内既有 accepted+current 同 kind 条目）；历史扫描或矛盾检测产出的替换提案落为 pending 条目 + `proposedSupersedes`，Review Center 默认不勾选、以独立徽章并排展示“旧条目 → 拟替代新条目”；用户接受时在同一 Change Set 原子完成 `item.supersede`；被指向旧条目离开 current 生命周期时级联剥离 `proposedSupersedes`（沿用 P1-6 逃生路径，永不锁死生命周期操作）。
  - **矛盾事实识别（opt-in）**：历史扫描/可选对照层将当前 standing `decision` 正文作为对照段输入，仅在明确冲突时产出带 `proposedSupersedes` 的候选；人工标注样本查准率未达预注册门槛前保持默认关。
- **环境事实绑定只读工作区文件探针（v4 schema）**：
  1. **持久化形状（v4）**：`environment` 条目新增可选字段 `probe?: ValidatorSpec`（复用 `src/host/validators.ts` 既有封闭枚举：`workspace.path-exists` / `workspace.file-digest` / `workspace.file-contains`）。**严禁执行任意 shell 或子进程命令**；版本/配置探测仅通过只读检查 `package.json`、lockfile、`.nvmrc`、配置文件等工作区文件完成（继承路径逃逸/symlink/字节/超时防护）。
  2. **状态语义对齐既有 schema**：探针失败写入 `validity.state = 'invalid'`（目标缺失/内容不符）或 `'unknown'`（工作区不可读/超限），**不混用 `'stale'`**（`stale` 仍专指正文编辑后旧结论失效）；Diagnostics 与 Workspace facts 卡醒目标识 `invalid` / `stale` 环境事实。
  3. **触发边界（零后台轮询、零读路径写副作用）**：探针**仅由用户显式点击「运行环境探针」手动触发**（走既有 `owner` 授权 + `host` actor `item.validity.set` 原子提交），绝不在后台轮询，也绝不在校准/扫描等只读调用中产生隐式 record 写入（避免静默推进 `revision` 与污染 `stall.ts` 时钟）。
- **同主题多条 decision 合并建议（条件项）**：
  - 优先采用审阅辅助 Change Set（不新增 N→1 持久状态机：提示疑似重复/同主题 decision，用户确认后在同一 Change Set 中 `item.archive` 旧条目 + `item.add` 合并后的新 decision）；若语义聚合误报成本过高，可推迟不阻塞 `0.5.0`。

### M3 确定性事实引导投影（严格遵守 `forkRecord` 与 Q2 不变量）

- **`pinned` 标记覆盖 `decision` 与 `environment`（v4 schema）**：
  - `decision` 与 `environment` 条目在 v4 schema 均新增可选用户标记 `pinned?: true` 及专属操作 `item.pin { itemId, pinned: boolean }`（仅 `owner`/`user` 可调用，模型无权置顶或取消置顶；`forkRecord` 原样继承）。
- **预算感知 `decision` 投影（`pinned > order`）**：
  - `renderCharterPrompt` 选择 standing `decision` 时（仍维持至多 `PROMPT_MAX_DECISIONS = 16` 条与 `maxPromptBytes` 硬上限，超限拒绝增长），排序规则升级为：**`pinned === true` 优先（内部按 `order + id`），其余按 `order + id` 补足至 16 条**。
- **受控 `pinned environment` 事实引导投影（解除 0.4.0 E0 Q1 全禁限制）**：
  - **定位**：直接补齐 DS 模型在长程任务与压缩后因缺少环境事实而反复试错的短板，同时严格防止未筛选的环境噪声撑爆 prompt 预算。
  - **规则**：
    1. 仅 `kind === 'environment' && review === 'accepted' && lifecycle === 'current' && pinned === true` 的条目进入 standing prompt 的 `"environment":[...]` 字段（按 `order + id` 排序，硬上限 `PROMPT_MAX_PINNED_ENVIRONMENTS = 6`，E0 冻结精确上限）；
    2. 计入 `maxPromptBytes` 总预算（超限时拒绝造成超限的 `item.pin` 或正文增长，绝不静默截断）；
    3. 未置顶的 `environment` 条目**仍不进 standing prompt**，保留在 Diagnostics 与 `charter_read` 中按需查阅；
    4. 无任何 `pinned` `environment` 条目时，`"environment"` 字段完全省略，输出与 `0.4.x` 逐字节等价。
  - **明确排除“最近 attested 优先”**：`src/core/fork.ts` 在 fork 时将 `validity` 重置为 `unassessed` 并强制校验子/父 `promptText` 与 `promptDigest` 逐字节一致，且 `charter-workspace-v2 §8.3` 与 `E0 Q2` 禁止 `validity` 元数据影响 standing prompt。因此 `decision` 与 `environment` 的投影选择均只依赖用户显式控制的 `pinned` 与 `order`，100% 确定且 fork 等价。
- **Diagnostics 执行记忆分组视图**：
  - 在 Diagnostics 页新增执行记忆清单元件：按 `kind`（`decision` / `environment`）、`evidence` 完整性（`intact` / `changed` / `unavailable` / `none`）、`validity` 状态（`valid` / `invalid` / `stale` / `attested` / `unassessed`）与 prompt 投影状态（`pinned` / `projected` / `capped` / `not-pinned`）分组展示，零 prompt 影响。

---

## 2. Record Schema v4 与迁移围栏（`0.5.x` 唯一一次 Schema 升级）

因 M2（`proposedSupersedes`、`probe`）与 M3（`pinned`）均需持久化到 strict schema，`0.5.0` 正式升级 **`CHARTER_RECORD_SCHEMA_VERSION = 4`**，并为整个 `0.5.x` 保持稳定（`0.5.1` 与 `0.5.2` 零 schema 变更）：

- **v3 严格保留**：现有 v3 schema 冻结为 `charterRecordV3Schema`（strict）；v4 新增字段均不出现在 v3 strict union 中，确保已发布的 `0.4.x` Host 打开 v4 记录时必然触发既有 `future-schema` 只读围栏（可诊断/导出，禁止覆盖写）。
- **v4 新增字段清单（全部可选，缺省 = 未使用）**：
  - `decisionItemV4Schema`：`pinned?: true`、`proposedSupersedes?: identifierSchema`（仅 `review === 'pending'`）；
  - `environmentItemV4Schema`：`pinned?: true`、`probe?: validatorSpecSchema`（按 `kind` 严格 discriminated union，尺寸/内容上限见 [E0 详细设计](charter-memory-050-e0.zh.md) §2.2）、`proposedSupersedes?: identifierSchema`（仅 `review === 'pending'`）；
  - `proposalSourceSchema`：新增 `kind: 'history-scan'` 批源变体（取代 `applyHistoryScan` 的 `manual` 过渡态，保留多源混合勾选的单次原子 Apply）；
  - 新增 ops：`item.pin { itemId, pinned: boolean }`（`owner`/`user`）、`item.probe.set { itemId, probe: ValidatorSpec | null }`（`owner`/`user`）；并扩展 `item.propose` 输入允许携带 `proposedSupersedes`（仅同 kind standing 目标）。
- **惰性迁移**：`migrateRecordV3ToV4` 为纯版本重打戳函数（零字段改写、prompt 与 `stateDigest` 逐字节不变）；支持 `v1 → v2 → v3 → v4` 组合只读投影；首次 `0.5.0` 业务 mutation 单 CAS 落盘 v4 字节；只读打开零写入。
- **Fork 语义**：`pinned`（含 `decision` 与 `environment`）与 `probe` 随 fork 继承；`proposedSupersedes` 随 item IDs 一起 remap（若目标未入子集则剥离）；`validity` 仍按既有规则重置为 `unassessed`，standing prompt 与 `promptDigest` 逐字节不变。

---

## 3. 明确不做与拆出项

### 3.1 `0.5.0` 非目标（红线继承）
- 目标执行协议、长对话尾锚重注与防提前终止护栏（归 `0.5.1`：[2026-12-23-charter-guidance-051.zh.md](../history/2026-12-23-charter-guidance-051.zh.md)）；
- 自适应提前压缩触发与压力感知（归 `0.5.2`：[charter-compaction-052.zh.md](charter-compaction-052.zh.md)）；
- 通用记忆/知识库/跨项目画像；遥测/上传；
- 后台持续轮询，或在校准/读取路径中触发隐式 record 写入；
- 任意 shell/子进程 validator（探针严格限定只读工作区文件）；
- 自动合并 / 自动 supersede（全部走 pending 提案 → 用户接受）；
- `validity` / `attested` 参与 standing prompt 投影；
- 未经用户显式 `pin` 的 `environment` 自动灌入 standing prompt；
- facts 进依赖图或成为 deliverable 前置。

### 3.2 拆出至 `0.6.0`（独立后继线，见 roadmap）
- **跨会话记忆复用**：① 文件级模板导出/导入（`dsh-charter-template` + SHA-256 完整性校验，导入一律生成 `template-import` pending 候选）；② 同项目旧会话事实导入（须先对全部声明 DSH 版本完成跨 Session 枚举与读库 ABI 探针）。
- **草案期候选边落地**：校准 prompt v3 + `applyBootstrap` 同批 `requires` 的 `clientRef` 解析 + 0.3.4 冻结 A/B 增量重跑。
- **`memoryFocus` 动态按需子集筛选**：待确定性关联模型（如 `appliesTo`）与执行类 A/B 成熟后再评估。
- **E6 assessor（条件立项，不变）**：仅在 M2 确定性收敛上线并证明不足后评估。

---

## 4. E0 详细设计待冻结问题清单（开工前置）

| # | 问题 | 约束与当前倾向 |
| --- | --- | --- |
| Q1 | 历史扫描消息角色面：`user-only` vs 扩展只读有界 `assistant`/工具摘要 | `environment` 事实常源自工具/助手输出；先确认 DSH `snapshotEvents` 在 17 声明版本上的角色投影与字节预算，再定案并更新披露 |
| Q2 | `charter_propose` 来源引用：`sourceQuote` Host 反查 vs 新增消息索引工具 | 倾向 `sourceQuote` Host 反查（零新工具面、唯一命中才附着、不可伪造、天然降级） |
| Q3 | 链式 supersede 深度上限与 purge 断链/归档交互规则 | 允许有限多跳链（如 ≤8）或任意无环链；purge 中间节点时保持双向指针完整且不丢失有效现存条目 |
| Q4 | 探针 `probe` 绑定是否仅限 `environment` 或开放全 kind | 倾向 `0.5.0` 先限定 `environment`（与 M2 收敛目标一致），避免扩大验证面 |
| Q5 | M0 渲染测试基建选型（替代已弃用 `react-test-renderer`） | 需兼容 React 19 + Node 22/24 + 17 DSH 矩阵，且零生产依赖增加 |
| Q6 | M2 矛盾检测的查准率门槛与开关默认值 | 人工标注样本查准率未达预注册门槛前保持 opt-in 默认关 |
| Q7 | `PROMPT_MAX_PINNED_ENVIRONMENTS` 上限与 `environment` 投影的 A/B 验收口径 | 倾向硬上限 6 条且计入 `maxPromptBytes`；仅在用户显式 `pin` 时出现（零隐式变更），并补齐 DS 长程事实遵循对比验证 |
| Q8 | `0.5.1`/`0.5.2` 的会话级开关（护栏暂停、压缩模式覆盖）是否全部放运行态、零 Schema v4 扩展 | 强烈倾向放插件配置 + 会话运行态，保持 v4 schema 纯粹承载契约正本数据，避免把短暂策略开关混入持久记录 |

---

## 5. 验收与门禁

- **M0**：新渲染测试基建替代/覆盖核心交互与可见性断言（能捕获 CSS 隐藏、未接通 prop、Review Center 四 kind 渲染）；浏览器/AT 人工验收清单归档。
- **M1**：批执行底座抽离后 `0.3.4` 校准全量 fixture 零回归；历史扫描与 `deltaCollection` fact 候选（含 evidence）与 `sourceQuote` 反查（唯一命中/零命中/多命中）全链测试；`evaluateEvidenceIntegrity` 覆盖 `message` / `compaction-summary` / `workspace-file`。
- **M2**：多跳 supersede 链 + `proposedSupersedes` 接受/拒绝/级联剥离全矩阵测试；只读文件探针绑定/运行/`invalid`/`unknown`/路径逃逸防护测试；矛盾检测人工标注查准率记录。
- **M3**：`decision` `pinned > order` 与 `environment` 仅 `pinned` 投影确定性、上限（16 / 6）与 `maxPromptBytes` 超限拒绝、无 pin 与 `0.4.x` 字节等价、**`forkRecord` 逐字节等价** fixture；Diagnostics 分组视图组件测试；DS 事实引导对比验证记录。
- **Schema v4**：`v1/v2/v3 → v4` 惰性迁移 fixture、round-trip digest 不变、`0.4.x` strict v3 解析器读取 v4 触发只读围栏验证。
- **全发布门禁**：`npm run check`、`verify:ui-metrics --gate=final`、`compat-matrix --versions all`（含全部 17 个声明版本 + 未跟踪 `latest`/`next` 探针）、`smoke:package`（exact-artifact）、`recovery-smoke`、刷新 README 中英截图、本地 Web/Desktop 人工验收。

---

## 6. 实施阶段（提案，E0 冻结后执行）

| 阶段 | 内容 | 退出条件 |
| --- | --- | --- |
| E0 | 详细设计冻结（Q1–Q8、schema v4 ADR、批执行器接口、A/B 与查准协议） | 设计评审通过；文档与路线图同步 |
| M0 | 渲染测试基建落地 + `0.4.x` 核心 UI 交互回归测试补齐 | 组件测试替代关键盲区；`npm run check` 全绿 |
| M1 | 批执行底座抽离 + 历史扫描/增量 fact 候选 + `sourceQuote` span 绑定 + 规范 evidence 完整性 | `0.3.4` 零回归；span 绑定与完整性测试全绿 |
| M2 | Schema v4 迁移/围栏 + 链式 supersede & `proposedSupersedes` + 只读文件探针绑定 + 矛盾检测（opt-in） | v1–v4 迁移/围栏全绿；链式与探针测试全绿 |
| M3 | `item.pin`（decision/environment）+ 确定性事实引导投影 + Diagnostics 记忆分组视图 | fork 等价、预算拒绝与事实投影测试全绿；UI 验收通过 |
| 发布 | 元数据原子批次 + README 截图 + exact-artifact/recovery/17 版 compat 矩阵 + 本地人工验收 | 全门禁 PASS，等待发布指令 |

## 附录：变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-20 | 创建（Proposed）：初版 `0.5.0` 功能线草案（M1–M6，假设 schema v3 不变）。 |
| 2026-12-20 | **架构评审修订（v2，Proposed）**：①正式立项 `recordSchemaVersion: 4`；②移除 M3 与 `forkRecord` 及 E0 Q2 冲突的“最近 attested 优先”，改为纯用户可控 `pinned > order`；③修正 M1 `charter_propose` 改推 `sourceQuote` Host 反查，冻结 0.3.4 校准解析器并抽离共享批执行底座；④修正 M2 链式 supersede 限制与 validator `invalid` 语义；⑤前置 M0 渲染测试基建，拆出跨会话记忆与草案期候选边。 |
| 2026-12-20 | **系列目标对齐修订（v3，Proposed）**：纳入 [0.5.x 系列总纲](charter-05x-series.zh.md) 方案 A 第一步——①基准更新为 `0.4.3` 已发布（SHA-256 `42ae0df7…`）与 17 个声明 DSH 版本；②扩展 `pinned` 同时覆盖 `environment` 事实，允许用户显式置顶的精简 `environment` 子集（上限 ≤ 6）受控进入 standing prompt 以强化事实引导（零隐式变更、严格 fork 等价）；③明确 M1 独立 fact 解析器同时支持 `deltaCollection` 增量事实采集，为 `0.5.2` 压缩后事实保全铺路；④确认 `0.5.0` 为 `0.5.x` 唯一一次 Schema 升级（新增 Q7/Q8）。 |
| 2026-12-20 | **实现前评审（v3 复核，无 P1 设计缺陷）**：方案架构成立（Schema v4 一次付清、批执行底座抽离、`sourceQuote` Host 反查、探针语义、分版拆分均经代码实证成立——`runCalibrationBatchResilient` 拆批重试确以校准提示词覆盖自定义提示词、`charter_read` 确无消息 seq 发现面、`evaluateEvidenceIntegrity` 确对非工作区证据返回 unavailable）。记录 9 项 E0' 细化项：①`sourceQuote` 匹配归一化（NFC/空白折叠，与抽取同规则）；②匹配池边界（user 消息 8KB 截断 + 摘要切片 4KB）；③excerpt 派生规则 = 匹配到的源文（非模型文本）；④delta 双类候选（契约/fact）共享 `maxCandidates` 的分配策略；⑤`unprojectedDecisionCount` 与 Diagnostics "capped" 状态必须采用 pinned-first 同一选择；⑥decisions `pinned > order` 属 canonical 存储变更、`environment` 属投影期装饰的非对称机制须显式写明；⑦fact supersede 提案被拒时清除 `proposedSupersedes`；⑧`probe` 持久化尺寸/内容上限；⑨M1 将 `applyHistoryScan` 批次 provenance 从 `manual` 升级为 message/summary 批源。 |
| 2026-12-21 | **E0 详细设计起草与评审项修正**：起草 [charter-memory-050-e0.zh.md](charter-memory-050-e0.zh.md)（v1，Proposed）逐项冻结 Q1–Q8 与上述 9 项细化，并对其中两项做源码实证纠偏——**修正 #6**：`decision`（`pinned > order` 上限 16）与 `environment`（仅 `pinned` 上限 6）统一走**对称 canonical `renderCharterPrompt` 投影**（确保 `item.pin` 纳入 Change Set prompt 字节预览并由 `assertStateQuota` 原子拒绝超限，不静默回退丢弃，且天然保持 `forkRecord` 逐字节等价）；**修正 #9**：因单次历史深扫可混合多条消息与多份摘要，在 v4 `proposalSourceSchema` 新增专属 `kind: 'history-scan'` 批源（保住单次原子 Apply，逐条 span 留在规范 `evidence` 中由 `evaluateEvidenceIntegrity` 核验）。 |
