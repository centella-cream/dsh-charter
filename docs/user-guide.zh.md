# `dsh-charter` 使用与运维指南

[English](user-guide.md) | 中文

> **状态：** Active — 当前操作记录。
> **版本范围：** 当前发布候选 `0.5.1`（2026-12-22）；最新已发布 `0.5.0`（2026-12-22）；上一发布 `0.4.3`（2026-12-20）。
> **基准：** 2026-12-22

本文面向安装和使用插件的用户。设计约束见[设计规格](design/charter-design-v1.zh.md)，版本差异见
[兼容矩阵](design/compatibility.zh.md)。

## 1. 安装前检查

```bash
dsh --version                  # 需要兼容矩阵中的版本；推荐 0.3.0-rc.4
node --version                 # ^22.19.0 || ^24.22.3 || >=26.13.1
dsh --profile web --dump-config | grep -n "charter" || true
```

如果 profile 是 Web 或 Desktop，插件会注册：

- Host 服务 `charter`；
- Remote 服务 `charterRemote`（namespace `charter`）；
- 只读工具 `charter_read`；
- 浏览器侧 `dsh-charter/client.js` 和会话头部的「会话契约」/「Charter」标签页。

## 2. 安装

> **安装渠道。** 当前发布候选是 `0.5.1`；最新已发布版本是 `0.5.0`（npm `latest`/`next`），GitHub Release `v0.5.0`。

### 2.1 环境要求

- DSH：只支持[兼容矩阵](design/compatibility.zh.md)中列出的版本——从 `0.1.7-rc.2` 到 `0.3.0-rc.4` 共 17 个已验证版本（主基线 `0.3.0-rc.4`）。`engines.dsh` 放行未来 `0.3.x` 无需插件重建，peer 范围保持精确以适配 npm prerelease 解析；完整 per-Peer Remote 资源授权要求 `0.2.1+`。
- Node.js **`^22.19.0 || ^24.22.3 || >=26.13.1`**。
- Web 或 Desktop profile。

### 2.2 离线 / 本地 tarball 回退

```bash
# 离线 / 精确 artifact
npm pack dsh-charter@0.5.1
dsh plugin --profile web add ./dsh-charter-0.5.1.tgz
```

Desktop 若支持本地插件导入，可在 Plugins 页面安装同一个 tarball；否则通过 Desktop profile 自己的包管理器
安装（`dsh plugin --profile desktop` 会被 Electron app 拒绝）。profile 依赖是本地 `file:` 路径。registry 可达时
优先使用 §2.3 的 npm 安装。

### 2.3 npm / Registry 安装（推荐）— Web profile 按版本或 tag

```bash
dsh plugin --profile web add dsh-charter@0.5.0   # 最新已发布精确版本
dsh plugin --profile web add ./dsh-charter-0.5.0.tgz # 精确 tarball 回退
```

最新已发布版本是 `0.5.0`；请使用精确的 `0.5.0`。stable promotion 会同时移动 npm `next`/`latest`（npm 保留 `latest` tag，
由项目决定其指向；这是我们的策略，不是 npm 的强制要求）。只有 registry 不可达或候选验证时才使用离线 tarball 回退。固定明确版本
可以让 profile 可复现。

重启 `dsh web`，或让 HMR 重新组合 profile，然后刷新页面。profile 的 `package.json` 会增加依赖和 bundle
选择：

```json
{
  "dependencies": { "dsh-charter": "0.5.1" },
  "dsh": { "profile": { "bundles": ["...", "dsh-charter"] } }
}
```

安装时 pnpm 可能提示缺少 `@deepseek-ai/dsh-*` peer。这些包由 DSH 运行时提供，不需要装进 profile；以 DSH 的
peer 兼容检查结果为准。

### 2.4 Registry 渠道 — Desktop Plugins

如果你的 Desktop 版本已接入公开插件目录，且包已发布到该目录，打开 **Desktop → Plugins**，搜索
**`dsh-charter`**，点击 **Install**。已安装时点击 **Update**；Desktop 管理插件生命周期并热更新 bundle。
否则使用 tarball 路径。

### 2.5 存储与恢复

打开 **存储与恢复** 标签（位于 **上下文** 之后），可查看结构化记录状态、revision、lifecycle、短记录 digest 与超预算
标记。

- **导出**：下载完整记录归档（identity、当前快照、有界历史、mutation 与 maintenance 回执）。归档包含会话契约
  文本，属敏感数据。
