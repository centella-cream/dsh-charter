# `dsh-charter` 0.5.0 方案（会话内记忆闭环深化 · Record Schema v4）

> **状态：** `Proposed` —— 0.5.0 功能线方案（2026-12-20 修订；评审后产出 E0 详细设计并冻结方可开工）。
> **版本范围：** `0.5.0`（功能线：渲染测试基建前置 M0、记忆写入回路 M1、记忆收敛 M2、确定性预算投影 M3，含正式 `recordSchemaVersion: 4` 与惰性迁移/降级围栏）。跨会话记忆复用与草案期候选边明确拆至 0.5.0 之后，避免单版过载。
> **基准：** 2026-12-20，`0.4.2` 已发布（SHA-256 `9ac50a7b…`），`0.4.3` 本地验收候选已就绪（W6 GUI tier-1 视觉修订、`charter_propose` 事实提案通道与 Review Center 接通、E3 关系诊断收口）。
> **权威边界：** 版本范围由 [version-roadmap.zh.md](version-roadmap.zh.md) 决定；0.4.0 执行记忆语义由 [charter-execution-v1.zh.md](charter-execution-v1.zh.md) 与 [charter-execution-e0-v1.zh.md](charter-execution-e0-v1.zh.md) 决定；proposal/依赖/prompt/迁移围栏规则由 [charter-workspace-v2.zh.md](charter-workspace-v2.zh.md)（§6/§7/§8/§10）决定；GUI 冻结稿为 [charter-gui-v1.zh.md](charter-gui-v1.zh.md)。本方案不放宽任何既有红线（模型永不直接写契约、pending 不进 prompt、validity 不影响 standing prompt、fork 保持 prompt 逐字节等价、事实不参与依赖图、确定性抽取永不猜依赖、validator 仅限只读工作区文件检查）。
> **替代/被替代：** 无 / 无。
> **专题范围：** M0 渲染与组件测试基建（前置）、M1 记忆写入回路（扫描 fact 候选 + 模型提案 span 绑定 + 规范 evidence 完整性）、M2 记忆收敛（链式 supersede 与待审 supersede 提案 + 只读文件探针绑定）、M3 确定性预算投影（`pinned + order` + Diagnostics 分组视图）、Record Schema v4 与迁移围栏。

## 0. 定位与拆版原则

0.4.x 完成了“记忆的存储、生命周期与最小提案入口”（`decision`/`environment`、facts CRUD、`charter_propose` pending 通道、progress 提案、待审积压与关系诊断）；0.5.0 聚焦**会话内记忆闭环**——**防回归测试基建前置（M0）**、**带来源的写入（M1）**、**可审计的收敛（M2）**、**确定性的投影选择（M3）**。全部写入路径维持“提案 → 用户接受 → 原子 Change Set”纪律，永不自动生效。

**为什么把原稿中的 M4（跨会话记忆）与 M5（草案期候选边）拆出 0.5.0：**
1. M1–M3 本身已涉及 `recordSchemaVersion: 4` 迁移、批执行底座抽取、核心状态机链式 supersede 解禁、只读探针持久化与客户端测试基建升级；
2. 跨会话旧会话导入依赖 DSH 跨 Session 枚举/读库 ABI 探针（15 个声明版本尚未验证），且与会话内记忆闭环正交；
3. 草案期候选边依赖校准 prompt v3 升级、bootstrap `item.add` 同批 `requires` 解析以及 0.3.4 冻结 A/B 的增量重跑（发布门禁层级），与执行记忆正交。

将 M4、M5 拆到后继小版本/功能线，可避免六个高风险能力域互相阻塞发布门禁。

---

## 1. 能力域（0.5.0 范围）

### M0 渲染与组件测试基建（前置阶段，进入 M1–M3 之前完成）

