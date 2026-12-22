# dsh-charter 发布

[English](releasing.md) | 中文

> **状态：** Active — 当前操作记录。
> **版本范围：** 当前开发线。
> **基准：** 2026-12-22

这是当前发布清单，取代早期按 rc 编写的暂存说明。已发布的 tag、GitHub Release 和 npm 版本不可变：不移动
tag、不删除已发布 Release、不在打 tag 后重建字节。

## 当前状态（2026-12-23）

- **已发布：** `0.5.1` — 两主栏 Pane + opt-in 目标引导（静态协议、尾锚重注、有界可暂停收工护栏；零 schema 变更）；64 个文件 / 711 个测试，17/17 DSH 矩阵；本地 package/recovery smoke PASS；**G5 A/B 未执行，引导开关默认关闭**；本地人工验收已于 2026-12-22 通过；candidate run `51102867994`、promotion run `51107792336`，SHA-256 `6293caa7…`；tag `v0.5.1` 指向 `a15d6b2`；npm `latest`/`next` 与 GitHub Release `v0.5.1` 已公开。
- **上一发布：** `0.5.0` — 双层记忆（项目共享记忆 + 会话 schema v4）、高信号事实捕获、重设计 Pane 与贝塞尔关系图；60 个文件 / 691 个测试，17/17 DSH 矩阵；candidate run `51009362256`、promotion run `51012452014`，SHA-256 `6d0d974e…`；tag `v0.5.0` 指向 `9fed11a`；npm `latest`/`next` 与 GitHub Release `v0.5.0` 已公开。
- **上一发布：** `0.4.3` — W6 GUI tier-1 视觉修订 + `charter_propose` 事实提案 + E3 关系诊断；17 版本 DSH 矩阵含 `0.3.0-rc.4`；candidate run `50641362026`、promotion run `50642983060`，SHA-256 `42ae0df7…`；tag `v0.4.3` 指向 `f864425`；npm `latest`/`next` 与 GitHub Release `v0.4.3` 已公开。
- **上一发布：** `0.4.2` — 恢复有界 `engines.dsh` 兼容范围策略（未来 0.3.x 无需重建；peer 范围与 `dshReleases` 精确矩阵证据）；candidate run `49305969893`、promotion run `49308845004`，SHA-256 `9ac50a7b…`；tag `v0.4.2` 指向 `3ff0400`；npm `latest`/`next` 与 GitHub Release `v0.4.2` 已公开。
- **上一版本：** `0.4.1` — DSH `0.3.0-rc.2` 兼容补丁；candidate run `49282335676`、promotion run `49284751253`，SHA-256 `8f7872c7…`；tag `v0.4.1` 指向 `a48b452`。
- **更早版本：** `0.4.0` — 完整契约功能升级；candidate run `49225615419`、promotion run `49227037948`，SHA-256 `5f91344c…`；tag `v0.4.0` 指向 `2d02f9d`。
- **更早版本：** `0.3.5` — 草案 apply 合同/状态/目标编辑修复；2026-12-01 通过 Release candidate run `46689042788` 与 Promotion run `46692366346` 发布；SHA-256 `b13f7c68…`；tag `v0.3.5` 指向 `1046e49`。
- **更早版本：** `0.3.4`（SHA-256 `954efd67…`）、`0.3.3`、`0.3.2`、`0.3.1`、`0.3.0`、`0.2.1`。
- **发布后诊断：** 真实模型 compaction 和 512 条 core 性能均已通过。
- 不得手动 publish，也不得绕过受保护门禁。

## 1. 准备源码