- **恢复**：Host 自动保留最近 5 份归档缓存，Pane 直接列出并预览 health/revision/lifecycle/digest，Host 在写入前
  再次完整校验，且需要第二次确认；不需要先下载。仅对 `absent-unconfirmed` 或 `invalid` 目标提供恢复；健康
  记录不能被覆盖。
- **高级导入**：只接受本地 JSON 归档（绝不接受 URL 或 Host 路径），用于另一台机器导出的归档或缓存出现前
  保存的旧文件；同样经过完整校验和二次确认。
- **下载**仅用于外部校验、审计或备份，与恢复解耦；恢复不依赖下载。
- **显式空初始化**：仅对 `absent-unconfirmed` 可用，需要破坏性二次确认，因为不可读的外层文档同样表现为缺失。
- `write-uncertain`：存储写入可能已落盘也可能没有。重启 Host 让插件重新加载介质；在此之前该 Session 保持只读。
- 维护操作在 DSH `0.2.1+` 上 owner-only；旧版 DSH 显示能力不可用。不支持跨 Session/lifecycle 恢复、force 导入或
  覆盖健康记录。写入 maintenance 回执的记录会被 rc.2 隔离（保留但不注入/编辑），升级回 rc.3 后可再次读取。

### 2.6 源码开发

源码改动可以链接 checkout 并重新构建：

```bash
dsh plugin --profile web add "$(pwd)"
npm run build
```

浏览器入口是构建产物，不能直接运行 TypeScript 源码。开发流程见 [CONTRIBUTING.zh.md](../CONTRIBUTING.zh.md)。
不要把源码链接当作普通用户的安装方式。

## 3. 首次使用

新会话的会话契约**默认为空**。插件不会自动把目标或约束写入有效记录；在你设置目标或添加条目之前，模型看不到任何
会话契约上下文。这是刻意设计：只有用户确认的内容才会生效。

如果已有 Session 触发过压缩、且会话契约为空，「会话契约」标签页会自动显示从最近一次可用压缩摘要抽取的**历史草案**（若最新摘要无法产出候选，会回退到更旧的可用摘要）。
检查/编辑草案后点击**应用草案**即可生效。草案本身不会进入 prompt。抽取是确定性的本地计算；当语言跟随开启（默认开启）且草案语言与界面语言不一致时，宿主会通过你配置的模型做一次有界后台翻译——设 `languageFollow: false` 可关闭该调用。没有压缩摘要的 Session
保持普通空状态。

**契约非空之后（0.4.0）：** 每份新的压缩摘要会被自动采集为 Review Center 中的待审草案候选（在待审列表与批次区以 compaction-summary 来源标记），默认不勾选、永不自动生效；采集暂停、落后或降级时会出现「立即采集」提示——降级后重试会临时清除退避与失败上限。应用历史扫描候选后，已由该次手动扫描覆盖的摘要会标记为 delta 已覆盖，自动采集不会立刻为同一段历史再弹出一批；`deltaCollection.enabled: false` 可关闭自动采集；跨语言后台翻译仍由 `languageFollow` 开关治理。

**历史补全扫描**（Review Center 手动入口，`historyScan.enabled` 默认开）：有界深扫本会话消息与摘要，每次扫描都是手动动作并把有界摘录发送给你配置的模型；卡片会显示该披露，只有显式点击扫描才会执行，不会后台运行。设置 `historyScan.enabled: false` 可关闭入口。

**执行事实（0.4.0）：** Workspace 的「执行事实」卡片创建 decision/environment 条目——记录已定的决策或值得随契约保留的环境事实（例如「我们选择了 PostgreSQL」「运行时是 Node 22」）。它们不参与依赖图，可在同一卡片内编辑或归档。

**进度与依赖提案（0.4.0）：** 模型可以对既有交付物提案进度值与前置变更；两者都会以待审条目出现在 Review Center，由你接受或放弃。接受进度提案会更新交付物进度；接受依赖提案会原子地重新校验整张依赖图。

**执行诊断（0.4.0）：** 「诊断」标签页展示就绪队列（也是书面收工标准背后的确定性收工清单）、停滞信号、带逾期标记的待审积压，以及超出 16 条 prompt 上限的决策数量。`readiness.enabled` 额外把就绪队列投影进模型可见 prompt（默认关闭；预注册 A/B 通过前保持关闭）。