- **背景教训**：仓库运行在 React 19 上，现有 `react-test-renderer` 已弃用，且无法校验真实 DOM 布局、CSS cascade 覆盖与 `display: none` 可见性（0.4.3 初版即因此出现“单测全绿但多项 UI/CSS 变更在浏览器中不可见”的事故）。
- **交付**：
  - E0 评审并确定渲染测试依赖方案（ADR：评估 `@testing-library/react` + `jsdom`/`happy-dom` 或轻量浏览器验收脚本，确保兼容 15 个声明 DSH 矩阵且不污染生产包）；
  - 补齐 0.4.x 既有交互的组件测试覆盖（facts 创建/编辑/归档/待审接受、progress 提案审核、delta 手动采集与重试、history scan 勾选/应用、Change Set 受影响关系提示、Diagnostics 卡交互）；
  - 固化浏览器/AT 人工验收清单（沿用 `charter-gui-v1` §8 明暗主题 × 中英 × 键盘走查矩阵）。

### M1 记忆写入回路（完成 E2 后半）

- **历史扫描产出 fact 候选（含 source span evidence）**：
  - 扫描支持抽取 `decision`（已定方案与理由）与 `environment`（运行时版本、路径、环境约束）候选，绑定唯一 message/summary span，审阅勾选后经 `hostAttachments.evidenceByClientRef` 附着 evidence 落入 Review Center 待审列表。
  - **E0' 架构决策（推荐定案，评审冻结）——独立解析路径 + 共享批执行底座**：
    - 现有 `scanHistory`（`src/host/service.ts`）直接调用 `planCalibrationBatches` / `runCalibrationPlan`（`src/host/draft-calibration.ts`），但校准管线的 `filterContractDraftItems` 与 `filterCalibrationCandidates` **会主动丢弃 decision history 与状态事实**，且 `runCalibrationBatchResilient` 拆批重试时会用校准系统提示词覆盖 `historySystem`（既有缺陷）。
    - **方案**：从 `draft-calibration.ts` 抽离通用批执行底座（有界并发、单批/全局超时、拆批重试时保留调用方自定义 `buildBatch` 与 `parseResponse`），**保持 0.3.4 `CALIBRATION_PROMPT_VERSION = 2`、`parseCalibrationResponse` 与契约性过滤器完全冻结不动**（零 0.3.4 fixture 回归风险）；历史扫描与事实抽取走独立 prompt 与独立严格 JSON parser。
  - **消息角色面决策（E0' 开放项 Q1）**：现有 `messageCandidates` 与历史扫描仅覆盖 `role: 'user'`，但真实会话中 `environment` 事实大量来自 `assistant`/`tool` 回合。E0 必须先评估扩展只读、有界截断的 `assistant`/工具摘要扫描面（及相应披露文案更新），或明确接受 `user + compaction-summary` 覆盖边界并在 UI 如实说明。
- **`charter_propose` 事实携带可选来源引用（修正原稿断层）**：
  - **现状约束**：`charter_read`（`src/host/tool.ts`、`src/core/standing-envelope.ts`）仅返回契约快照，**不暴露任何会话消息或 `seq`**，模型手里并没有合法的 `seq` 可传。
  - **E0' 方案（推荐 (a)）**：
    - **(a) Host 侧引文反查（推荐）**：`charter_propose` 的 `decision`/`environment` 条目新增可选字段 `sourceQuote?: string`（短原文片段，有界长度）。Host 在当前 Session 可读事件流中做确定性规范化子串匹配：仅当**唯一命中**某条消息或摘要时，由 Host 生成规范 `seq` + `digest` 并经 `hostAttachments` 附着 evidence；零命中或多命中时不伪造、诚实保留 `agent-tool` provenance（可在返回值附 informational 提示）。零新增只读工具面，天然防伪造。
    - **(b) 受限消息窗口只读面（备选）**：扩展只读工具面暴露近期消息 `seq` 索引供模型引用；属模型可见工具面扩面，需纳入预算与 A/B 评估。
