# 文档索引与规范

本索引是仓库文档入口，并规定所有方案、设计、评审和发布说明的文件命名与状态规则。

## 状态词表

每份设计/方案/评审文档开头必须有状态块，状态只使用以下值：

| 状态 | 含义 |
| --- | --- |
| `Proposed` | 设计提案：**未实现、非权威**；记录待选项，不得作为当前行为引用。进入版本范围前需先修订版本路线。 |
| `Active` | 当前权威或当前操作指南，持续维护。 |
| `Implemented — pending release acceptance` | 源码实现已存在并通过源码门禁，但发布/人工门禁尚未完成。 |
| `Historical` | 已完成或已放弃决策的冻结记录；只读，不作为当前指导。 |
| `Superseded` | 已被指定文档替代；只作为历史保留。 |
| `Archived (local)` | 本地忽略的草稿或调查材料，不具权威性，不进入发布文档。 |
| `Development candidate` | 仅用于发布说明：已实现但未发布；不存在 tag/Release/npm 产物。 |

状态块格式：

```text
> **Status:** Active
> **Version scope:** 0.2.2
> **Baseline:** 2026-11-06
> **Authority:** docs/design/version-roadmap.zh.md
> **Supersedes / Superseded by:** none / <路径或 none>
```

状态变更属于文档变更：必须在同一提交中更新本索引、文档头和所有入链。不要因为历史方案失效就删除它，应移入
`docs/history/`。

## 命名规范

- 当前产品设计：`docs/design/<product>-v<major>.md`（中文 `.zh.md`），例如
  [charter-design-v1.md](design/charter-design-v1.md)。
- 当前专题设计：明确只写中文时使用 `docs/design/<topic>-v<major>.zh.md`，例如
  [charter-workspace-v2.zh.md](design/charter-workspace-v2.zh.md)。
- 跨版本路线：`docs/design/version-roadmap.md`（范围以 `.zh.md` 为准）。
- 兼容矩阵：`docs/design/compatibility.md`（兼容声明以 `.zh.md` 为准）。
- 历史材料：`docs/history/YYYY-MM-DD-<slug>.md`（中文 `.zh.md`）。`docs/design/` 下不得再放裸的
  `*-plan.md` 或 `*-review.md`。
- 发布说明：`docs/release-notes/<semver>.md`；未发布开发候选必须在头部写明。
- 本地忽略草稿：`docs/archive/`（git 忽略）；发布文档不得链接到它。
- 英文使用默认文件名，中文追加 `.zh.md`。声明某一边为 normative 时，必须在头部说明并保持链接一致。

## 当前文档地图

