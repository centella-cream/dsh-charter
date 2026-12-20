# `dsh-charter` 0.4.3 补丁线方案（GUI 视觉修订 · 记忆提案通道 · 关系诊断收口）

> **状态：** `Proposed` —— 0.4.3 补丁线具体方案（2026-12-20 起草，评审后开工）。
> **版本范围：** `0.4.3`（补丁线：GUI 视觉修订 + 0.4.x 遗留收口 + 记忆提案通道第一步）。
> **基准：** 2026-12-20，`main` @ `80e3239` 后继（0.4.2 已发布，SHA-256 `9ac50a7b…`）。
> **权威边界：** 版本范围由 [version-roadmap.zh.md](version-roadmap.zh.md) 决定；GUI 冻结稿为
> [charter-gui-v1.zh.md](charter-gui-v1.zh.md)（§4.9 交互合同、§5.7 画布不变——本线为
> **gui-v1 数值修订案**，不改布局结构、不改交互合同、不改冻结范围语义）；记忆语义由
> [charter-execution-v1.zh.md](charter-execution-v1.zh.md)（`Implemented —— 待发布验收`）决定。
> **用户输入（2026-12-20）：** 现有 UI "排版、框体、字体、杂乱 tab" 需要全面优化——本线以
> gui-v1 冻结意图（文档感）为基准做视觉修订；结构性重排（gui-v2）不在本线。
> **替代/被替代：** 无 / 无。
> **专题范围：** R1 GUI Tier-1 视觉修订；R2 `charter_propose` 事实提案通道（记忆写入回路第一步）；
> R3 关系维护诊断细化（正式收口 E3 推迟项）；R4 文档与指南。

## 0. 背景

0.4.0–0.4.2 已发布（E1–E5 按收窄范围完整落地；compat 15 版本声明、门禁全绿）。用户反馈与
CSS 实测（`charter.css` 4438 行 / 110 类族 / 47 带框样式 / `xxxs-11` 字号 73 处）确认六类视觉
问题：①11px 为事实主力字号、卡片标题仅 14px，层级塌陷；②全部内容装框、卡中卡嵌套；
③三层导航（外层 tab / 3 区域 tab / 8 section 锚点）视觉同质；④每行 11px 元数据三连噪音；
⑤gui-v1 的"文档感"意图被 960px 卡式实现吞掉；⑥mono 字体通道仅一处使用。

另：0.4.x 正式推迟项中，关系维护诊断细化与 facts evidence 写入路径（第一步）具备补丁线
体量，随本线收口。

## 1. R1 GUI Tier-1 视觉修订（gui-v1 数值修订案）

**约束**：只改 `charter.css` 数值与个别类名映射；不改 JSX 结构、不改 aria/键盘合同、
不改 token 来源（继续跟随宿主 `--dsw-*` 主题，暗色模式自动跟随）。改动清单（前 → 后）：

| # | 位置 | 前 | 后 | 理由 |
| --- | --- | --- | --- | --- |
| T1 | `.charter-card` padding | 8px 12px | 14px 16px | 卡片呼吸（41 处卡样式同步） |
| T2 | `.charter-card` margin-bottom | 12px | 16px | 4px 间距网格 |
| T3 | 卡片标题 h3 | s-14 / 600 | base-16 / 600，去前置 kicker（仅 bootstrap 卡保留） | 标题层级 |
| T4 | meta/hint 字号 | xxxs-11 | xxs-12（73 处中约 55 处） | 11px 仅保留 badge/meter 内文/角标 |
| T5 | 区域 tab | xs-13 | s-14 / 600（active 加重） | tab 可读性 |
| T6 | 嵌套框（proposal/composer/inline-editor/batch） | `--charter-border` + surface | `--charter-border-soft` + `--charter-surface-2`，去强边框 | 边框降级，框中卡分离 |
| T7 | excerpt/seq/id/路径/pre | 比例字体 | `var(--ds-font-family-code)` | mono 语义 |
| T8 | 混合状态样式（`.charter-hint.charter-notice--warning`） | 类名拼贴 | 独立 `.charter-warningline` 样式 | 状态语言统一 |
| T9 | 空状态行 | 纯文字 | 图标位 + 主文案 + 动作（轻量结构，复用 charter-empty-state） | 空状态可读 |
| T10 | `.charter-actionbar` padding | 8px 12px | 10px 14px | 与卡片节奏一致 |

**不做（gui-v2 候选，非本线）**：布局重排（Review 9 卡分 3 组）、导航层级收敛、宿主字体
家族选择、Focus/记忆投影控制。

**验收**：前后截图（Workspace/Review/Diagnostics × 明暗 × 中英，真实环境）；键盘走查
（aria/焦点合同零变化）；`verify:ui-metrics --gate=final` PASS；gui-v1 §4.9 合同逐条对照。