- **规范 Evidence Digest 与完整性校验**：
  - 修正现有 `applyHistoryScan` 生成 `evidence.digest` 时混入临时 `clientRef`（`hs-0`）的问题，统一 `message` / `compaction-summary` evidence 的规范内容 digest；
  - 扩展 `evaluateEvidenceIntegrity`（`src/host/validators.ts`，目前对非 `workspace-file` 证据一律返回 `unavailable`），支持对当前会话 `message`/`compaction-summary` 证据核验 `intact` / `changed` / `unavailable`；
  - UI：Workspace facts 卡与 Review Center 待审事实行展示可折叠的 evidence 徽章（来源类型 + `#seq` mono 标识 + 有界摘录 + 完整性状态）。

### M2 记忆收敛（防记忆腐化，全部保持用户裁决）

- **链式 supersede 解禁 + 待审 supersede 提案（v4 schema）**：
  - **修正原稿前提**：当前 `src/core/commands.ts`（`item.supersede` / `item.archive`）限制只能深度-1 替换（`item.supersedes !== undefined` 抛 `INVALID_TRANSITION`），且 `src/core/state.ts` 禁止 pending 条目携带 `supersedes`。
  - **核心状态机扩展**：放宽同 kind `item.supersede` 允许对已是替代品的 current 条目继续替换（保留无环校验、`validateState` 双向链一致性与 `item.purge` 安全断链规则，并允许归档链头或给出清晰的链式 purge 语义，细节在 E0 冻结）。
  - **待审 supersede 提案形状（v4）**：`CharterItem`（pending 状态）新增可选字段 `proposedSupersedes?: identifierSchema`（指向同 record 内既有 accepted+current 同 kind 条目）；历史扫描或矛盾检测产出的替换提案落为 pending 条目 + `proposedSupersedes`，Review Center 默认不勾选、以独立徽章并排展示“旧条目 → 拟替代新条目”；用户接受时在同一 Change Set 原子完成 `item.supersede` 并移除待审态；被指向旧条目离开 current 生命周期时级联剥离 `proposedSupersedes`（沿用 P1-6 逃生路径，永不锁死生命周期操作）。
  - **矛盾事实识别**：历史扫描/可选校准层把当前 standing `decision` 正文作为对照段输入，仅在明确冲突时产出带 `proposedSupersedes` 的候选；人工标注样本评估查准率，误报高则保持可选开关默认关。
- **环境事实绑定只读工作区文件探针（v4 schema）**：
  - **安全与数据边界（修正原稿 3 处偏差）**：
    1. **持久化形状（v4）**：`environment` 条目新增可选字段 `probe?: ValidatorSpec`（复用 `src/host/validators.ts` 既有封闭枚举：`workspace.path-exists` / `workspace.file-digest` / `workspace.file-contains`）。**严禁执行任意 shell 或子进程命令**；版本/配置探测仅通过只读检查 `package.json`、lockfile、`.nvmrc` 等工作区文件完成（继承现有路径逃逸/symlink/字节/超时防护）。
    2. **状态语义对齐既有 schema**：探针失败写入 `validity.state = 'invalid'`（目标缺失/内容不符）或 `'unknown'`（工作区不可读/超限），**不混用 `'stale'`**（`stale` 仍专指正文编辑后旧结论失效）；Diagnostics 与 Workspace facts 卡统一以醒目标签提示 `invalid` / `stale` 环境事实。
    3. **触发边界（零后台轮询、零读路径写副作用）**：探针**仅由用户显式点击「运行环境探针」手动触发**（走既有 `owner` 授权 + `host` actor `item.validity.set` 原子提交），**绝不在后台轮询，也绝不在校准/扫描等只读调用中产生隐式 record 写入**（避免静默推进 `revision` 与污染 `stall.ts` 时钟）。