**界面视觉修订（0.4.3）：** 保持 gui-v1 文档感布局与键盘/无障碍合同不变，拉大节标题（16px）与选中态区域 tab（14px 加粗）层级、保持 12px 元数据下限、柔化工具卡与内联编辑器边框/留白、清除 Review/Diagnostics 列表行残余框线、为 `D<n>`/`#seq`/revision/扫描来源接入等宽字体，并统一逾期警告与实时状态提示可见性。

**事实提案（0.4.3）：** 模型可以通过 `charter_propose` 提议 decision/environment 事实，以待审条目出现在 Review Center 待审列表（并计入标签页角标，标签为「决策 / 环境事实」）。接受后事实加入执行记忆列表；事实不参与依赖图（携带 `requires` 会被显式拒绝），接受前也不进 prompt。0.4.3 中模型事实的 provenance 为 agent-tool（0.5.0 新增 span 绑定 `sourceQuote` 候选与项目记忆）。

**依赖诊断（0.4.3）：** 暂存 supersede/archive/reject/purge 时会以 `D<n>` 键与摘要列出引用被移除条目的关系（已接受边须在同一 Change Set 中清除或重定向，同批清除后提示自动消退；待审提案随应用自动清除）。诊断页在存在交付物时会报告依赖覆盖——多少交付物参与了排序。

1. 打开任意已开始的会话，会话头部会依次出现「对话」「轨迹」「会话契约」。若没有「会话契约」，先确认 profile 的
   boot graph 包含 `dsh-charter/client.js`，并确认会话不是空白 Session（空白 Session 会隐藏 View 标签栏）。
   「会话契约」标签以稳定的高 order 注册一次，因此排在「对话」「轨迹」和常见插件标签之后。
2. 使用左侧 section 导航：**概览 / 目标 / 硬约束 / 交付物 / 历史草案 / 上下文 / 存储与恢复**。每个栏目都有
   `?` 帮助徽标；悬停或聚焦会显示一句话说明。历史草案始终可见，展示当前 bootstrap 阶段并提供**重新检查**。
   窄窗口下自动变成横向 tab。
3. 在 **目标** 中设置目标。原始目标只写一次。
4. 在 **硬约束** 中添加必须长期可见的约束，例如：
   - `Do not modify migrations/`
   - `Run pnpm test before delivery`
   - `Keep the public API backward compatible`
5. 在 **交付物** 中添加交付物，选择 `not-started` / `in-progress` / `blocked` / `done` / `cancelled`。
   标签名和面板全部文案跟随 DSH 当前语言：中文显示「会话契约」，英文显示 `Charter`。
6. 所有修改先进入草稿，列表会立即显示投影后的结果。**预览上下文** 显示点击**应用**后模型会看到的 user-role
   文本和字节数。
7. **应用** 原子提交。成功后 revision 加一，下一个请求生效。网络失败时保留同一 mutation id，**重试**可以
   安全重放结果未知的写入。
8. 如果期间其他人或另一个标签页提交了修改，面板会保留草稿并提供**将草稿应用到修订 N**；选择它即可基于
   最新 revision 重新提交，或丢弃草稿重新开始。
9. 暂存修改、打开中的行内编辑器和已审阅的历史草案属于 Session 而不是当前挂载的标签页：切到「对话」再回来
   会恢复。只有 应用、显式丢弃或 Session 变化才会清除。

### 3.1 条目操作与替代链

条目操作放在每行的**操作**菜单里（仅可编辑时出现），避免长会话契约产生大量 tab 停靠点。替代项不能再次
归档或替换：请先清除它已替代的前任条目，这会解除后继关联，使后继恢复为普通条目。历史条目默认折叠，使用
**显示 N 条历史条目**检查、恢复或清除。

验证是人工标记：**标记为已验证**记录 `verified（手动标记）`。validator 产生的 `failed`/`unavailable`
是只读状态，原因会显示出来，当前 UI 不能创建这些状态。

### 3.2 状态维度

| 维度 | 值 | 说明 |
| --- | --- | --- |
| `review` | `pending` / `accepted` / `rejected` | 用户新建即 accepted；历史草案溢出导入和显式客户端 `item.propose` 为 pending；模型没有写工具 |
| `lifecycle` | `current` / `superseded` / `archived` | archived 可恢复；superseded 不复活 |
| `verification` | `unchecked` / `verified` / `failed` / `unavailable` | 与 lifecycle 独立 |
| `progress` | 仅 deliverable | 与 verification 独立 |

