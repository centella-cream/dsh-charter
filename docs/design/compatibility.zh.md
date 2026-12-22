# `dsh-charter` 兼容矩阵与降级

[English](compatibility.md) | 中文

> **状态：** Active — 已声明 DSH 版本的兼容声明。
> **版本范围：** 所有已声明 DSH 版本。
> **基准：** 2026-12-22
> **权威：** 发布范围见[版本路线](version-roadmap.zh.md)；兼容性以下方矩阵为准。
> **替代/被替代：** 无 / 无

调研与验证基准日：2026-12-22。

本文回答三个问题：

1. 支持哪些 DSH 版本；
2. 不同版本上哪些能力完整、哪些降级；
3. 为什么不做 `0.1.5-rc.1` 及更早版本的兼容。

## 1. 支持矩阵

| DSH 版本 | 状态 | 验证内容 |
| --- | --- | --- |
| `0.1.7-rc.2` | 支持（最低版本） | typecheck、build、Vitest 套件、remote/client smoke、真实 profile 安装与启动 |
| `0.2.0-rc.1` | 支持 | typecheck、build、Vitest 套件、remote/client smoke |
| `0.2.0-rc.2` | 支持 | 同上 + 真实 profile 安装与启动、boot graph、bundle HTTP |
| `0.2.1-rc.1` | 支持 | typecheck、build、Vitest 套件、remote/client smoke |
| `0.2.1-rc.2` | 支持 | 同上 |
| `0.2.1-rc.3` | 支持 | typecheck、build、Vitest 套件、remote/client smoke（当时的九版本矩阵） |
| `0.2.1-rc.4` | 支持 | 同上 |
| `0.2.1-rc.5` | 支持 | 同上 |
| `0.2.2-rc.1` | 支持（上一基线） | 同上 + typecheck/build/Vitest/remote/client smoke + 真实 Web profile 安装/启动、boot graph、bundle HTTP |
| `0.2.2-rc.2` | 支持 | typecheck/build/Vitest/remote/client smoke |
| `0.2.2-rc.3` | 支持 | typecheck/build/Vitest/remote/client smoke + 源码矩阵 |
| `0.2.2-rc.4` | 支持 | typecheck/build/Vitest/remote/client smoke + 十七版本源码矩阵 |
| `0.2.2-rc.5` | 支持（上一基线） | typecheck/build/Vitest/remote/client smoke + 十七版本源码矩阵 |
| `0.3.0-rc.1` | 支持 | typecheck/build/Vitest/remote/client smoke + 十七版本源码矩阵；DSH 0.3 store/data 拆分、React 19、Cordis 4.2 |
| `0.3.0-rc.2` | 支持（上一基线） | typecheck/build/Vitest/remote/client smoke + 十七版本源码矩阵；rc.2 的 CUA bundle 退场不影响插件 surface |
| `0.3.0-rc.3` | 支持 | typecheck/build/Vitest/remote/client smoke + 十七版本源码矩阵；rc.2→rc.3 指南仅涉及 Chat/CUA/构建清理 |
| `0.3.0-rc.4` | 支持（主基线） | typecheck/build/Vitest/remote/client smoke + 十七版本源码矩阵；rc.3→rc.4 无指南条目；当前运行中的 Desktop host |
| `0.1.5-rc.1` / `0.1.5-rc.2` / `0.1.5-rc.3` | 不支持 | 契约差异过大，见第 4 节 |
| `0.1.6-alpha.x` | 不支持 | 与 0.1.5 同代，未逐一验证 |
| `0.2.2-alpha.2` / `0.2.2-alpha.3` / `0.2.3-alpha.3` | 不支持 | strict-peer 安装失败：这些 alpha 版本要求不兼容的 Cordis alpha 图；支持线固定 Cordis 4.2.0，不进入测试 |
| `0.2.3-alpha.4` | 不支持 | strict-peer 安装失败：要求 Cordis `~4.2.0-alpha.3`，rc 线固定 Cordis 4.2.0，不进入测试 |
| `0.3.0-alpha.1` | 不支持 | 安装、typecheck 与 build 通过，但 alpha ABI 图上有 120 个测试失败；在正式采用该 alpha 代之前明确不支持 |
| 未来 `0.3.x` | 范围放行 | `engines.dsh` 放行未来 0.3.x，无需重建；peer 范围保持精确以适配 npm prerelease 解析；在被 `compat-matrix --discover` 探测前不算矩阵已验证 |