- **同主题多条 decision 合并建议（条件项）**：
  - 优先采用**审阅辅助 Change Set**（不新增 N→1 持久状态机：提示疑似重复/同主题 decision，用户确认后在同一 Change Set 中 `item.archive` 旧条目 + `item.add` 合并后的新 decision）；若语义聚合误报成本过高，可推迟 0.5.x，不阻塞 0.5.0。

### M3 记忆投影控制（严格遵守 `forkRecord` 与 Q2 不变量）

- **预算感知 decision 投影（`pinned + order`）**：
  - `decision` 条目在 v4 schema 新增可选用户标记 `pinned?: true` 与专属操作 `item.pin { itemId, pinned: boolean }`（仅 owner/user 可调用，模型无权置顶/取消置顶；fork 原样继承）。
  - `renderCharterPrompt` 选择 standing decision 时（仍维持至多 16 条与 `maxPromptBytes` 硬上限，超限拒绝增长），排序规则升级为：**`pinned === true` 优先（内部按 `order + id`），其余按 `order + id` 补足至 16 条**。
  - **明确排除“最近 attested 优先”**：`src/core/fork.ts` 会在 fork 时将所有条目的 `validity` 重置为 `unassessed` 并强制校验子/父 `promptText` 与 `promptDigest` 逐字节一致；同时 `charter-workspace-v2 §8.3` 与 `E0 Q2` 禁止 `validity` 元数据参与 standing prompt 投影。因此投影选择只依赖用户显式控制的 `pinned` 与 `order`，确保 100% 确定性与 fork 等价。
  - 无 `pinned` 条目时与 0.4.x prompt 输出逐字节等价；若后续评估 `pinned` 对模型行为的影响，按模型可见变更纪律补齐对比验证。
- **Diagnostics 记忆清单分组视图**：
  - 在 Diagnostics 页新增执行记忆清单元件：按 `kind`（`decision` / `environment`）、`evidence` 完整性（`intact` / `changed` / `unavailable` / `none`）、`validity` 状态（`valid` / `invalid` / `stale` / `attested` / `unassessed`）与是否进入当前 standing prompt（`pinned` / `projected` / `capped`）分组展示，零 prompt 影响。

---

## 2. Record Schema v4 与迁移围栏（取代原稿“schema 不变”假设）

因 M2（`proposedSupersedes`、`probe`）与 M3（`pinned`）均需持久化到 strict schema，0.5.0 正式升级 **`CHARTER_RECORD_SCHEMA_VERSION = 4`**：

- **v3 严格保留**：现有 v3 schema 冻结为 `charterRecordV3Schema`（strict）；v4 新增字段均不出现在 v3 strict union 中，确保已发布的 0.4.x Host 打开 v4 记录时必然触发既有 `future-schema` 只读围栏（可诊断/导出，禁止覆盖写）。
- **v4 新增字段清单（全部可选，缺省 = 未使用）**：
  - `decisionItemV4Schema`：`pinned?: true`、`proposedSupersedes?: identifierSchema`；
  - `environmentItemV4Schema`：`probe?: validatorSpecSchema`、`proposedSupersedes?: identifierSchema`；
  - 新增 ops：`item.pin { itemId, pinned: boolean }`（owner/user）、`item.probe.set { itemId, probe: ValidatorSpec | null }`（owner/user）；并扩展 `item.propose` 输入允许携带 `proposedSupersedes`（仅同 kind standing 目标）。
- **惰性迁移**：`migrateRecordV3ToV4` 为纯版本重打戳函数（零字段改写、prompt 与 stateDigest 逐字节不变）；支持 `v1 → v2 → v3 → v4` 组合只读投影；首次 0.5.0 业务 mutation 单 CAS 落盘 v4 字节；只读打开零写入。
- **Fork 语义**：`pinned` 与 `probe` 随 fork 继承；`proposedSupersedes` 随 item IDs 一起 remap（若目标未入子集则剥离）；`validity` 仍按既有规则重置为 `unassessed`，standing prompt 逐字节不变。

---