只有 `accepted + current` 进入 standing 工作集和模型可见 context。`done` 不自动 verified，
`verification.failed` 也不自动归档。当前 MVP UI 只切换 `unchecked`/`verified`；`failed`/`unavailable`
是记录层接受、留给未来 validator 集成的只读状态，不能从当前 UI 创建。

### 3.3 永久清除

archived / rejected / superseded 条目仍计入“全部条目”配额。**Purge** 仅 owner 可执行，会二次确认，并在同一个
原子记录更新中：

- 删除该条目；
- 解除可安全解除的替代链接；
- 清洗近期 history 和 mutation 回执中可能包含的正文。

active accepted/pending 条目会被核心拒绝；只有 archived、rejected 或 superseded 链条目可清除。若后续条目仍
引用它，Purge 会被拒绝；先处理引用方。

### 3.4 只读工具视图

`charter_read` 默认返回 `standing`，返回完整的当前工作集（目标 + 全部 accepted/current 条目，受 record 配额
约束）。`all` 是**有上限的调试视图**，不是当前工作集：它包含 rejected、
archived、superseded 条目，最多返回 64 条 / 32 KiB，并在 `truncated` 中报告省略数量。它不能替代
standing 会话契约，也不应作为常规工作流。

### 3.5 Actor 策略

- `owner`：所有会话契约编辑，包括不可逆的永久清除；
- `user`：普通目标/条目/进度/验证编辑，但不能 `item.purge`；
- `host`：不会通过 Remote edit 路径被接受；内部初始化/fork 使用专门代码；
- agent/model：没有暴露写工具或 edit API。

### 3.6 非 live Session

Web 进程可以只读显示另一个进程中 live 的 Session 的已存会话契约。编辑和历史草案抽取要求 Session 在当前
进程 live；Session 重连后标签页升级为可编辑。因此 `charter.bootstrap` 返回 `not-live`，而不是读取另一个
进程的事件日志。

### 3.7 依赖关系图

Workspace 的依赖卡片包含两个同步部分：

- 图形区：执行车道、候选车道和替代历史车道；
- 紧凑语义列表：始终存在的权威编辑面。

图是透镜，不是第二份存储。图上的添加/删除前置与列表一样只 stage 同一个 `deliverable.requires` Change Set
op；**Apply** 仍是唯一提交点。

键盘与降级：

- `Tab` 只进入图形区一次；`↑/↓/←/→` 沿依赖关系移动，`[`/`]` 遍历所有可见节点与边；`Enter` 打开详情，
  `Esc` 关闭详情或回到列表。
- skip link 可直接把焦点送到语义列表。
- 没有依赖边时显示有界孤立节点网格和“添加前置”提示。
- 孤立节点或可导航图元素过多时隐藏图形区，列表保持完整。

Change Set 引入或加重依赖冲突时，Review/Apply 会列出受影响交付物并要求二次确认；图形只显示同一冲突
状态，不会自动修改 progress 或 lifecycle。

### 3.8 0.5.0 双层记忆、置顶、探针与重设计 Pane

- **项目记忆。** 已接受的硬约束、决策与环境事实可晋升到项目级 `dsh_charter_projects_v1`（仅 owner），并在同一仓库的
  其他 Session 中通过 Review Center 的 Change Set 导入。项目键由 Host 按工作区/git 根推导；模型永远不能写项目记忆。
  导入条目保留来源证据；探针需在目标工作区重新绑定。
- **Schema v4。** 现有 v1–v3 记录通过零写入投影读取，首次 0.5.0 编辑落盘为 v4。v4 新增置顶事实、只读探针、链式替代与
  `agentRole` 归属。0.4.x 打开 v4 记录时进入只读 future-schema 围栏；如需回滚后编辑，请先导出。
- **置顶引导。** 置顶决策以获得更高优先级（`pinned > order`）；至多 6 条用户显式置顶的环境事实进入 standing prompt。
  未置顶的环境事实仍被记录，但不会进入 prompt。
- **闲聊过滤与消息提案。** 中英文寒暄、确认与进度问句会被标记为低信号并从事实候选中剔除。消息提案不会自动预填；请显式
  选择来源消息。Review Center 会披露扫描覆盖度与降级。
