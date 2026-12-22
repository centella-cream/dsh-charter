# `dsh-charter` Compatibility Matrix and Degradation

English | [中文](compatibility.zh.md)

> **Status:** Active — compatibility claims for the declared DSH versions.
> **Version scope:** all declared DSH versions.
> **Baseline:** 2026-12-22
> **Authority:** [version roadmap](version-roadmap.md) for release scope; the matrix below for compatibility.
> **Supersedes / Superseded by:** none / none

Research/verification baseline: 2026-12-22.

This document answers three questions:

1. Which DSH versions are supported?
2. Which capabilities are complete or degraded on each version?
3. Why is `0.1.5-rc.1` and earlier not supported?

## 1. Support matrix

| DSH version | Status | Verification |
| --- | --- | --- |
| `0.1.7-rc.2` | Supported (minimum) | typecheck, build, Vitest suite, remote/client smoke, real profile install and startup |
| `0.2.0-rc.1` | Supported | typecheck, build, Vitest suite, remote/client smoke |
| `0.2.0-rc.2` | Supported | same + real profile install/startup, boot graph, bundle HTTP |
| `0.2.1-rc.1` | Supported | typecheck, build, Vitest suite, remote/client smoke |
| `0.2.1-rc.2` | Supported | same |
| `0.2.1-rc.3` | Supported | typecheck, build, Vitest suite, remote/client smoke (full nine-version matrix) |
| `0.2.1-rc.4` | Supported | same |
| `0.2.1-rc.5` | Supported | same |
| `0.2.2-rc.1` | Supported (previous baseline) | same + real Web profile install/startup, boot graph, bundle HTTP |
| `0.2.2-rc.2` | Supported | typecheck, build, Vitest suite, remote/client smoke |
| `0.2.2-rc.3` | Supported | typecheck, build, Vitest suite, remote/client smoke, source matrix |
| `0.2.2-rc.4` | Supported | typecheck, build, Vitest suite, remote/client smoke, seventeen-version source matrix |
| `0.2.2-rc.5` | Supported (previous baseline) | typecheck, build, Vitest suite, remote/client smoke, seventeen-version source matrix |
| `0.3.0-rc.1` | Supported | typecheck, build, Vitest suite, remote/client smoke, seventeen-version source matrix; DSH 0.3 store/data split, React 19, Cordis 4.2 |
| `0.3.0-rc.2` | Supported (previous baseline) | typecheck, build, Vitest suite, remote/client smoke, seventeen-version source matrix; rc.2 CUA-bundle retirement does not touch plugin surfaces |
| `0.3.0-rc.3` | Supported | typecheck, build, Vitest suite, remote/client smoke, seventeen-version source matrix; rc.2→rc.3 guide only touches Chat/CUA/build cleanup |
| `0.3.0-rc.4` | Supported (primary baseline) | typecheck, build, Vitest suite, remote/client smoke, seventeen-version source matrix; rc.3→rc.4 has no guide items; running Desktop host |
| `0.1.5-rc.1` / `0.1.5-rc.2` / `0.1.5-rc.3` | Not supported | contract differences too large; see section 4 |
| `0.1.6-alpha.x` | Not supported | same generation as 0.1.5; not individually verified |
| `0.2.2-alpha.2` / `0.2.2-alpha.3` / `0.2.3-alpha.3` | Not supported | strict-peer install fails because these alpha lines require incompatible Cordis alpha graphs; the supported line pins Cordis 4.2.0. No tests run. |
| `0.2.3-alpha.4` | Not supported | strict-peer install fails: it requires Cordis `~4.2.0-alpha.3`; the rc line pins Cordis 4.2.0. No tests run. |
| `0.3.0-alpha.1` | Not supported | install, typecheck, and build pass, but 120 tests fail against its alpha ABI graph; the alpha generation is explicitly unsupported until adopted. |
| future `0.3.x` | Range-admitted | `engines.dsh` admits future 0.3.x without a rebuild; peer ranges stay exact for npm prerelease resolution. Not matrix-verified until `compat-matrix --discover` probes them |