## 3. 明确不做与拆出项

### 3.1 0.5.0 非目标（红线继承）
- 通用记忆/知识库/跨项目画像；遥测/上传；
- 后台持续轮询，或在校准/读取路径中触发隐式 record 写入；
- 任意 shell/子进程 validator（探针严格限定只读工作区文件）；
- 自动合并 / 自动 supersede（全部走 pending 提案 → 用户接受）；
- `validity` / `attested` 参与 standing prompt 投影；
- facts 进依赖图或成为 deliverable 前置。

### 3.2 拆出至 0.5.0 之后（独立版本线，见 roadmap）
- **`memoryFocus`（按 ready queue 相关性注入 environment 子集）**：推迟至确定性关联模型（如 `appliesTo` 实验结论）与执行类 A/B 协议成熟后；0.5.0 维持 E0 Q1（environment 不进 standing prompt）。
- **跨会话记忆复用（原 M4）**：拆为独立后续批次——
  1. **文件级模板导出/导入**：显式用户导出 `dsh-charter-template`（含 SHA-256 完整性校验与来源声明；注：离线文件校验完整性而非密码学防伪造），导入一律生成带 `template-import` 来源的 pending 候选供逐条勾选；
  2. **同项目旧会话事实导入**：须先对全部 15 个声明 DSH 版本完成跨 Session 枚举与读库 ABI 探针，探针通过且权限边界清晰后再立项。
- **草案期候选边落地（原 M5）**：拆为独立批次——校准 prompt v3 + `applyBootstrap` 同批 `requires` 的 `clientRef` 解析 + 0.3.4 冻结 A/B 增量重跑（预注册达标才可默认开启）；同时明确区分 bootstrap 审阅清单与 DependencyGraph D9/D10 pending 候选泳道。
- **E6 assessor（条件立项，不变）**：仅在 M2 确定性收敛上线并证明不足后评估。

---

## 4. E0 详细设计待冻结问题清单（开工前置）

| # | 问题 | 约束与当前倾向 |
| --- | --- | --- |
| Q1 | 历史扫描消息角色面：`user-only` vs 扩展只读有界 `assistant`/工具摘要 | `environment` 事实常源自工具/助手输出；先确认 DSH `snapshotEvents` 在 15 声明版本上的角色投影与字节预算，再定案并更新披露 |
| Q2 | `charter_propose` 来源引用：`sourceQuote` Host 反查 vs 新增消息索引工具 | 倾向 `sourceQuote` Host 反查（零新工具面、唯一命中才附着、不可伪造、天然降级） |
| Q3 | 链式 supersede 深度上限与 purge 断链/归档交互规则 | 允许有限多跳链（如 ≤8）或任意无环链；purge 中间节点时保持双向指针完整且不丢失有效现存条目 |
| Q4 | 探针 `probe` 绑定是否仅限 `environment` 或开放全 kind | 倾向 0.5.0 先限定 `environment`（与 M2 收敛目标一致），避免扩大验证面 |
| Q5 | M0 渲染测试基建选型（替代已弃用 `react-test-renderer`） | 需兼容 React 19 + Node 22/24 + 15 DSH 矩阵，且零生产依赖增加 |
| Q6 | M2 矛盾检测的查准率门槛与开关默认值 | 人工标注样本查准率未达预注册门槛前保持 opt-in 默认关 |
| Q7 | v4 schema 是否为未来模板导入预留 `template-import` provenance kind | 评估是否顺带预留以减少后续再升 v5，或严格按“只为已落地特性加字段”原则留给跨会话版本 |

---

## 5. 验收与门禁