- **探针。** 为已接受的环境事实绑定只读检查（工作区相对路径 + `sha256:` 摘要或文本包含）；仅手动运行；不存在
  shell/子进程探针，也不存在后台轮询。
- **重设计 Pane 与关系图。** 工作区/审阅中心/诊断采用人话文案与从零重写的视觉系统；现代贝塞尔依赖关系图是增强视图，
  语义列表仍是权威操作面。
- **项目记忆导入 vs 会话副本。** 导入项目条目会生成普通 Change Set `item.add`；它是会话内快照，不是实时链接，之后项目
  记忆的变化不会修改已有 Session。

### 3.9 0.5.1 两主栏 Pane 与 opt-in 目标引导

- **两个主栏。**「当前契约」显示待审提议收件箱（0 条时隐藏）、目标、交付物、硬约束、折叠的执行路径、执行事实与折叠的
  模型上下文预览；「项目记忆与提取」承载项目记忆导入、消息提案、历史扫描与折叠的归档时间线。存储、恢复、验证器与底层状态
  位于「维护」工具视图（顶部按钮进入，点击「返回当前契约」回到主栏）。
- **目标引导默认关闭。** 预注册的执行类 A/B 尚未运行，仅在评估时显式开启（见 §4）：`guidance.protocolEnabled`（静态执行
  协议，零用户字节）、`guidance.reanchor.enabled`（距上次契约快照累计 `minSteps` 步或 `minTokens` 估算 token——按 UTF-8
  载荷字节 ÷ 4——后重述目标与就绪交付物）、`completionGuard.enabled`（模型在仍有就绪交付物时停下，续跑一次有界提示；单回合
  有上限，无进展即熔断）。
- **逃生阀。** 护栏遇取消、其他待处理 steering、已有 done/blocked/cancelled 进度提案或记录不健康时退让。可在当前契约页的
  引导状态条点击「暂停」停用本会话护栏；暂停仅存于内存，Host 重启后复位。
- **自排除。** 引导消息使用 `source.kind = 'charter'`，不会出现在消息提案中，也不会被历史扫描或来源证据反查采纳。

## 4. 配置

默认值写在 `cordis.patch.yml`。在 profile 的 `cordis.patch.yml` 中覆盖同名项：

```yaml
- id: charter
  config:
    maxPromptBytes: 8192
    maxObjectiveBytes: 4096
    maxItemBytes: 1024
    contextOrder: 130
    languageFollow: true
    languageFollowTimeoutMs: 60000
    # 可选：专用翻译路由；省略则使用当前会话模型
    languageFollowProvider: your-provider
    languageFollowModel: your-fast-model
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
    calibration:
      enabled: false
      consentVersion: 2          # 阅读 v2 披露后设为 2
      maxCandidates: 32
      batchCandidates: 8
      maxOutputTokens: 4096      # 每批
      maxTotalOutputTokens: 16384
      maxConcurrency: 3
      timeoutMs: 45000           # 每批
      runTimeoutMs: 120000
```