对 `0.2.2-rc.5` → `0.3.0-rc.1` 的升级指南已核对：插件已适配 DSH 0.3 的 React 19 客户端运行时、slot 标准
props 与 client 包入口，以及测试 harness 的 session-store/session-data 拆分；插件不消费 rewind、exec-host、
agent-creation 等已移除 surface。

对 `0.3.0-rc.1` → `0.3.0-rc.2` 的升级指南已核对：唯一指南项是退场可选包
`@deepseek-ai/dsh-cua-bundle`，把 Computer use 移入内置的 `ui-cua.enabled` profile 设置；插件不消费任何 CUA
包、服务或配置行，因此适配仅为声明变更。

对 `0.3.0-rc.2` → `0.3.0-rc.3` 与 `0.3.0-rc.3` → `0.3.0-rc.4` 的升级指南已核对：rc.4 包中的 `v0.3.0-rc.2`
章节列出 Chat 预设工具/工作目录限制、Computer Use 默认值与 skill 变更、CUA 构建产物清理，均不触及插件 surface；
不存在 `v0.3.0-rc.3` 指南章节（rc.3 → rc.4 无变更）。插件不消费 Chat 预设覆盖、CUA 包或原生构建路径，因此适配
仅为声明/lockfile/证据更新。本地十七版本源码矩阵直接覆盖四个 0.3 rc 依赖图，详见[验证记录](../verification.zh.md)。

对 0.5.0 的 `0.3.0-rc.4` 升级指南核对：当前没有更新的 DSH 发布（npm `latest`/`next` 仍为 `0.3.0-rc.4`），
因此无新增指南条目。0.5.0 的 schema v4 / 项目记忆域 / 新增 Remote 在完整 17 版本矩阵全部通过（2026-12-22）；
唯一源码门禁修复是干净检出时的测试 import，与 DSH surface 无关。

0.5.1 升级指南核对：npm `next` 仍为 `0.3.0-rc.4`（2026-12-22 核对），无新增指南条目。0.5.1 以宽松方式注册
`agent/pre-step`、`agent/turn-stopping` 与 `session/event`，仅在存在时使用 `ctx.systemPrompt.section` / `agent.steer`；
缺少这些能力的 DSH 图上引导功能保持惰性并显示 `unsupported`。peer、`engines.dsh` 与 `dshReleases` 均不变；17/17 矩阵 PASS。

`dsh.compatibility.dshReleases` 与所有 DSH peer 范围记录精确的十七个矩阵已验证版本；仅 `engines.dsh` 使用有界代际范围，使未来 0.3.x 无需插件重建即可安装：

```text
已验证的 dsh.compatibility.dshReleases（精确矩阵证据）：
  0.1.7-rc.2 || 0.2.0-rc.1 || 0.2.0-rc.2 || 0.2.1-rc.1 || 0.2.1-rc.2 || 0.2.1-rc.3 || 0.2.1-rc.4 || 0.2.1-rc.5 || 0.2.2-rc.1 || 0.2.2-rc.2 || 0.2.2-rc.3 || 0.2.2-rc.4 || 0.2.2-rc.5 || 0.3.0-rc.1 || 0.3.0-rc.2 || 0.3.0-rc.3 || 0.3.0-rc.4

engines.dsh 使用的有界兼容范围：
  0.1.7-rc.2 || >=0.2.0-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.2.3-0 || >=0.3.0-rc.1 <0.4.0-0
```

Token 兼容（0.5.0）：重写后的 Pane 使用 33 个静态宿主设计 token 和 1 个运行时变量
`--dsh-content-font-size`（0.4.0 Pane 为 41 个）。`scripts/verify/token-coverage.mjs` 逐版本检查每个静态 token 是否由
`@deepseek-ai/dsh-client-ui-theme` 定义（2026-12-21 审计：全部存在，含 `0.3.0-rc.4`）；运行时变量带 CSS fallback。当前不需要
按版本兼容块；新增宿主 token 必须更新 `scripts/verify/token-coverage.inventory.json` 并通过
`npm run check` 中的 gate。

