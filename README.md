# dsh-charter

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-centella--cream%2Fdsh--charter-181717?logo=github)](https://github.com/centella-cream/dsh-charter)
[![DSH](https://img.shields.io/badge/DSH-17%20verified%20versions-4b6bfb)](docs/design/compatibility.md)
[![Node](https://img.shields.io/badge/node-%5E22.19%20%7C%7C%20%3E%3D24-339933)](package.json)
[![Status: 0.4.3 release candidate](https://img.shields.io/badge/status-0.4.3%20release%20candidate-yellow)](#status)

English | [中文](README.zh.md)

> **Compaction rewrites history. Your commitments don't.**

`dsh-charter` is a durable, user-owned session contract for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Goals, hard constraints, deliverables, evidence, and dependency relationships survive compaction and remain visible and editable.

![Charter Pane](docs/assets/charter-pane-0.4.3.png)

The Pane keeps the workspace, Review Center, and Diagnostics in one document column. This 0.4.3 screenshot crops the right-hand `.charter-root` from a synthetic English demo session at a 1440px Web viewport (device scale factor 2), follows the system theme (dark at capture time), uses English UI and contract text, and shows the W6 tier-1 visual revision (version chip `v0.4.3`). The dependency graph is unchanged in this release and is documented separately; the Pane remains the primary surface.

## Status

- **Current release candidate:** `0.4.3` — W6 GUI tier-1 visual revision, agent fact-proposal channel in the Review Center, and E3 relation-diagnostics/coverage wrap-up; 17-version DSH matrix includes `0.3.0-rc.4`; local acceptance approved and candidate promotion is pending.
- **Latest published release:** `0.4.2` — bounded compatibility ranges; published 2026-12-14.
- **Previous releases:** `0.4.1` (DSH `0.3.0-rc.2` compatibility patch), `0.4.0` (full contract-capability upgrade), `0.3.5` (draft apply/state/target-edit fixes), `0.3.4` (opt-in, consent-gated draft calibration), `0.3.3`–`0.3.0`.
- **Primary DSH baseline:** `0.3.0-rc.4`; 17 declared DSH versions are source-matrix verified. 0.4.3 supports DSH 0.3, React 19, and Node 24.
- `0.4.2` is published; the **Plugins** page shows a localized title and versioned description, including the calibration data-use limitation.

## Core capabilities

- **Durable, user-owned authority.** One `dsh-storage-domain` record per Session is the source of truth; the model has no write capability. Apply is one atomic edit.
- **Document-feel Pane.** Underline area tabs, aligned rows, byte counters, a prompt meter, and a quiet visual language across Workspace, Review Center, and Diagnostics. The 0.4.3 visual revision raises section headings to 16px, area tabs to 14px, sets a 12px metadata floor, flattens Review/Diagnostics rows, softens utility panels, and uses monospace for keys, seqs, revisions, and scan citations.
- **Structured draft review.** Compaction summaries become review-only candidates: sentence-boundary splitting, oversized/truncated markers, duplicate folding, stable `d-*` refs, and review-only Apply.
- **Optional smart calibration.** An opt-in, consent-gated Host model call can aggregate/rewrite draft candidates (`c-*`), with uncertain/merged/split provenance, original excerpts, and “use original”. It is disabled by default.
- **Language following.** The source draft renders immediately; when needed, bounded batch translation follows in the background. A dedicated translation model can be configured.
- **Execution contract and memory (0.4.0).** Ready/waiting/blocked projection, stall diagnostics, decision/environment facts, progress proposals, and record schema v3 migration.
- **Compaction-delta drafts and history completion (0.4.0).** New compaction summaries are collected as pending candidates; the history-completion scan is enabled by default, carries source/inferred markers, and never applies itself.
- **Agent fact proposals and relation diagnostics (0.4.3).** `charter_propose` can add pending decision/environment facts (agent-tool provenance; `requires` is rejected; facts never join the graph or enter the prompt before acceptance), surfaced in the Review Center pending list and tab badge. Change Set lifecycle warnings name affected relations with `D<n>` keys and summaries and clear when the accepted edge is cleared/retargeted; Diagnostics reports dependency coverage when deliverables exist.
- **Dependency graph.** A local, ego-scoped graph and semantic list share the same Change Set; the graph is an enhancement, not a second authority.
- **Bounded by design.** Context/item/record/operation budgets are visible; overflow becomes pending proposals or a visible refusal, never silent truncation.

## Install

The current release candidate is `0.4.3`; the latest published release remains `0.4.2` until promotion:

```bash
# exact candidate artifact before npm promotion:
dsh plugin --profile web add ./dsh-charter-0.4.3.tgz
# after promotion:
dsh plugin --profile web add dsh-charter@0.4.3
```

Desktop uses **Plugins → Install/Update** (local tarball if your build supports it). Pin exact versions for reproducible profiles; do not bypass the compatibility gate to force an older release.

### Update and rollback

Update with the exact version or local tarball. The client bundle can hot-swap through the profile; if the new Host service or Remote methods are not live after the install result, reload the Host or Desktop once. A full quit is a fallback, not a requirement for a client-only change. To roll back, install the previous exact version (`0.4.2`; before that `0.4.1`); records written by `0.3.2`–`0.4.2` remain readable without migration.

### Requirements

- DSH versions listed in the [compatibility matrix](docs/design/compatibility.md); primary baseline `0.3.0-rc.4`.
- Node.js `^22.19.0 || ^24.22.3 || >=26.13.1`.
- Web or Desktop profile. `0.2.1+` is required for per-Peer Remote authorization.

## Quick start

1. Open a Session in DSH and switch to **Charter**.
2. Add an objective, invariants, and deliverables in the Workspace, or review a compaction draft in the Review Center.
3. Review the Change Set, then Apply atomically.
4. For a compacted Session, the review draft appears from the latest usable compaction summary. Accept/apply only what you intend to keep.

## Configuration

Defaults live in `cordis.patch.yml`; override the same keys in the profile config. The most useful settings:

```yaml
- id: charter
  config:
    maxPromptBytes: 8192
    maxObjectiveBytes: 4096
    maxItemBytes: 1024
    contextOrder: 130
    languageFollow: true
    languageFollowTimeoutMs: 60000
    # optional dedicated translation route:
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

| Field | Default | Meaning |
| --- | ---: | --- |
| `maxPromptBytes` | 8192 | UTF-8 budget for the charter contribution |
| `maxObjectiveBytes` | 4096 | objective byte budget |
| `maxItemBytes` | 1024 | per-item text budget |
| `maxItems` / `maxPendingItems` | 512 / 512 | item and pending-proposal limits |
| `maxOps` / `maxRecordBytes` | 1024 / 1048576 | per-Apply operations and record budget |
| `contextOrder` | 130 | runtime-context order |
| `languageFollow` | true | follow the active `zh`/`en` DSH locale |
| `languageFollowTimeoutMs` | 60000 | background translation batch timeout |
| `languageFollowProvider` / `.model` | unset | optional dedicated translation route |
| `calibration.enabled` | false | opt-in smart draft calibration |
| `calibration.consentVersion` | 0 | accepted disclosure version; set to `2` after reading the disclosure |
| `calibration.provider` / `.model` | unset | optional dedicated calibration route |
| `calibration.maxCandidates` | 32 | global calibrated-candidate cap |
| `calibration.batchCandidates` | 8 | candidates per batch |
| `calibration.maxOutputTokens` | 4096 | per-batch output-token cap |
| `calibration.maxConcurrency` | 3 | concurrently running batches |
| `calibration.maxTotalOutputTokens` | 16384 | total output budget for one calibration |
| `calibration.timeoutMs` / `runTimeoutMs` | 45000 / 120000 | per-batch / whole-run timeout |

Calibration sends compaction draft text and current charter items to the configured provider/model in bounded batches; model usage is charged, including reasoning tokens. Results are pending proposals only and never enter the standing prompt before you accept them. The cache is memory-only. Never enable calibration without reading the disclosure in Review Center.

## Compatibility

| DSH version | Status |
| --- | --- |
| `0.1.7-rc.2` | Supported (minimum) |
| `0.2.0-rc.1` / `0.2.0-rc.2` | Supported |
| `0.2.1-rc.1` … `0.2.1-rc.5` | Supported |
| `0.2.2-rc.1` … `0.2.2-rc.5` | Supported |
| `0.3.0-rc.1` | Supported |
| `0.3.0-rc.2` | Supported (previous baseline) |
| `0.3.0-rc.3` | Supported |
| `0.3.0-rc.4` | Supported (primary baseline) |
| `0.3.0-alpha.1` | Not supported |

The exact `dshReleases`/peer list is the matrix-verified support set (17 versions); `engines.dsh` uses a bounded 0.3.x range so future 0.3.x releases are admitted without a rebuild. DSH 0.3 requires React 19 and Node 24.22.3+ in the client runtime. See [compatibility](docs/design/compatibility.md).

## Security and privacy

- User text stays user-role; the model never receives a write capability.
- Calibration and language normalization are opt-in model calls; no telemetry or upload path is added by the plugin, and credentials stay in DSH.
- Automatic language following is disclosed and uses the configured session/dedicated model. Set `languageFollow: false` to avoid that call.
- Records are stored in the Session’s `dsh_charter_v1` domain; export/restore are owner-only maintenance operations.
- Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Development

```bash
npm ci
npm run check                    # typecheck + build + smokes + Vitest + token gate
npm run verify:ui-metrics -- --gate=final
npm run smoke:package
node scripts/verify/recovery-smoke.mjs --artifact dist/dsh-charter-<version>.tgz --sha256 SHA256SUMS
node scripts/verify/compat-matrix.mjs --versions all
```

See [CONTRIBUTING.md](CONTRIBUTING.md), the [verification record](docs/verification.md), and [release process](docs/releasing.md). Public CI runs `npm run check` and `npm run smoke:package` on Node 22.19.0 and 24; exact-artifact, compatibility, and browser/Desktop gates are separate.

## Documentation

- [User guide](docs/user-guide.md)
- [Design authority and roadmap](docs/design/version-roadmap.md)
- [Structured extraction design](docs/design/charter-draft-extraction-v1.zh.md)
- [Draft calibration design](docs/design/charter-draft-calibration-v1.zh.md)
- [Compatibility matrix](docs/design/compatibility.md)
- [Documentation index](docs/README.md)

## License

MIT. See [LICENSE](LICENSE).