| 字段 | 默认 | 说明 |
| --- | ---: | --- |
| `maxPromptBytes` | 8192 | 仅会话契约 contribution 的 UTF-8 预算（不含历史消息、system、tools 和其他 context） |
| `maxObjectiveBytes` | 4096 | 目标文本的 UTF-8 上限 |
| `maxItemBytes` | 1024 | 单条条目文本上限 |
| `maxItems` | 512 | 全部条目存储上限 |
| `maxPendingItems` | 512 | pending 条目上限；设为 `0` 可禁用新提案 |
| `maxRecordBytes` | 1048576 | 单条 Session record（含受限历史/回执）上限；面板中显示 |
| `maxOps` | 1024 | 单次应用 的 op 数 |
| `historyLimit` | 64 | 近期 history 条数 |
| `maxHistoryBytes` | 131072 | 近期 history 字节上限 |
| `mutationLimit` | 128 | 近期 mutation 回执上限 |
| `contextOrder` | 130 | runtime context 排序；默认在 sandbox/approval/subagent 之后 |
| `languageFollow` | true | 按当前 `zh`/`en` DSH 界面语言，通过后续模型归一草案；设为 `false` 可关闭自动模型调用 |
| `languageFollowTimeoutMs` | 60000 | 单批后台翻译等待上限；失败批会拆分并保留源文 |
| `languageFollowProvider` | 未设置 | 可选专用翻译 provider；需同时设置 model |
| `languageFollowModel` | 未设置 | 可选专用翻译模型；两者都不设时使用当前会话模型 |
| `calibration.enabled` | false | opt-in 草案校准；关闭时不发生校准模型调用 |
| `deltaCollection.enabled` | true | 压缩增量草案自动采集（永不自动生效） |
| `deltaCollection.maxCandidates` | 24 | 单次增量 deposit 候选上限 |
| `deltaCollection.maxSummaryBytes` | 65536 | 单摘要抽取输入上限 |
| `deltaCollection.backoffMs` | 60000 | deposit 失败后的退避基数 |
| `deltaCollection.maxAttempts` | 3 | 增量采集降级前的连续失败次数 |
| `deltaCollection.extractFacts` | true | 与草案增量并行抽取 pending decision/environment 事实候选（0.5.0；仅 pending） |
| `deltaCollection.maxFactCandidates` | 6 | 单份摘要独立事实候选上限 |
| `historyScan.includeAssistantText` | true | 扫描/sourceQuote 反查包含有界 assistant 文本块（每条 ≤ 4 KiB）；不可用时降级为 user+summary |
| `factConsolidation.contradictionScanEnabled` | false | opt-in 矛盾扫描以提案 supersede 目标；precision gate 通过前保持关闭 |
| `guidance.protocolEnabled` | false | 0.5.1 静态执行协议 system-prompt 段（零用户字节）；A/B 前为 opt-in |
| `guidance.reanchor.enabled` | false | 0.5.1 在 `agent/pre-step` 追加尾锚提示 |
| `guidance.reanchor.minSteps` / `.minTokens` | 8 / 16000 | 尾锚阈值（下限 3 / 4000；token ≈ UTF-8 载荷字节 ÷ 4） |
| `completionGuard.enabled` | false | 0.5.1 在 `agent/turn-stopping` 的有界收工复核护栏；可按会话暂停 |
| `completionGuard.maxNudgesPerTurn` / `.maxNoProgressNudges` | 2 / 1 | 单回合续跑上限（1..5）/ 无进展熔断（1..2） |
| `readiness.enabled` | false | 将就绪队列投影进模型可见 prompt（A/B 通过前保持关闭） |
| `stall.revisionThreshold` | 8 | 停滞信号触发的无进展 revision 阈值 |
| `historyScan.enabled` | true | 手动历史补全扫描（每次扫描一次模型调用） |
| `historyScan.maxMessages` | 200 | 单次扫描的历史条目上限 |
| `historyScan.maxTotalBytes` | 262144 | 单次扫描的来源字节上限 |
| `calibration.consentVersion` | 0 | 已确认的披露版本；阅读 v2 校准披露后设为 `2` |
| `calibration.provider` / `.model` | 未设置 | 可选专用校准路由；两者都不设时使用会话模型 |
| `calibration.reasoningEffort` | 未设置 | 可选校准路由 reasoning effort |
| `calibration.targetLanguage` | auto | 输出语言：`auto`、`zh` 或 `en` |
| `calibration.maxInputBytes` | 24576 | 校准输入字节上限 |
| `calibration.maxCandidates` | 32 | 全局校准候选上限 |
| `calibration.batchCandidates` | 8 | 单批候选上限 |
| `calibration.maxBatchInputBytes` | 8192 | 单批输入字节上限 |
| `calibration.maxOutputTokens` | 4096 | 单批输出 token 上限 |
| `calibration.maxTotalOutputTokens` | 16384 | 一次校准运行的总输出 token 上限 |
| `calibration.maxConcurrency` | 3 | 同时运行的批数上限 |
| `calibration.retrySplitDepth` | 2 | 失败批对半拆批重试深度上限 |
| `calibration.timeoutMs` | 45000 | 单批超时 |
| `calibration.runTimeoutMs` | 120000 | 整次校准超时 |

模型可见容量只有 `maxPromptBytes`；active 条目数不再单独设上限。存储由 `maxItems`、`maxPendingItems` 和
`maxRecordBytes` 约束。会让 Session 处于 ready 但永久不可编辑的配置值会被抬到文档化最小值，并由 Host 记录 warning。

### 4.1 预算与溢出

「会话契约」标签激活时独占阅读区域：对话框隐藏，未发送的草稿保留；切回「对话」时恢复对话框和草稿。
审批、提问和计划审阅等必须保留的输入位不会隐藏。

