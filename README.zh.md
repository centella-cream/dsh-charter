# dsh-charter

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-centella--cream%2Fdsh--charter-181717?logo=github)](https://github.com/centella-cream/dsh-charter)
[![DSH](https://img.shields.io/badge/DSH-17%20verified%20versions-4b6bfb)](docs/design/compatibility.zh.md)
[![Node](https://img.shields.io/badge/node-%5E22.19%20%7C%7C%20%3E%3D24-339933)](package.json)
[![Status: 0.5.1 release candidate](https://img.shields.io/badge/status-0.5.1%20release%20candidate-yellow)](#状态)

[English](README.md) | 中文

> **压缩会改写历史，但不会改写你的承诺。**

`dsh-charter` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的持久化、用户所有的**双层记忆与会话契约**插件。项目级共享记忆、每会话契约（record schema v4）与执行记忆，让目标、硬约束、交付物、决策、环境事实、证据、只读探针与依赖关系跨压缩保留。0.5.0 还带来全面重写的 Pane 与现代贝塞尔依赖关系图。

![会话契约 Pane](docs/assets/charter-pane-0.5.1.zh.png)

0.5.1 的 Pane 沿用 0.5.0 视觉系统并收敛为「当前契约」「项目记忆与提取」两个主栏，「维护」为工具视图；待审提议置顶于当前契约页。这张合成中文演示图来自真实 Web UI（`0.3.0-rc.4` host + 已安装 0.5.1 构建）：1440×1500 CSS viewport、device scale factor 2、系统深色主题，`.charter-root` 裁剪 1153×1312 CSS（2306×2624 px），版本芯片 `v0.5.1`。

![依赖关系图](docs/assets/charter-graph-0.5.0.zh.png)

重设计的贝塞尔依赖关系图支持焦点、历史、缩放、边类型与上下游子图高亮；图形区仅为增强视图，语义列表与 Change Set 仍是权威操作面。合成中文演示；1440×1600 CSS Web viewport、`.charter-graph` 外扩 12px 裁剪、系统浅色主题（2124×694 px）。

## 状态

- **发布候选：**`0.5.1` — 两主栏 Pane（当前契约 / 项目记忆与提取 + 维护工具视图）与 opt-in 目标引导（静态执行协议、尾锚重注、有界可暂停的收工复核护栏）；零 record schema 变更。**执行类 A/B 尚未运行，因此全部引导开关默认关闭。** 本地人工验收已通过；candidate/promotion 待执行。
- **当前已发布：**`0.5.0` — 双层记忆（项目级共享记忆 + 会话契约 schema v4）、高信号事实捕获与闲聊过滤、`agentRole` 归属、只读探针、链式替代、全面重写的 Pane 与现代贝塞尔依赖关系图；17 版本 DSH 矩阵含 `0.3.0-rc.4`；2026-12-22 发布。
- **上一发布：**`0.4.3` — W6 GUI tier-1 视觉修订、模型事实提案通道与 E3 关系诊断收口；2026-12-20 发布。
- **更早版本：**`0.4.2`（恢复有界兼容范围策略）、`0.4.1`（DSH `0.3.0-rc.2` 兼容补丁）、`0.4.0`（完整契约功能升级）、`0.3.5`、`0.3.4`（opt-in 校准）、`0.3.3`–`0.3.0`。
- **主要 DSH 基线：**`0.3.0-rc.4`；十七个声明版本通过源码矩阵验证。0.5.1 支持 DSH 0.3 / React 19 / Node 24。
- `0.5.0` 已发布；**Plugins** 页面显示本地化标题和带版本号的功能说明，并明确校准的数据发送限制。

## 核心能力

- **双层记忆（0.5.0）。** 项目级共享记忆（`dsh_charter_projects_v1`）与会话契约（`dsh_charter_v1`）互补。Host 在服务端根据 Session 工作区/git 根推导项目键；owner 可将已接受的硬约束、决策与环境事实晋升到项目记忆或移除。项目条目通过标准原子 Change Set 导入当前会话——绝不直接注入 prompt——并保留来源证据与角色供审阅。
- **Record schema v4 与惰性迁移。** v1–v3 记录以零写入投影读取，首次 0.5.0 mutation 单次 CAS 落盘 v4。v4 新增置顶事实、只读探针、链式替代（`proposedSupersedes`），以及可选 `agentRole` / `originProjectEntryId` 归属。已发布的 0.4.x 打开 v4 记录时进入只读 `future-schema` 围栏（允许诊断/导出，禁止 edit/初始化/restore 覆盖）。
- **高信号事实捕获。** 确定性的中英文闲聊过滤器剔除寒暄、确认词与进度问句；消息提案不再自动预填聊天消息；Review Center 披露扫描覆盖率与降级。`charter_propose` 接受仅 pending 的 decision/environment 事实，支持可选 `sourceQuote`（Host 仅在精确唯一命中时附着 span 证据）与 `agentRole`；历史扫描还读取有界 assistant 文本块（每条 ≤ 4 KiB），在旧 DSH 图上优雅降级。
- **确定性置顶引导与事实收敛。** Standing prompt 投影保持确定性：decision 按 `pinned > order` 排序，仅用户显式置顶的 environment 事实（上限 6 条）进入 prompt。链式 supersede 提案（contradiction scan 为 opt-in，默认关闭）与只读工作区探针（`sha256:`/包含文本检查，仅手动触发）帮助维持事实可信；事实永不进入依赖图。
- **Opt-in 目标引导（0.5.1，默认关闭）。** 静态执行协议 system 段（零用户字节、不击穿 KV 缓存）；长程尾锚重注在累计步数或按 UTF-8 字节估算的 token 达阈值后重述目标与就绪交付物；收工复核护栏在模型带着就绪交付物停下时至多续跑 `maxNudgesPerTurn` 次，无进展即熔断，并对取消、外部 steering、done/blocked 提案与会话级暂停退让。引导消息（`source.kind = "charter"`）永不被当作用户事实回收。
- **Review Center 与草案。** 压缩摘要成为只读候选：句边界切分、oversized/truncated 标记、重复折叠、稳定 `d-*` ref 与只读 Apply。重设计的 Review Center 新增项目记忆导入、原文摘录、agent 角色胶囊与扫描披露；低信号消息会被标注且永不默认选中。
- **可选智能校准与语言跟随。** opt-in、consent 门禁的 Host 模型调用通过共享批执行底座聚合/改写候选（`c-*`），显示 uncertain/merged/split 来源与“用原文”。语言跟随在后台有界分批翻译；可配置专用路由。
- **执行契约、诊断与关系图。** ready/waiting/blocked 投影、停滞诊断、进度提案、关系诊断/覆盖度，以及人话化重设计的诊断页。现代贝塞尔依赖关系图支持焦点、历史、缩放、边状态与子图高亮；语义列表仍是权威操作面。
- **按设计有界。** 上下文/条目/记录/操作预算可见；溢出变成 pending proposal 或显式拒绝，从不静默截断。模型对会话契约与项目记忆都没有写入路径。

## 安装

当前发布候选是 `0.5.1`；promotion 前最新已发布版本仍为 `0.5.0`：

```bash
# npm promotion 前：使用精确候选 artifact
dsh plugin --profile web add ./dsh-charter-0.5.1.tgz
# promotion 完成后：
dsh plugin --profile web add dsh-charter@0.5.1
```

Desktop 使用 **Plugins → Install/Update**（支持本地 tarball 的构建可导入）。可复现 profile 请固定精确版本；不要绕过兼容门禁安装未声明的旧版。

### 更新与回滚

使用精确版本或本地 tarball 更新。client bundle 可通过 profile 热替换；如果安装结果已成功但新的 Host service/Remote 方法仍未生效，重新加载 Host 或 Desktop 一次即可。完整退出/重启只是兜底，不是客户端改动的默认要求。**回滚：** 安装上一个精确版本（`0.5.0`）。0.5.1 没有 record schema 变更，0.5.0 可读取其写入的全部记录。若继续回滚到 0.4.x：0.5.0 以零写入投影读取 v1–v3 记录，并在首次 mutation 时落盘 schema v4；0.4.x 打开 v4 记录时进入只读 `future-schema` 围栏（允许诊断/导出，拒绝 edit/初始化/restore 覆盖）。如果回滚后的旧版本需要编辑某条 v4 记录，请先导出备份。

### 要求

- DSH 版本见[兼容矩阵](docs/design/compatibility.zh.md)；主基线 `0.3.0-rc.4`。
- Node.js `^22.19.0 || ^24.22.3 || >=26.13.1`。
- Web 或 Desktop profile；`0.2.1+` 才具备 per-Peer Remote authorization。

## 快速开始

1. 在 DSH 打开 Session，切到「会话契约」。
2. 「当前契约」先列待审提议，再按目标、交付物、硬约束、执行路径、执行事实呈现；「项目记忆与提取」承载项目记忆、消息提案与历史扫描；「维护」（顶部按钮）承载存储、恢复与验证器。空会话显示单张引导卡。
3. 当同一仓库的其他会话需要复用已接受的决策/环境事实时，可将其晋升到项目记忆；在「项目记忆与提取」通过 Change Set 导入项目条目，并在目标工作区重新绑定探针。
4. 检查 Change Set 后原子 Apply。可将需要优先进入 standing prompt 的事实置顶（decision 按 `pinned > order`；置顶 environment 上限 6 条）。
5. 压缩后的 Session 在「项目记忆与提取」审阅草案与扫描覆盖度；只接受/应用你确认的内容。

## 配置

默认值在 `cordis.patch.yml`，在 profile config 覆盖同名键。常用配置：

```yaml
- id: charter
  config:
    maxPromptBytes: 8192
    maxObjectiveBytes: 4096
    maxItemBytes: 1024
    contextOrder: 130
    languageFollow: true
    languageFollowTimeoutMs: 60000
    deltaCollection:
      enabled: true
      extractFacts: true
      maxFactCandidates: 6
    historyScan:
      enabled: true
      includeAssistantText: true
    factConsolidation:
      contradictionScanEnabled: false
    guidance:                   # 0.5.1 opt-in；A/B 尚未执行
      protocolEnabled: false
      reanchor:
        enabled: false
        minSteps: 8
        minTokens: 16000
    completionGuard:
      enabled: false
      maxNudgesPerTurn: 2
      maxNoProgressNudges: 1
    readiness:
      enabled: false
    # 可选专用翻译路由：
    # languageFollowProvider: your-provider
    # languageFollowModel: your-fast-model
    calibration:
      enabled: false
      consentVersion: 0
      maxCandidates: 32
      batchCandidates: 8
      maxOutputTokens: 4096
      maxConcurrency: 3
```

| 字段 | 默认 | 说明 |
| --- | ---: | --- |
| `maxPromptBytes` | 8192 | 契约 contribution 的 UTF-8 预算 |
| `maxObjectiveBytes` | 4096 | objective 字节预算 |
| `maxItemBytes` | 1024 | 单条文本预算 |
| `maxItems` / `maxPendingItems` | 512 / 512 | 条目/pending proposal 上限 |
| `maxOps` / `maxRecordBytes` | 1024 / 1048576 | 单次 Apply 操作数/记录预算 |
| `contextOrder` | 130 | runtime context 排序 |
| `languageFollow` | true | 跟随当前 `zh`/`en` DSH 界面语言 |
| `languageFollowTimeoutMs` | 60000 | 后台翻译批次等待上限 |
| `languageFollowProvider` / `.model` | 未设置 | 可选专用翻译路由 |
| `calibration.enabled` | false | opt-in 智能草案校准 |
| `calibration.consentVersion` | 0 | 已确认披露版本；阅读披露后设为 `2` |
| `calibration.provider` / `.model` | 未设置 | 可选专用校准路由 |
| `calibration.maxCandidates` | 32 | 全局校准候选上限 |
| `calibration.batchCandidates` | 8 | 单批候选数 |
| `calibration.maxOutputTokens` | 4096 | 单批输出 token 上限 |
| `calibration.maxConcurrency` | 3 | 并发批数 |
| `calibration.maxTotalOutputTokens` | 16384 | 单次校准总输出预算 |
| `calibration.timeoutMs` / `runTimeoutMs` | 45000 / 120000 | 单批/整次超时 |
| `deltaCollection.extractFacts` | true | 与草案增量并行抽取 pending decision/environment 事实候选（0.5.0；仅 pending） |
| `deltaCollection.maxFactCandidates` | 6 | 单份摘要独立事实候选上限 |
| `historyScan.includeAssistantText` | true | 扫描与 sourceQuote 反查包含有界 assistant 文本块（每条 ≤ 4 KiB）；不可用时降级为 user+summary |
| `factConsolidation.contradictionScanEnabled` | false | opt-in 矛盾扫描以提案 supersede 目标；precision gate 通过前保持关闭 |
| `guidance.protocolEnabled` | false | 0.5.1 静态执行协议 system-prompt 段（零用户字节）；A/B 前为 opt-in |
| `guidance.reanchor.enabled` | false | 0.5.1 在 `agent/pre-step` 追加尾锚提示 |
| `guidance.reanchor.minSteps` / `.minTokens` | 8 / 16000 | 尾锚阈值（下限 3 / 4000；token ≈ UTF-8 载荷字节 ÷ 4） |
| `completionGuard.enabled` | false | 0.5.1 在 `agent/turn-stopping` 的有界收工复核护栏；可按会话暂停 |
| `completionGuard.maxNudgesPerTurn` / `.maxNoProgressNudges` | 2 / 1 | 单回合续跑上限（1..5）/ 无进展熔断（1..2） |

校准按有界批次把压缩草案文本与当前契约条目发送到配置的 provider/model；调用计入模型用量（含 reasoning tokens）。结果始终是待审提案，接受前不进入 standing prompt；缓存仅在内存。启用前必须在审阅中心阅读披露。

## 兼容性

| DSH 版本 | 状态 |
| --- | --- |
| `0.1.7-rc.2` | 支持（最低版本） |
| `0.2.0-rc.1` / `0.2.0-rc.2` | 支持 |
| `0.2.1-rc.1` … `0.2.1-rc.5` | 支持 |
| `0.2.2-rc.1` … `0.2.2-rc.5` | 支持 |
| `0.3.0-rc.1` | 支持 |
| `0.3.0-rc.2` | 支持（上一基线） |
| `0.3.0-rc.3` | 支持 |
| `0.3.0-rc.4` | 支持（主基线） |
| `0.3.0-alpha.1` | 不支持 |

精确 `dshReleases`/peer 列表是矩阵验证支持集（17 个版本）；`engines.dsh` 使用有界 0.3.x 范围，未来 0.3.x 无需插件重建即可准入。0.5.1 在全部 17 个声明 DSH 图上保持 schema v4 与项目记忆域兼容；0.4.x 记录可通过惰性投影读取。DSH 0.3 要求客户端 React 19 与 Node 24.22.3+。详见[兼容性](docs/design/compatibility.zh.md)。

## 安全与隐私

- 用户文本保持 user-role；模型没有写入能力。
- 校准和语言归一都是显式模型调用；插件不新增遥测或上传路径，凭据留在 DSH。
- 语言跟随会使用配置的会话/专用模型；设置 `languageFollow: false` 可避免该调用。
- 会话记录存于 `dsh_charter_v1`；项目共享记忆存于 `dsh_charter_projects_v1`，由服务端按仓库/工作区根隔离。只有 owner 能晋升或移除项目条目；模型对两个域都无写入路径。项目条目通过审阅后的 Change Set 导入，绝不静默注入。
- 只读探针只比较工作区相对文件的摘要或文本包含；不存在 shell/子进程探针，也不存在后台轮询。
- 导出/恢复是 owner-only maintenance；回滚前请阅读 schema v4 围栏说明。
- 安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 开发

```bash
npm ci
npm run check                    # typecheck + build + smokes + Vitest + token gate
npm run verify:ui-metrics -- --gate=final
npm run smoke:package
node scripts/verify/recovery-smoke.mjs --artifact dist/dsh-charter-<version>.tgz --sha256 SHA256SUMS
node scripts/verify/compat-matrix.mjs --versions all
node scripts/verify/compat-matrix.mjs --refresh   # devDependencies 变更后重新生成 tracked lockfiles
```

见 [CONTRIBUTING.md](CONTRIBUTING.md)、[verification](docs/verification.md) 和[发布流程](docs/releasing.md)。Public CI 在 Node 22.19.0/24 上运行 check 与 package smoke；exact-artifact、兼容性和浏览器/Desktop 门禁独立执行。

## 文档

- [用户指南](docs/user-guide.zh.md)
- [版本与路线](docs/design/version-roadmap.zh.md)
- [结构化抽取设计](docs/design/charter-draft-extraction-v1.zh.md)
- [草案校准设计](docs/design/charter-draft-calibration-v1.zh.md)
- [兼容矩阵](docs/design/compatibility.zh.md)
- [文档索引](docs/README.zh.md)

## License

MIT，见 [LICENSE](LICENSE)。