- **M0**：新渲染测试基建替代/覆盖核心交互与可见性断言（能捕获 CSS 隐藏、未接通 prop、Review Center 四 kind 渲染）；浏览器/AT 人工验收清单归档。
- **M1**：批执行底座抽离后 0.3.4 校准全量 fixture 零回归；历史扫描 fact 候选（含 evidence）与 `sourceQuote` 反查（唯一命中/零命中/多命中）全链测试；`evaluateEvidenceIntegrity` 覆盖 `message` / `compaction-summary` / `workspace-file`。
- **M2**：多跳 supersede 链 + `proposedSupersedes` 接受/拒绝/级联剥离全矩阵测试；只读文件探针绑定/运行/`invalid`/`unknown`/路径逃逸防护测试；矛盾检测人工标注查准率记录。
- **M3**：`pinned + order` 投影确定性、超限拒绝增长、0.4.x 无 pin 字节等价、**`forkRecord` 逐字节等价** fixture；Diagnostics 分组视图组件测试。
- **Schema v4**：`v1/v2/v3 → v4` 惰性迁移 fixture、round-trip digest 不变、0.4.x strict v3 解析器读取 v4 触发只读围栏验证。
- **全发布门禁**：`npm run check`、`verify:ui-metrics --gate=final`、`compat-matrix --versions all`（含全部声明版本 + 未跟踪 `latest`/`next` 探针）、`smoke:package`（exact-artifact）、`recovery-smoke`、刷新 README 中英截图、本地 Web/Desktop 人工验收。

---

## 6. 实施阶段（提案，E0 冻结后执行）

| 阶段 | 内容 | 退出条件 |
| --- | --- | --- |
| E0 | 详细设计冻结（Q1–Q7、schema v4 ADR、批执行器接口、A/B 与查准协议） | 设计评审通过；文档与路线图同步 |
| M0 | 渲染测试基建落地 + 0.4.x 核心 UI 交互回归测试补齐 | 组件测试替代关键盲区；`npm run check` 全绿 |
| M1 | 批执行底座抽离 + 历史扫描 fact 候选 + `sourceQuote` span 绑定 + 规范 evidence 完整性 | 0.3.4 零回归；span 绑定与完整性测试全绿 |
| M2 | Schema v4 迁移/围栏 + 链式 supersede & `proposedSupersedes` + 只读文件探针绑定 + 矛盾检测（opt-in） | v1–v4 迁移/围栏全绿；链式与探针测试全绿 |
| M3 | `item.pin` + `pinned > order` 预算感知投影 + Diagnostics 记忆分组视图 | fork 等价与预算拒绝测试全绿；UI 验收通过 |
| 发布 | 元数据原子批次 + README 截图 + exact-artifact/recovery/compat 矩阵 + 本地人工验收 | 全门禁 PASS，等待发布指令 |

## 附录：变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-20 | 创建（Proposed）：初版 0.5.0 功能线草案（M1–M6，假设 schema v3 不变）。 |
| 2026-12-20 | **架构评审修订（v2，Proposed）**：①纠正“schema v3 不变”矛盾，正式立项 **`recordSchemaVersion: 4`**（承载 `pinned`、`proposedSupersedes`、`probe`，配惰性迁移与 0.4.x 围栏）；②移除 M3 与 `forkRecord` 及 E0 Q2 冲突的“最近 attested 优先”，改为纯用户可控 `pinned > order`，并推迟缺乏确定性关联模型的 `memoryFocus`；③修正 M1 `charter_propose` 误假设 `charter_read` 暴露 `seq` 的断层（改推 `sourceQuote` Host 反查），明确 E0' 推荐“抽批执行底座 + 独立 fact 解析器，保持 0.3.4 校准冻结”并补规范 evidence digest/完整性校验；④修正 M2 对 `item.supersede` 仅支持深度-1 及 validator 失败为 `invalid`（非 `stale`）的误判，限定探针仅只读工作区文件且仅手动触发（禁止校准期隐式写）；⑤**前置 M0 渲染测试基建**，并将原 M4（跨会话记忆，含旧会话 ABI 探针前提）与原 M5（草案期候选边 + 校准 v3 A/B）拆出 0.5.0 至独立后继线，消除单版过载。 |