标签页显示实时上下文预算条和每个字段的字节计数。任何内容都不会被静默截断：

- 历史草案中的长条目只按句边界拆分；超过单条上限的整句会保留并标记。超限/截断候选会高亮，应用
  保持禁用，直到你编辑或拆分它。
- 目标保持完整。若超过 `maxObjectiveBytes`，草案显示全文和超限提示；请缩短后再应用。
- 候选放不进上下文预算时，能放下的部分直接生效，其余保存为**待审提案**。应用 仍然可用；不会拒绝、
  截断、丢弃或再次摘要。等上下文有余量时再逐条接受提案。
- 目标、单条字节、存储/单批容量仍是硬限制；UI 会显示具体问题，只有这些真实限制会让应用 禁用。

启用 `languageFollow` 且草案语言与 DSH 界面语言不一致时，先立即显示源语言草案；Host 再在后台把当前候选
分批发送给会话模型，并在草案仍未被操作时替换。可在 profile 设置 `languageFollow: false` 保留源语言并关闭
该自动调用；确定性抽取仍然生效。自定义 API 延迟差异较大时，可设置 `languageFollowProvider`/`languageFollowModel` 使用已知较快的专用翻译模型。`languageFollowTimeoutMs` 限制后台等待（默认 60 秒）。

会话契约需要更多空间时，可在 profile 中调高预算。

### 4.2 超预算记录

预算是准入策略，不是记录有效性。若记录已存在后调低上限，受影响的 Session 显示 **超预算（over-budget）** 状态：视图
仍可读取，Host 不把会话契约注入 prompt，面板解释原因。增加内容会被拒绝，而归档、清除、缩短等操作会被允许，直到记录回到预算内。编辑器按旧值比较：objective 或
同 ID item 只要严格变短，即使仍超过上限也可以提交。**上下文** 中会显示 record 上限。

## 5. 数据与隐私

- 正本：`dsh_charter_v1` domain 的 `sessions` 表，每个 Session 一条记录。恢复快照位于 `dsh_charter_archives_v1`
  domain 的 `archives` 表，owner-only，每 Session 最多 5 份；整个 profile 最多 25 份，超出时淘汰最旧快照。
- 记录包含目标、条目（含可选置顶事实、探针、`proposedSupersedes` 与 `agentRole`）、派生 `promptText`/digest、近期 history 和 mutation 回执。
- 项目记忆位于独立 `dsh_charter_projects_v1` domain，由服务端按仓库/工作区根隔离并按项目限流；只有 owner 能晋升或移除。它绝不自动注入 prompt；导入生成普通 Change Set。
- 只读探针只比较工作区相对文件的摘要或文本包含；不存在 shell/子进程执行与后台轮询。
- 0.5.0 记录为 schema v4；0.4.x 以只读 future-schema 围栏打开 v4 记录；如需降级后编辑，请先导出。
- 记录绑定 `createdAt`、`cwd`、`parentSession`，Session id 复用但 lifecycle 不同时会拒绝读取和覆盖。
- 普通日志只记录稳定 id、kind、revision 和错误码，不记录用户正文。
- 模型可见 context 不含 revision、时间、verification、origin、evidence 或计数。