Upgrade-guide review for `0.2.2-rc.5` → `0.3.0-rc.1`: the plugin adapted the DSH 0.3 React 19 client runtime,
DSH 0.3 slot standard props and client package entry points, and the 0.3 session-store/session-data split in its
test harness. The plugin uses no removed rewind, exec-host, or agent-creation surfaces.

Upgrade-guide review for `0.3.0-rc.1` → `0.3.0-rc.2`: the only guide item retires the optional
`@deepseek-ai/dsh-cua-bundle` and moves Computer use to the built-in `ui-cua.enabled` profile setting. The plugin
consumes no CUA package, service, or configuration row, so the adaptation is declaration-only.

Upgrade-guide review for `0.3.0-rc.2` → `0.3.0-rc.3` and `0.3.0-rc.3` → `0.3.0-rc.4`: the `v0.3.0-rc.2`
section in the rc.4 package lists Chat-preset tool/working-directory restrictions, Computer Use default/skill
changes, and CUA build-output cleanup; none touches a plugin surface, and there is no `v0.3.0-rc.3` guide section
(no rc.3 → rc.4 changes). The plugin consumes no Chat-preset override, CUA package, or native build path, so the
adaptation is declaration/lockfile/evidence-only. The local seventeen-version source matrix directly exercises all
four 0.3 rc graphs; see [verification](../verification.md).

Upgrade-guide review for `0.3.0-rc.4` at 0.5.0: no newer DSH release exists (npm `latest`/`next` remain
`0.3.0-rc.4`), so no new guide items apply. The 0.5.0 schema v4 / project-memory domain / Remote additions pass
the full 17-version matrix (2026-12-22); the only source-gate fix was a clean-checkout test import, not a DSH
surface change.

Upgrade-guide review at 0.5.1: npm `next` is still `0.3.0-rc.4` (checked 2026-12-22), so no new guide items apply.
0.5.1 registers `agent/pre-step`, `agent/turn-stopping`, and `session/event` loosely and uses
`ctx.systemPrompt.section` / `agent.steer` only when present; on DSH graphs without them the guidance features
stay inert and report `unsupported`. No peer, `engines.dsh`, or `dshReleases` change; 17/17 matrix PASS.

`dsh.compatibility.dshReleases` and every DSH peer range list the exact seventeen matrix-verified versions. `engines.dsh` alone uses a bounded generation range so future 0.3.x releases are admitted without a plugin rebuild:

```text
verified dsh.compatibility.dshReleases (exact matrix evidence):
  0.1.7-rc.2 || 0.2.0-rc.1 || 0.2.0-rc.2 || 0.2.1-rc.1 || 0.2.1-rc.2 || 0.2.1-rc.3 || 0.2.1-rc.4 || 0.2.1-rc.5 || 0.2.2-rc.1 || 0.2.2-rc.2 || 0.2.2-rc.3 || 0.2.2-rc.4 || 0.2.2-rc.5 || 0.3.0-rc.1 || 0.3.0-rc.2 || 0.3.0-rc.3 || 0.3.0-rc.4

bounded compatibility range for engines.dsh:
  0.1.7-rc.2 || >=0.2.0-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.2.3-0 || >=0.3.0-rc.1 <0.4.0-0
```

Token compatibility (0.5.0): the rewritten Pane consumes 33 static host design tokens plus one runtime
`--dsh-content-font-size` variable (the 0.4.0 Pane consumed 41). The audit in `scripts/verify/token-coverage.mjs`
checks that every static token is defined by `@deepseek-ai/dsh-client-ui-theme` for every version above
(2026-12-21: all present, including `0.3.0-rc.4`); the runtime variable has a CSS fallback. No per-version fallback block is needed today; adding a host token requires
updating `scripts/verify/token-coverage.inventory.json` and passing the gate in `npm run check`.