## 2. R2 记忆提案通道：`charter_propose` 支持 decision/environment（E2 收口第一步）

- **tool.ts**：`items[].kind` enum 扩展 `decision | environment`；描述更新
  （"facts: decisions already made / environment facts; never prerequisites, never join the graph"）。
- **service.proposeFromAgent**：放行 fact kind（不携带 progress/requires）；pending-only
  授权不变（agent-tool `item.propose` 已放行全 kind）；batch provenance agent-tool 不变。
- **UI**：Review Center 待审列表四 kind 标签已就绪（`kinds.decision`/`kinds.environment`）；
  facts 审核行补 **恢复/归档/编辑** 已有——无需新组件。
- **evidence 说明（P2-5 收口）**：agent 事实的 provenance = agent-tool batch（诚实标签）；
  携带消息 span 的 fact 候选（扫描/校准扩展）仍为 0.4.x/0.5.0——不在本线。
- **模型可见性**：工具能力 additive 扩展，README/工具描述披露；不涉 prompt 投影，不设 A/B。

**验收**：host 测试——fact 提案 → pending → accept → standing（decision/environment 各一）；
非 fact 误用（requires 指向 fact）拒绝；描述/披露文本进 README。

## 3. R3 关系维护诊断细化（正式收口 E3 推迟项）

- **边失效提示**：staging `item.supersede / item.archive / item.reject / item.purge` 时，
  Change Set 面板列出受影响条目（依赖 `dependencyProjection` 反向边：`requires` 含目标者
  + `proposedRequires` 含目标者），提示"该操作影响 N 条依赖关系"。
- **关系覆盖度信号**：Diagnostics 执行诊断卡新增信息性行——active deliverable 零入边/零出边
  比例（只提示不门禁）。
- 完成后：scope §1.4(d)/状态头推迟清单将"关系维护诊断细化"标记为**已收口**（候选边仍 0.4.x）。

**验收**：受影响边计算纯函数测试；staging 提示 UI 手测；覆盖度数值测试（全连/零边样例）。

## 4. R4 文档

- user-guide（en/zh）：0.4.3 章节——视觉修订说明、fact 提案（模型）审核、关系诊断；
- scope/E0 状态头与推迟清单同步（R3 收口、R2 部分收口）；
- CHANGELOG（en/zh）0.4.3 条目起草。

## 5. 明确不做（0.4.3 非目标）

- 草案期候选边（依赖校准 prompt v3 + 0.3.4 冻结 A/B 重跑——独立立项）；
- 历史扫描产出 fact 候选（依赖冻结校准解析器 kind 扩展——0.5.0 M1 后半）；
- gui-v2 结构重排（Review 分组/导航收敛/宿主字体家族——另行提案）；
- Pane 渲染测试基建（发布证据批次，需依赖决策）；
- 发布元数据（candidate 前原子批次）。

## 6. 测试与门禁

- 单测：fact 提案通道（host）、受影响边计算（core）、覆盖度数值（core）；
- 全门禁：`npm run check`（typecheck/build/Vitest/smoke/token）、`compat-matrix --versions all`
  （15 版本——peer ranges 不变，预期全 PASS）、`smoke:package`、`recovery-smoke`、
  `ui-metrics --gate=final`；
- **digest 重录**：实现完成后重新打包，更新 `SHA256SUMS-0.4.0-implementation` → 改名
  `SHA256SUMS-0.4.3`（或按冻结流程），recovery-smoke 对新 artifact 复跑；
- 发布：0.4.3 原子元数据批次（version/CHANGELOG/release notes/verification）→ candidate
  → 人工验收 → tag/publish。

## 7. 实施阶段

| 阶段 | 内容 | 退出 |
| --- | --- | --- |
| G1 | R1 CSS 修订（T1–T10）+ 截图对比 | ui-metrics PASS；截图供人工确认 |
| G2 | R2 fact 提案通道 + 测试 | 提案→pending→accept→standing 全链测试绿 |
| G3 | R3 诊断细化 + 测试 | 边计算/覆盖度测试绿；scope/E0 收口记录 |
| G4 | R4 文档 + digest 重录 + candidate 准备 | check/matrix/recovery/ui-metrics 全绿；人工验收 |

单分支 `feat/0.4.3`，每阶段独立提交、门禁全绿才推进。

## 附录：变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-20 | 创建（Proposed）：GUI Tier-1 视觉修订（T1–T10）+ 记忆提案通道（R2）+ 关系诊断收口（R3）+ 文档（R4）；候选边/扫描 fact 候选/Pane 基建/发布元数据明确不在本线。 |