| 文档 | 状态 | 版本范围 | 说明 |
| --- | --- | --- | --- |
| [design/charter-design-v1.md](design/charter-design-v1.md) | Active | 0.1 核心；不变量适用于 0.2 | Charter 核心不变量与 v1 产品基线。 |
| [design/charter-workspace-v2.zh.md](design/charter-workspace-v2.zh.md) | Active | 0.2.0 / 0.3.0 / 0.3.1 / 0.3.2 | 工作区、提案时间线、依赖；专题范围。 |
| [design/charter-dependency-graph-v1.zh.md](design/charter-dependency-graph-v1.zh.md) | Active | 0.2.2 / 0.3.1 / 0.3.2 | 客户端依赖关系图形视图；源码已在 0.2.2 落地，真实浏览器证据已记录；真实 AT 与 W0-1/2/3 仍属 0.3.2 门禁。 |
| [design/charter-gui-v1.zh.md](design/charter-gui-v1.zh.md) | Active | 0.3.0 / 0.3.1 / 0.3.2 | 全栏目 GUI 全面重构：设计系统、IA/路由、Change Set 合同、Pane/store 拆分、证据门禁；视觉语言已冻结（文档感）：[design/mockups/](design/mockups/README.md)。 |
| [design/charter-draft-extraction-v1.zh.md](design/charter-draft-extraction-v1.zh.md) | Active | 0.3.3（已发布） | 契约草案抽取质量与自动中英文语言跟随：语义保全切分、近重复折叠、结构化候选与稳定 ref、宿主模型后台分批翻译、每批重试/partial 回退与可选专用模型；已随 0.3.3 于 2026-11-24 发布。 |
| [design/charter-draft-calibration-v1.zh.md](design/charter-draft-calibration-v1.zh.md) | Historical | 0.3.4（已发布） | 契约草案校准补丁线 v8 + v9 契约性门禁：本地覆盖账本 + 自适应分批 + 受限并发 + 单批拆批重试 + 跨批 Host 归并、objective/交付物配额与非契约过滤；v7 单次调用因真实 10 轮 Web case 默认 max-tokens 失败且候选截断，改为本方案。`ctx.llm` opt-in + consent（多批调用披露 v2），零 record schema/prompt/工具面变更；保留已发布的 0.3.3 语言归一作为独立回退；复用 0.3.3 抽取/翻译基座。定位约束：不声称提升模型长程任务完成率。 |
| [design/charter-execution-v1.zh.md](design/charter-execution-v1.zh.md) | Active（0.4.0 已发布） | 0.4.0（范围已冻结 2026-12-08） | 完整契约功能升级：readiness/ready queue、停滞检测、执行记忆（decision/environment/evidence/progress proposal，record schema v3 + 迁移 + downgrade fence）、关系持续建设（pending relation 与生命周期级联；草案期候选边/维护诊断细化移至 0.4.x）、压缩增量草案——每次压缩自动采集、审阅后增补已有契约（首要能力域）、历史补全草案、条件式 LLM assessor；执行类 A/B 指标；E1–E5 全部为发布门禁。 |
| [design/charter-execution-e0-v1.zh.md](design/charter-execution-e0-v1.zh.md) | Active（0.4.0 已发布） | 0.4.0 E0（冻结详细设计；实现已落地） | 0.4.0 详细设计冻结：Q1–Q15 决策、record schema v3 形状、op/wire 清单、prompt 投影规格、迁移 fixture 计划。实现随 0.4.0 功能提交落地。 |
| [design/charter-05x-series.zh.md](design/charter-05x-series.zh.md) | Proposed | 0.5.0 / 0.5.1 / 0.5.2（提案） | `0.5.x` 系列统筹总纲（方案 A）：面向 DeepSeek 长程任务的事实引导、目标引导/防提前终止与自适应提前压缩协同架构、DSH 0.3 能力映射、KV 缓存纪律与 A/B 体系。 |
| [design/charter-memory-050.zh.md](design/charter-memory-050.zh.md) | Superseded | 0.5.0（旧版基座） | 原 `0.5.0` 事实记忆闭环与 Record Schema v4 方案；已被 [2026-12-22-charter-050-redesign.zh.md](history/2026-12-22-charter-050-redesign.zh.md) 扩展并替代。 |
| [design/charter-memory-050-e0.zh.md](design/charter-memory-050-e0.zh.md) | Superseded | 0.5.0 E0（旧版冻结稿） | 原 `0.5.0` E0 详细设计基座（后端 v4 数据与迁移语义继续沿用）；GUI 与项目记忆范围见 [2026-12-22-charter-050-redesign.zh.md](history/2026-12-22-charter-050-redesign.zh.md)。 |
| [design/charter-guidance-051.zh.md](design/charter-guidance-051.zh.md) | Implemented — pending release acceptance（本地验收通过） | 0.5.1（`feat/0.5.1`） | `0.5.1` 两主栏 IA 收口 + 目标引导强化、长程尾锚重注与有界防提前终止（零 Schema 变更：静态插件协议、`readiness` 转正、`agent/pre-step` 尾锚重注、`agent/turn-stopping` 软性收工复核护栏与执行类 A/B 门禁）。 |
| [design/charter-compaction-052.zh.md](design/charter-compaction-052.zh.md) | Proposed | 0.5.2（提案） | `0.5.2` 自适应提前压缩与抗语义退化闭环（零 Schema 变更：权威 `usage`/`contextWindow` 压力感知、缓存友好型双阈值/里程碑触发宿主 `ctx.compaction`、压缩前后事实保全与重锚闭环、`off`/`advisory`/`auto` 模式）。 |
| [design/version-roadmap.md](design/version-roadmap.md) | Active | 全版本线 | 范围与版本权威；中文为 normative。 |
| [design/compatibility.md](design/compatibility.md) | Active | 已声明 DSH 版本 | 兼容声明与矩阵。 |
| [history/2026-10-19-charter-design-v1-review.md](history/2026-10-19-charter-design-v1-review.md) | Historical | 0.1 | 冻结的 v1 设计评审。 |
| [history/2026-10-27-release-0.1.0-rc.5-plan.md](history/2026-10-27-release-0.1.0-rc.5-plan.md) | Historical | 0.1.0-rc.5 | 已完成并冻结的 rc.5 稳定化方案。 |
| [history/2026-12-20-charter-043-plan.zh.md](history/2026-12-20-charter-043-plan.zh.md) | Historical | 0.4.3（已发布） | 0.4.3 补丁线：W6 tier-1 视觉修订、`charter_propose` 事实提案通道（Review Center 接通）与 E3 关系维护诊断收口。 |
| [history/2026-12-22-charter-050-redesign.zh.md](history/2026-12-22-charter-050-redesign.zh.md) | Historical | 0.5.0（2026-12-22 已发布） | `0.5.0` 完整重构方案：项目级跨会话共享记忆（`dsh_charter_projects_v1`）、中英文闲聊过滤、多 Agent `agentRole` 归属、`charter.css` 从零重写（自防护圆角、层阶底色、人话文案）与现代贝塞尔依赖关系图；17 版 `compat-matrix` PASS、Desktop 人工验收通过后发布。 |
| [research/charter-research.md](research/charter-research.md) | Historical | 调研快照 | v1 调研事实；不作为当前决策。 |
| [research/2026-11-24-calibration-ab/report.md](research/2026-11-24-calibration-ab/report.md) | Active | 0.3.3 / 0.3.4 校准 | 真实 10 轮 Web A/B：0.3.3 baseline、v7 默认/调优、v8 自适应分批；v8 工程门禁证据。 |
| [research/2026-11-24-calibration-ab/v10-review-remediation.md](research/2026-11-24-calibration-ab/v10-review-remediation.md) | Historical | 0.3.4（已发布） | v10 发布审查修复：Remote 业务错误信封、objective/conflicts 溯源、wire 诊断、contractness 豁免、degraded parts 重映射与文档对齐。 |
| [verification.md](verification.md) | Active | 当前树 | 证据记录、计数与矩阵结果。 |
| [releasing.md](releasing.md) | Active | 当前版本线 | 发布流程。 |
| [user-guide.md](user-guide.md) | Active | 当前版本线 | 安装与使用指南。 |
| [release-notes/0.1.0-rc.5.md](release-notes/0.1.0-rc.5.md) | Historical | 0.1.0-rc.5 | 已发布 npm 版本的发布说明。 |
| [release-notes/0.1.0-rc.6.md](release-notes/0.1.0-rc.6.md) | Historical | 0.1.0-rc.6 | 已发布并验收的发布说明。 |
| [release-notes/0.2.0.md](release-notes/0.2.0.md) | Historical | 0.2.0 | 已发布 npm 版本和 GitHub Release。 |
| [release-notes/0.2.2.md](release-notes/0.2.2.md) | Historical | 0.2.2 | 已发布 npm 版本和 GitHub Release；依赖图与冲突二次确认。 |
| [release-notes/0.2.1.md](release-notes/0.2.1.md) | Historical | 0.2.1 | 已发布 npm 版本和 GitHub Release。 |

## 维护规则

- 新增、重命名文档必须同时更新索引和链接。
- 历史文档冻结；只修链接/状态，不改结论。
- `docs/` 内使用相对链接；发布文档不要链接 `docs/archive/`。
- 方案完成后从 `docs/design/` 移入 `docs/history/`，并加日期前缀。
- 设计被替代时，先给旧文档标 `Superseded` 并链接新文档，再实施新方案。