`engines.dsh` uses the bounded range above; DSH's compatibility gate evaluates it alone with `includePrerelease`.
Future 0.3.x releases (including `0.3.0` stable and later 0.3.x RCs) are admitted without a plugin rebuild; known
incompatible alpha lines and `0.4.0+` remain excluded. Peer ranges stay exact because npm's strict peer resolver
applies standard prerelease rules without `includePrerelease`; widening them breaks installation of verified
prereleases such as `0.2.1-rc.3`. `dsh.compatibility.dshReleases` and the matrix remain the
exact evidence set; new versions are still probed with `compat-matrix --discover`. A range pass is not a
substitute for matrix evidence: if a later release changes a surface the plugin uses, fix forward or narrow the
range in a new plugin release. This bounded-range policy was introduced in 0.3.0, accidentally narrowed to an
exact list in 0.4.0/0.4.1, and restored in 0.4.2.
`0.1.7-rc.1` is excluded; the minimum is `0.1.7-rc.2`. DSH 0.3.0-rc.1 through rc.4 require Node 24.22.3+ and React 19
(rc.3/rc.4 resolve Cordis 4.2.1); the plugin keeps the older 0.2-line tests passing through its compatibility test
harness.

## 2. Version differences

### 2.0 `0.3.0-rc.1` / `0.3.0-rc.2` / `0.3.0-rc.3` / `0.3.0-rc.4`

0.5.0 keeps the DSH compatibility surface unchanged while adding record schema v4 (lazy v1–v3 projection and
the 0.4.x read-only `future-schema` fence), the separate `dsh_charter_projects_v1` project-memory domain, and
three additive `projectMemory*` Remote methods. All 17 matrix graphs pass; 0.4.x opens v4 records read-only.

DSH 0.3 moves the Web/Desktop client to React 19, splits `@deepseek-ai/dsh-session` into the session-store and
session-data layers, adds required slot standard props, and requires Node 24.22.3+ in the DSH runtime. The Pane
keeps the same document UI; the test harness mounts the 0.3 store/data providers and normalizes the old
synchronous `sessions.create` call for tests. `0.3.0-rc.2` adds no plugin-facing break; its guide only retires
the optional Computer use bundle. `0.3.0-rc.3` and `0.3.0-rc.4` add no plugin-facing guide item (Chat/CUA-only
changes and no rc.3 → rc.4 guide entries); the matrix passes all four 0.3 rc graphs unchanged. See the compatibility
rows above and [verification](../verification.md).

### 2.1 `0.1.7-rc.2` / `0.2.0` vs `0.2.1-rc.1+`

| Contract | 0.1.7-rc.2 / 0.2.0 | 0.2.1+ | Plugin handling |
| --- | --- | --- | --- |
| `@Remote({ resources })` | Not accepted; decorator throws on non-`mode` keys | Supports per-Session resource authorization | Try modern form; fall back to `mode:'stream'` or bare `@Remote` |
| `PeerScope.principal` | Absent | Present | Read optional `principal`; when absent, record owner |
| `PromptContext.interpolate` | Absent | Supported | Still pass the field (old versions ignore it); escape `{{` in the renderer |
| `PromptContext.required` | Absent | Supported | Still pass the field (old versions ignore it) |
| prompt-context interpolation | Always runs | `interpolate:false` disables it | Encode the first of each `{` run as `\u007b`; no version sees `{{name}}` |
| `RemoteStream` / `RemoteStreamHandle` | Exported | Exported | Used directly |
| `conversation.view` tab slot | Same shape | Same shape | No difference; the plugin registers once at a stable high order (1000) and never re-registers |
| `agent/created` payload | Has `source`/`signal` | Has `source`/`signal` | Used directly |
| storage-domain single-record `update()` | Same | Same | Used directly |
| Session projection / compaction | Same semantics | Same semantics | Rely on host re-materialization |

### 2.2 Key conclusions

- **0.1.7-rc.2 / 0.2.0 are usable**, but the Gateway has no per-Peer resource authorization. The plugin can
  only validate live Session and lifecycle identity; any Peer that can reach the Host can call the Session
  Remote. Use these versions in a trusted single-operator environment.
- **0.2.1+ is recommended.** `@Remote.resources` lets the Gateway authorize the Session resource before the
  business method runs; `required:true` keeps the charter present when optional runtime context is disabled.
