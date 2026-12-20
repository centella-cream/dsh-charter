# `dsh-charter` 0.5.0 方案（会话内记忆深化 · 兼容前沿收口）

> **状态：** `Proposed` —— 0.5.0 功能线方案（2026-12-20 起草，评审后产出 E0 详细设计方可开工）。
> **版本范围：** `0.5.0`（功能线：记忆写入回路完成、记忆收敛、投影控制、跨会话记忆、候选边落地、
> Pane/browser 证据批次）。
> **基准：** 2026-12-20，`main` @ `c7d70e0`（0.4.3 candidate：GUI tier-1 视觉修订、fact 提案通道、
> 关系诊断收口；已发布版本 0.4.2，SHA-256 `9ac50a7b…`）。
> **权威边界：** 版本范围由 [version-roadmap.zh.md](version-roadmap.zh.md) 决定；记忆语义由
> [charter-execution-v1.zh.md](charter-execution-v1.zh.md)（`Implemented —— 待发布验收`）与
> [charter-043-plan.zh.md](charter-043-plan.zh.md)（0.4.3 补丁线）决定；GUI 冻结稿为
> [charter-gui-v1.zh.md](charter-gui-v1.zh.md)。本方案不放宽任何既有红线（模型永不直接写契约、
> pending 不进 prompt、事实不参与依赖图、确定性抽取永不猜依赖）。
> **替代/被替代：** 无 / 无。0.4.x 推迟项（草案期候选边、扫描 fact 候选、关系维护诊断细化已
> 于 0.4.3 收口）在本线归口。
> **专题范围：** M1 记忆写入回路、M2 记忆收敛、M3 记忆投影控制、M4 跨会话记忆、M5 草案期
> 候选边落地、M6 Pane/browser 证据批次、E6 assessor 立项评估（条件不变）。

## 0. 定位

0.4.x 解决了"记忆的存储与生命周期"（decision/environment、facts CRUD、progress 提案、
待审积压诊断）；0.5.0 解决"记忆的完整闭环"——**写入**（模型与扫描可提议带来源 span 的事实）、
**收敛**（矛盾事实自动识别为 supersede 提案、环境事实可自动 stale）、**投影控制**（预算感知的
事实选择替代固定截断）、**跨会话**（同项目旧会话事实的显式导入）。全部写入路径保持
"提案 → 用户接受 → Change Set"纪律，永不自动生效。

## 1. 能力域

### M1 记忆写入回路（完成 0.4.3 E2 收口的后半）

- **历史扫描产出 fact 候选**：扫描 prompt 扩展输出 `decision`/`environment` 候选（携带
  message/summary span）；经 trusted-attachment 附 evidence 落入待审。
- **`charter_propose` facts 携带可选 span 引用**：模型引用 `charter_read` 可见的消息 seq，
  Host 校验 digest 与角色后经 trusted-attachment 附着（防伪造：seq/digest 由 Host 生成）。
- **实现约束（E0' 决策）**：候选解析扩展与冻结的校准解析器共享机制——二选一并冻结：
  a) 校准解析 kind 枚举扩展（触及 0.3.4 冻结合同，需回归 0.3.4 全量 fixture）；
  b) 历史扫描独立解析路径（不复用 `parseCalibrationResponse`）。
- **UI**：facts 卡 evidence 徽章（kind + seq + excerpt 折叠）。

### M2 记忆收敛（防记忆腐化）

- **矛盾事实识别**：校准层扩展——新候选与既有 decision 事实矛盾时产出
  **fact supersede 链提案**（同 kind supersede op 已支持；默认不勾选，独立徽章）。
- **环境事实自动 stale**：注册 validator 探针（如路径/版本探测失败 → 绑定该探针的
  `environment` 条目自动 `validity: stale` + Diagnostics 提示；探针为用户显式配置，
  非后台轮询——遵守"不做后台持续轮询"非目标，探针仅在手动/校准运行时执行）。
- **fact 裁剪建议**：同一主题多条 decision 时提出合并提案（信息性，用户裁决）。

### M3 记忆投影控制

- 决策事实的 prompt 注入从"order 前 16 条"升级为**预算感知选择**：
  pin（用户显式置顶）> 最近 attested > 其余 order 序；超限仍拒绝增长。
- Focus 实验（workspace-v2 §9）的 memory 维度：按 ready queue 相关性注入 environment 子集
  （实验态，`memoryFocus.enabled` 默认关）。
- Diagnostics 记忆清单升级：按 kind / evidence 状态 / staleness 分组视图。

### M4 跨会话记忆

- **模板导出/导入 + 来源绑定**（scope §2.3 既定形态）：导出为显式用户动作
  （产物含 provenance 与 digest），导入产生带 provenance 的 pending 候选。
- 新建会话从同项目旧会话**显式导入事实集**（owner 动作，来源标注原 session，
  逐条可勾选；不自动合并）。

### M5 草案期候选边落地（0.4.x 推迟项归口）

- 校准 prompt v3 + 解析扩展（与 M1 共享机制决策）输出同批候选间的 `requires` 边；
- A/B：0.3.4 冻结 A/B 的增量重跑（候选边开/关对照），预注册后才可默认开启；
- 依赖图候选泳道渲染（charter-dependency-graph-v1 D9/D10 既有）。

### M6 Pane/browser 证据批次

- 渲染测试基建决策（react-test-renderer 已有 → 组件/浏览器证据补齐：facts 编辑/归档、
  progress 审核、delta 手动/重试、history scan、Diagnostics 卡交互）；
- 浏览器/AT 人工验收证据（gui §8 同款）。

### E6 assessor（条件立项，不变）

仅在 M2 确定性收敛上线并证明不足后评估。

## 2. 非目标与推迟

- 通用记忆/知识库/跨项目画像；遥测/上传；
- 后台持续轮询（探针仅手动/显式运行时执行）；
- 自动合并/自动 supersede（全部走提案 → 用户接受）；
- facts 进依赖图或成为前置。

## 3. 验收

- M1/M2：带 span 事实的 apply→fork→stale 全链测试；矛盾提案查准（人工标注样本）；
- M3：投影确定性/fork 等价 fixture；预算超限拒绝增长；
- M4：导出/导入 round-trip；来源绑定不可伪造；导入候选永不自动生效；
- M5：候选边 A/B 预注册执行记录（否则保持默认关）；
- M6：组件/浏览器证据归档；
- 全门禁：check / compat-matrix（含 DSH 0.3.0-rc.2 与未跟踪版本探针）/ package /
  recovery / ui-metrics。

## 4. 发布

按 0.4.x 惯例：元数据原子批次（version/README 截图/CHANGELOG/release notes/SHA/verification）
→ candidate → exact-artifact/recovery smoke → 人工验收 → tag/publish。record schema 不变
（0.4.x 的 v3 延续），无迁移/围栏新增。

## 附录：变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-20 | 创建（Proposed）：0.5.0 功能线——M1 记忆写入回路、M2 收敛、M3 投影控制、M4 跨会话记忆、M5 候选边落地、M6 证据批次；E6 维持条件立项。0.4.x 推迟项在本线归口。 |