## 6. 降级与故障

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 面板一直 `正在加载会话契约...` | Session 尚未初始化或初始化被阻塞 | 查看 Host 日志中的 `charter:` 行；确认 Session 存活 |
| 插件更新后会话契约面板白屏 | 浏览器 bundle 与 Host bundle 来自不同 revision（尤其手动安装 profile 后） | 完全重启 `dsh web` / DeepSeek Harness，让新 Host 加载；只刷新浏览器可能不会重启 Host |
| `unavailable` + lifecycle mismatch | 同 id 的 Session 换了 lifecycle | 不读取旧记录；新 Session 使用新记录 |
| 面板提示 Session 不在当前 Host / 只读 | 该 Session 属于另一个 DSH 进程（例如 Desktop），尚未在 Web 进程加载 | 在 Web 中新建会话或发送消息使其变为 live；标签页会自动升级为可编辑 |
| `unavailable` + 内部 schema/一致性不合法记录 | 外层 wrapper 可读，但内部 record 出现未知字段、错误结构，或派生 digest/history/state 不一致 | 非法期间不注入；内部记录不合法时保持隔离，原始字节保留（本插件不会覆盖它）。修复后下一次 view/初始化会重新解析并恢复，无需重启 Host |
| 外层记录错误后 `unavailable` 或静默为空 | 存储文件本身 malformed/截断，或外层 version stamp 被拒绝（JSON backend 完全无法读取 wrapper） | **已知覆盖风险，本插件无法修复**：backend 会把该文件当作不存在，之后初始化可能用新记录覆盖它。立即停止 Host，备份 `storages/dsh_charter_v1/sessions/<id>.json`，从备份修复后再重启；不要继续运行让插件初始化该 Session |
| `unavailable` + semantic corruption | schema 合法但记录内部的派生 digest/history/state 不一致 | 重新解析无法修复。检查 storage 并人工修复记录；若内存中的 Session 仍持有坏 revision，需重启 Host；修复前不注入 |
| `unavailable` + lifecycle mismatch | 同一 Session id 的 `createdAt`/`cwd`/父 Session 身份不同 | 这不是数据损坏，也不应被覆盖；旧记录不会被读取，新 lifecycle 使用自己的记录 |
|应用 返回 `REVISION_CONFLICT` | 期间有别的提交 | 草稿保留。先关闭打开的编辑器——编辑器打开期间**将草稿应用到修订 N** 操作会隐藏，因为编辑器保留你审阅时的 revision；之后再把这批 ops 指向最新 revision。已审阅的历史草案不做 rebase：它会变为 stale，需要在新 revision 上重新提取。未知结果的重试保留 mutation id，不会重复创建条目 |
|应用 返回 `QUOTA_EXCEEDED` | 超过 prompt、单条或存储/单批上限 | 检查高亮字段；减少候选或调高对应上限。active 条数没有单独上限 |
| `charter_read` 返回 `UNAVAILABLE` | 插件存储未就绪或记录不可用 | 会话仍可正常使用；修复后重试 |
| 会话头部没有「会话契约」 | 客户端 bundle 未加载/未注入，或当前是空白 Session | 检查 `dsh --profile web --dump-config` 中是否有 `charter` 行；先发送一条消息开始会话；刷新页面 |
| 0.1.7-rc.2 / 0.2.0 上出现授权担忧 | Gateway 无 `@Remote.resources` | 升级到 0.2.1+，或在可信单操作者环境使用 |

启动或写入失败不会回滚 Session 创建，也不会阻断普通对话。会话契约不可用时 Host 返回空 context，UI 显示明确状态。

## 7. 验证是否生效

1. 在「会话契约」标签页设置目标并 应用；
2. 让会话继续几轮，触发 compaction；
3. 再次打开「会话契约」标签页，确认目标/约束仍在；
4. 让模型调用 `charter_read`（或直接问它“当前会话契约是什么”），确认 standing 内容可见；
5. 在 Host 日志中确认没有 `charter:` 错误；
6. 需要 transcript 级证据时，在压缩后的第一条消息之后运行 `npm run verify:compaction`；它会把落盘 runtime
   context 快照与 storage 正本对比（见验证记录第 8 节）；
7. 重启 DSH 后重新打开同一 Session，确认 revision 和正文一致。

压缩后重新物化由 DSH 的 runtime-context projection 完成：本插件只保证每次 assembly 从 storage 正本读取，
并在 UI 预览中展示同一渲染函数的结果。

## 8. 卸载

```bash
dsh plugin --profile web remove dsh-charter
```

卸载后：

- 持久记录保留在 storage 中，不会自动删除；
- 已打开的 Session 可以正常恢复和继续对话；
- 重新安装后同一 Session 会重新读取原记录。

UI Purge **只能逐条清除条目**，不能删除目标、record identity/revision 或整条 Session record。如需彻底删除会话契约
数据，请先停止 DSH，确认路径后清理对应的 `dsh_charter_v1` 记录和 `dsh_charter_archives_v1` 缓存（或整个 profile storage 目录）。

## 9. 开发与贡献

```bash
npm run typecheck
npm test
npm run build
```

- 核心逻辑不得依赖 Cordis、Session、storage、React 或 LLM；
- 时间、UUID、actor 和 Session 查询从边界注入；
- 新增 UI 样式使用 `charter-` 前缀和 DSH 语义 token；
- 不要把用户正文放进 system prompt；
- 不要给模型增加写能力，除非重新设计审批和资源授权。