`engines.dsh` 使用上述有界范围；DSH 兼容 gate 仅以 `includePrerelease` 对 `engines.dsh` 求值。未来 0.3.x（包括 `0.3.0` 正式版与后续 0.3.x RC）
无需插件重建即可安装；已知不兼容的 alpha 线与 `0.4.0+` 仍被排除。peer 范围保持精确，因为 npm strict peer 解析不启用 `includePrerelease`；
放宽 peer 会破坏 `0.2.1-rc.3` 等已验证 prerelease 的安装。`dsh.compatibility.dshReleases` 与矩阵仍是精确证据集；
新版本仍由 `compat-matrix --discover` 探测。范围通过不等于矩阵证据：若后续版本确实改动了插件使用的 surface，需在新插件
版本中修复或收窄范围。该有界范围策略由 0.3.0 引入，0.4.0/0.4.1 误收窄为精确列表，0.4.2 恢复。`0.1.7-rc.1` 不在范围内；最低支持版本是 `0.1.7-rc.2`。
DSH 0.3.0-rc.1 至 rc.4 要求 Node 24.22.3+ 与 React 19（rc.3/rc.4 解析 Cordis 4.2.1）；插件通过兼容测试 harness 保持旧 0.2 线测试通过。

## 2. 版本差异

### 2.0 `0.3.0-rc.1` / `0.3.0-rc.2` / `0.3.0-rc.3` / `0.3.0-rc.4`

0.5.0 保持 DSH 兼容面不变，同时新增 record schema v4（v1–v3 惰性只读投影与 0.4.x 只读 `future-schema` 围栏）、
独立的 `dsh_charter_projects_v1` 项目记忆域与 3 个 additive `projectMemory*` Remote 方法；全部 17 个矩阵图通过，
0.4.x 以只读方式打开 v4 记录。

DSH 0.3 将 Web/Desktop 客户端升级到 React 19，把 `@deepseek-ai/dsh-session` 拆分到 session-store/session-data
两层，新增 slot 标准 props，并要求 DSH 运行时 Node 24.22.3+。Pane 的文档式 UI 不变；测试 harness 挂载 0.3 的
store/data provider，并把旧的同步 `sessions.create` 调用适配到测试中。`0.3.0-rc.2` 没有新增插件相关破坏；其指南仅退场可选
Computer use bundle。`0.3.0-rc.3` 与 `0.3.0-rc.4` 没有新增插件相关指南项（仅 Chat/CUA 变更，rc.3 → rc.4 无指南条目）；
矩阵在四个 0.3 rc 依赖图上均未改代码即通过。详见上方兼容表与[验证记录](../verification.zh.md)。

### 2.1 `0.1.7-rc.2` / `0.2.0` 与 `0.2.1-rc.1+`

| 契约 | 0.1.7-rc.2 / 0.2.0 | 0.2.1+ | 本插件的处理 |
| --- | --- | --- | --- |
| `@Remote({ resources })` | 不接受，装饰器对非 `mode` 键抛错 | 支持按 Session 资源授权 | 先尝试现代形式，失败时回退为 `mode:'stream'` 或裸 `@Remote` |
| `PeerScope.principal` | 不存在 | 存在 | 读取可选 `principal`；缺省时按 owner 记录 |
| `PromptContext.interpolate` | 不存在 | 支持 | 仍传入该字段（旧版本忽略），同时在渲染层转义 `{{` |
| `PromptContext.required` | 不存在 | 支持 | 仍传入该字段（旧版本忽略） |
| prompt context 插值 | 总会执行 | `interpolate:false` 可关闭 | 渲染器把连续 `{` 的第一个起编码为 `\u007b`，任何版本都不会出现 `{{name}}` |
| `RemoteStream` / `RemoteStreamHandle` | 导出 | 导出 | 直接使用 |
| `conversation.view` tab slot | 结构相同 | 结构相同 | 无差异；插件以稳定高 order（1000）只注册一次，不做动态顺延 |
| `agent/created` payload | 含 `source`/`signal` | 含 `source`/`signal` | 直接使用 |
| storage domain 单记录 `update()` | 相同 | 相同 | 直接使用 |
| Session projection / compaction | 相同语义 | 相同语义 | 依赖宿主重新物化 |

### 2.2 关键结论

- **0.1.7-rc.2 / 0.2.0 可以用**，但 Gateway 没有 per-Peer 资源授权。插件只能校验 Session 存活和 lifecycle
  identity；任何能访问该 Host 的 Peer 都能调用本插件的 Session Remote。请在可信的单操作者环境使用这些版本。