- Charter-body integrity does not depend on the version: every assembly reads the storage authority and
  JSON-escapes `{{`.

## 3. Compatibility implementation

| Mechanism | Location |
| --- | --- |
| Remote decorator fallback | `src/remote/compat.ts` |
| Resource declaration test | `scripts/verify/remote-smoke.mjs` |
| PromptContext extension fields | `src/host/service.ts` |
| `{{` escaping | `src/core/prompt.ts` |
| Actor resolution | `resolveActor()` in `src/host/service.ts`, generation policy in `src/remote/actor.ts`; 0.2.1+ fails closed when a Remote call has no Peer principal |
| Version-specific type verification | independent `node_modules` copies described in [verification](../verification.md) |
| Deprecated historical event read | isolated in `src/host/session-events.ts`; **known technical debt**, not a completed replacement — DSH 0.2.1-rc.2/rc.3/rc.4 expose no public non-deprecated reader yet |

The compatibility layer is deliberately small: only decorator shape, two optional context fields, an actor
reading branch, and the isolated historical-event reader. There is no second Remote codec, second session event protocol, or second sidebar API for old
versions. 0.1.7 and 0.2.0 share the same degradation path.

## 4. Why not `0.1.5-rc.1` and earlier

Typechecking against `0.1.5-rc.1` fails on:

- `TypertCodec` strict shape is `{ schema }`, not the `{ create() }` used by `0.1.7`/`0.2.x`;
- `RemoteStream` / `RemoteStreamHandle` are not exported; stream result types differ;
- `@Remote` has no `resources`, and the decorator signature differs;
- `ctx.invocation` does not exist, so caller identity cannot be read;
- `agent/created` payload has no `source`/`signal`;
- `SidebarRightGuideEntry` does not accept `id`; the sidebar guide structure differs.

These are not optional-field differences: the Remote wire protocol and client registration both differ.
Forcing compatibility would require two protocols, two build artifacts, or runtime version-based module
loading, with a regression surface far larger than the benefit.

`0.1.7-rc.2` already shares the Remote codec, event payloads, and sidebar structure of `0.2.0`, so one code
path works with only resource-authorization, `principal`, and `interpolate`/`required` degradation. The
minimum supported version is therefore `0.1.7-rc.2`; the product recommendation is `0.2.0-rc.1+`, and the
security recommendation is `0.2.1+`.

## 5. Verification method

Each version uses its own pnpm project with the exact DSH test manifest and the same source copied in; zod is
resolved to one graph through `pnpm-workspace.yaml` overrides, never by rewriting the virtual store:

```bash
pnpm install --ignore-scripts --no-frozen-lockfile
pnpm list --depth Infinity --json --silent
./node_modules/.bin/tsc --noEmit
npm run build
./node_modules/.bin/vitest run
```

The runner records the full resolved DSH graph, lockfile SHA-256, Node/pnpm versions, and fails on missing, mixed,
or auto-resolved DSH versions.

`0.1.7-rc.2`, `0.2.0-rc.2`, and `0.2.1-rc.3`/`rc.4` additionally use the matching DSH CLI to create an isolated profile, install the
tarball, start Web, and check the boot graph and client bundle HTTP. Results and reproduction commands are in
the [verification record](../verification.md).

## 6. Upgrade policy

- New `0.3.x` release (prerelease or stable): `engines.dsh` already admits it; run the version matrix and profile
  smoke, then add the exact version to `dsh.compatibility.dshReleases`, the peer ranges, the lockfile, and this matrix.
- New `0.2.x` release: likewise, `engines.dsh` admits it; verify before adding it to the exact evidence set.
- New DSH generation (for example `0.4.x`): re-verify surfaces, then add a bounded `engines.dsh` range for that line
  and exact peer/dshReleases entries for the verified versions; do not claim compatibility before verification.
- `0.2.1` introduces resource authorization and is the minimum security recommendation.
- `0.3.0+`: re-verify Remote, storage domain, prompt context, conversation view slot, and client module loader.
- Later `0.1.7` releases (if any): same compatibility layer; rerun typecheck/build/tests and profile smoke.