1. 确认范围符合[版本路线](design/version-roadmap.zh.md)和当前稳定化计划；候选版本不夹带计划外功能。
2. 在同一次修改中更新全部元数据：`package.json` version、有界 `engines.dsh`、精确 peer ranges、
   `dsh.compatibility.dshReleases`、`package-lock.json`、README/README.zh、兼容文档、验证记录、
   CHANGELOG、release notes 和根 `SHA256SUMS`。构建候选字节前，必须把 README/README.zh 更新到当前最新能力，
   并用已验收构建重新生成 Pane 截图；README 文案或截图过期会阻断发布。截图必须遵循
   [CONTRIBUTING.zh.md §README 截图刷新](../CONTRIBUTING.zh.md#readme-截图刷新)：使用 Web profile 当前构建、
   上一个已验收演示会话的契约内容（或逐字合成副本）、README 语言与 UI/契约文本一致、外观跟随系统，
   并只裁剪右侧 `.charter-root`。
3. 运行 `npm ci`、`npm run check` 和普通 `npm run smoke:package`。
4. 对每个声明 DSH 版本跑兼容回归，并 probe 未跟踪的 `next`/`latest` 版本；缺失、peer drift 或未验证版本
   阻断发布。
5. 在本地非 `main` 分支跑完门禁并构建验收 tarball/profile，对该精确构建做本地人工验收。
   Desktop 必须通过 **Plugins** 流程安装/更新，并使用其重载/热更新动作；不得终止或向 Desktop App/Host
   发信号，也不得直接修改 Desktop profile 来强行安装或验收。Agent 可以准备 artifact，在人工操作后只读
   核对 profile/日志并记录证据；候选未安装时门禁是 blocked，不是 pass。验收确认后，再线性合入本地
   `main` 并推送 `main`。不要推送开发分支；远程只保留 `main`。工作树不得包含 secrets、用户记录、
   测试 Session 或 `.tmp` 产物。

### 兼容声明护栏（强制）

`0.4.0`/`0.4.1` 的策略回退与 `0.4.2` 修复已记录为 [Agents.md](../Agents.md#9-dsh-compatibility-stays-range-based--never-re-tighten-it-to-an-exact-list)
中的第 9 条教训。每次发布都必须保持以下声明：

- `engines.dsh` 是 DSH 兼容门禁，单独决定插件准入（DSH 以 `includePrerelease` 求值）。保持有界代际范围：
  `0.1.7-rc.2 || >=0.2.0-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.2.3-0 || >=0.3.0-rc.1 <0.4.0-0`。
  适配 DSH 版本时不得把它替换为精确矩阵列表；未来 `0.3.x` 必须无需插件重建即可准入，新 DSH 代际应新增有界
  范围，而不是精确列表。
- `@deepseek-ai/dsh-*` peer ranges 与 `dsh.compatibility.dshReleases` 保持精确的矩阵已验证集合。不要把 peer
  range 放宽到与 `engines.dsh` 一致：npm strict peer 解析不启用 `includePrerelease`，`0.4.2` 的第一个 candidate
  就因此在对 `0.2.1-rc.3` 的 Gateway 安装阶段失败。精确 peer 保证已验证 prerelease 的可安装性，也让矩阵证据
  可审计。
- 新增已验证 DSH 版本时：先探测，再加入 lockfile、`dsh.compatibility.dshReleases`/peer 证据并更新矩阵与文档；
  这不是收窄或序列化 `engines.dsh` 的理由。如果范围已放行的版本确实矩阵失败，应修复适配或在新的插件版本中
  有意收窄范围；不得静默退回精确列表。
- `tests/verify/package-smoke.spec.ts` 固定该声明形态，`scripts/verify/compat-matrix.mjs` 会拒绝 peer 与
  dshReleases 不一致，或 `engines.dsh` 未放行已声明矩阵的情况；构建 candidate 前两者必须保持绿色。

## 2. 只构建一次候选字节

`release-candidate.yml` 是发布字节的唯一生产者：执行 source gates、compatibility、一次 `npm pack`、
exact-artifact package smoke、packed-recovery smoke、exact artifact Gateway 验收和 fresh Web profile
安装/启动 evidence。所有下游必须下载同一个 artifact 并传 `--artifact`/`--sha256`；下游不得重建或重新打包。

Candidate 全绿后，在 candidate `C` 上创建只改 checksum 的 `C+1`：

- `git diff --name-only C C+1` 只有 `SHA256SUMS`；
- `C+1` 是 `C` 的直接子提交；在本地 `main` 只提交 `SHA256SUMS` 并直接推送。
- public CI 在精确 `C+1` 上全绿；
- tag 指向 `C+1`，不是 `C`。

stable release 同样遵守 C/C+1 顺序：`C+1` 是只改 checksum 的提交，tag 指向它。

## 3. Promotion

Promotion 是唯一允许创建 GitHub Release 和移动 npm channel 的路径。

### Repository token

Promotion 使用受保护 repository secret：

```text
secret: NPM_TOKEN
scope: package write
package: dsh-charter
2FA: bypass enabled
expiry: 过期前跟踪并轮换
```

不使用 OIDC，也不生成 provenance attestation。缺失、过期或 scope 不足都会阻断发布；请在过期前轮换并同步
secret。

### 运行

在 `release` environment 运行 `release-promote.yml`，输入：

```text
candidate_run_id, candidate_commit=C, release_commit=C+1,
candidate_sha256, version=0.2.0
```

workflow 校验 candidate 与 main-push CI，使用临时非 channel tag 发布精确 tarball，
回读 registry bytes，移动 `next`/`latest` 并做防回退检查，创建/校验 GitHub Release、附加
`release-evidence.json`，最后才公开 prerelease。

不要为发布手工执行 `npm publish`、`npm dist-tag` 或 `gh release`；它们会绕过仓库发布 workflow、token scope 和 release evidence。

## 4. 发布后

- 用实际发布产物验证 README 安装命令。
- 核对 npm `version`、`dist-tags` 和 tarball digest 与 candidate 一致。
- 只有新 DSH 版本通过完整回归后才更新兼容矩阵。
- 矩阵新增已验证 DSH 版本时，补充精确 peer/`dshReleases`/lockfile 证据与文档；不得把 `engines.dsh` 收窄成该精确
  列表（第 9 条教训）。
- 保留 outer-JSON 风险披露：完全不可读的外层 JSON 会被 JSON backend 当作不存在，插件无法区分；必须停止
  Host 并从备份恢复。这与内部 schema/consistency invalid 记录不同，后者会被隔离并保留。
- `docs/archive/` 保持 untracked；它只保存本地历史材料，且不在 npm `files` 白名单内。

## 5. Channel policy

RC 发布到 `next`；稳定版出现前，`latest` 也有意指向最新 RC。npm 保留 `latest` tag，由项目决定其指向；
这是项目策略，不是 npm 的强制要求。精确版本仍是可复现安装路径。

固定版本安装应使用精确版本，并考虑 pnpm release-age：新发布 RC 在窗口结束前可能不会参与无版本解析；不要
绕过兼容性门禁，也不要安装未声明的旧版本。