- **0.2.1+ 是推荐版本**。`@Remote.resources` 让 Gateway 在业务方法执行前完成 Session 资源授权，
  `required:true` 让会话契约在可选 runtime context 被关闭时仍保留。
- 会话契约正文的完整性不依赖版本：每次 assembly 都从 storage 正本读取，并对 `{{` 做 JSON 转义。

## 3. 兼容实现位置

| 机制 | 位置 |
| --- | --- |
| Remote 装饰器回退 | `src/remote/compat.ts` |
| 资源声明测试 | `scripts/verify/remote-smoke.mjs` |
| PromptContext 扩展字段 | `src/host/service.ts` |
| `{{` 转义 | `src/core/prompt.ts` |
| actor 解析 | `src/host/service.ts` 的 `resolveActor()`，版本策略在 `src/remote/actor.ts`；0.2.1+ 的 Remote 调用缺少 Peer principal 时 fail closed |
| 版本化类型验证 | `docs/verification.zh.md` 描述的独立 `node_modules` 副本 |
| 已弃用的历史事件读取 | 隔离在 `src/host/session-events.ts`；**已知技术债**，不是已完成的替换——DSH 0.2.1-rc.2 尚无公开的非弃用读取接口 |

兼容层刻意保持很小：只有装饰器形态、两个可选 context 字段、actor 读取和隔离的历史事件读取。没有为旧版本维护第二套
Remote 编解码、第二套 session 事件协议或第二套侧栏注册 API。0.1.7 与 0.2.0 共享同一套降级逻辑。

## 4. 为什么不做 `0.1.5-rc.1` 及更早版本

对 `0.1.5-rc.1` 直接做 typecheck 会出现以下阻断项：

- `TypertCodec` 的 strict 形态是 `{ schema }`，不是 `0.1.7` / `0.2.x` 的 `{ create() }`；
- `RemoteStream` / `RemoteStreamHandle` 未导出，stream 结果的类型结构不同；
- `@Remote` 没有 `resources`，且装饰器签名与后续版本不同；
- `ctx.invocation` 不存在，无法读取调用者身份；
- `agent/created` payload 没有 `source` / `signal`；
- `SidebarRightGuideEntry` 不接受 `id`，侧栏 guide 结构不同。

这些不是加几个可选字段能解决的差异：Remote 线协议和客户端注册都不同。若强行兼容，需要维护两套协议、
两套构建产物或运行时按版本加载不同模块，维护成本和回归面都远超收益。

`0.1.7-rc.2` 已经回到与 `0.2.0` 相同的 Remote 编解码、事件负载和侧栏结构，因此可以用同一套代码适配，
只保留资源授权、`principal`、`interpolate`/`required` 的降级。项目的最小支持版本因此定为 `0.1.7-rc.2`，
产品上推荐 `0.2.0-rc.1+`，安全上推荐 `0.2.1+`。

## 5. 验证方式

每个版本使用独立目录和独立 `node_modules`，把同一份源码复制进去，执行：

```bash
./node_modules/.bin/tsc --noEmit
npm run build
./node_modules/.bin/vitest run
```

`0.1.7-rc.2` 和 `0.2.0-rc.2` 另外用对应版本的 DSH CLI 创建隔离 profile、安装 tarball、启动 Web，并检查
boot graph 与客户端 bundle HTTP。结果和复现命令见[验证记录](../verification.zh.md)。

## 6. 升级策略

- 新的 `0.3.x` 版本（prerelease 或 stable）：`engines.dsh` 已自动放行；跑版本矩阵与 profile smoke，通过后把精确版本
  加入 `dsh.compatibility.dshReleases`、peer ranges、lockfile 与本矩阵。
- 新的 `0.2.x` 版本：同样由 `engines.dsh` 放行；验证通过后再加入精确证据集。
- 新 DSH 代际（例如 `0.4.x`）：重新核验 surface，再为该线加入有界 `engines.dsh` 范围，并针对已验证版本加入精确
  peer/dshReleases 条目；验证前不要宣称兼容。
- `0.2.1` 引入了资源授权，是安全边界上的最小推荐版本。
- `0.3.0` 及以上：重新核验 Remote、storage domain、prompt context、conversation view slot 和 client module loader 五组契约。
- `0.1.7` 系列后续版本（如有）：同一套兼容层，补跑 typecheck/build/tests 和 profile smoke 即可。
