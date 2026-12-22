# dsh-charter

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-centella--cream%2Fdsh--charter-181717?logo=github)](https://github.com/centella-cream/dsh-charter)
[![DSH](https://img.shields.io/badge/DSH-17%20verified%20versions-4b6bfb)](docs/design/compatibility.md)
[![Node](https://img.shields.io/badge/node-%5E22.19%20%7C%7C%20%3E%3D24-339933)](package.json)
[![Status: 0.5.0 release candidate](https://img.shields.io/badge/status-0.5.0%20release%20candidate-yellow)](#status)

English | [中文](README.zh.md)

> **Compaction rewrites history. Your commitments don't.**

`dsh-charter` is a durable, user-owned **dual-layer memory and session contract** for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). A project-level shared memory and a per-session contract (record schema v4) keep goals, hard constraints, deliverables, decisions, environment facts, evidence, read-only probes, and dependency relationships alive across compaction. The 0.5.0 release also introduces a redesigned Pane and a modern Bézier dependency graph.

![Charter Pane](docs/assets/charter-pane-0.5.0.png)

The 0.5.0 Pane is a from-scratch visual rewrite: self-guarded radii, tonal elevation instead of nested heavy borders, plain-language copy, a single calm empty-state guide card, and humanized Diagnostics. This synthetic English demo screenshot crops `.charter-root` at a 1440×1500 CSS Web viewport (device scale factor 2), follows the system light theme, and shows version chip `v0.5.0`.

![Dependency map](docs/assets/charter-graph-0.5.0.png)

The redesigned Bézier dependency map supports focus, history, zoom, edge kinds, and upstream/downstream highlighting. It is an enhancement — the semantic list and Change Set remain the authoritative operations surface. Synthetic English demo; 1440×1600 CSS Web viewport, 12px crop padding around `.charter-graph`, system light theme (2124×692 px).

## Status

- **Current release candidate:** `0.5.0` — dual-layer memory (project-level shared memory + session contract schema v4), high-signal fact capture with chatter filtering, `agentRole` attribution, read-only probes, chain supersede, a redesigned Pane, and a modern Bézier dependency graph; 17-version DSH matrix includes `0.3.0-rc.4`; local acceptance passed and candidate promotion is pending.
- **Latest published release:** `0.4.3` — W6 GUI tier-1 visual revision, agent fact-proposal channel, and E3 relation-diagnostics wrap-up; published 2026-12-20.
- **Previous releases:** `0.4.2` (bounded compatibility ranges), `0.4.1` (DSH `0.3.0-rc.2` compatibility patch), `0.4.0` (full contract-capability upgrade), `0.3.5`, `0.3.4` (opt-in calibration), `0.3.3`–`0.3.0`.
- **Primary DSH baseline:** `0.3.0-rc.4`; 17 declared DSH versions are source-matrix verified. 0.5.0 supports DSH 0.3, React 19, and Node 24.
- `0.4.3` is published; the **Plugins** page shows a localized title and versioned description, including the calibration data-use limitation.

## Core capabilities

- **Dual-layer memory (0.5.0).** A project-level shared memory (`dsh_charter_projects_v1`) complements the per-session contract (`dsh_charter_v1`). The Host derives the project key server-side from the Session workspace / git root; owners can promote accepted invariants, decisions, and environment facts into project memory or remove them. Project entries are imported into a session through a standard atomic Change Set — never injected directly into the prompt — and carry their source evidence and role for review.
- **Record schema v4 with lazy migration.** v1–v3 records are read through a zero-write projection; the first 0.5.0 mutation lands as v4 in one CAS write. Schema v4 adds pinned facts, read-only probes, chain supersede (`proposedSupersedes`), and optional `agentRole` / `originProjectEntryId` attribution. Published 0.4.x opens a v4 record under its read-only future-schema fence (diagnostics/export only; no edit/init/restore overwrite).
- **High-signal fact capture.** A deterministic Chinese/English chatter filter drops greetings, acknowledgements, and progress questions from fact candidates. Message proposals never auto-prefill a chat message; the Review Center discloses scan coverage/degradation. `charter_propose` accepts pending decision/environment facts with optional `sourceQuote` (the Host attaches span evidence only on a unique match) and `agentRole`; the history scan also reads bounded assistant text blocks (≤ 4 KiB each) with graceful degradation on older DSH graphs.
- **Pinned guidance and fact consolidation.** Standing prompt projection is deterministic: decisions sort `pinned > order` and only user-pinned environment facts (bounded to six) enter the prompt. Chain supersede proposals (opt-in contradiction scan, default off) and read-only workspace probes (`sha256:`/contains checks, manual trigger only) help keep facts trustworthy; facts never join the dependency graph.
- **Review Center and drafts.** Compaction summaries become review-only candidates with sentence-boundary splitting, oversized/truncated markers, duplicate folding, stable `d-*` refs, and review-only Apply. The redesigned Review Center adds project-memory import, source excerpts, agent-role pills, and scan disclosures; low-signal messages are flagged and never pre-selected.
- **Optional smart calibration and language following.** Opt-in, consent-gated Host model calls aggregate/rewrite draft candidates (`c-*`) using the shared batch runner, with uncertain/merged/split provenance and “use original”. Language following translates drafts in bounded background batches; a dedicated route can be configured.
- **Execution contract, diagnostics and graph.** Ready/waiting/blocked projection, stall diagnostics, progress proposals, relation diagnostics/coverage, and a redesigned human-readable Diagnostics page. The modern Bézier dependency graph supports focus, history, zoom, edge states, and subgraph highlighting; the semantic list remains authoritative.
- **Bounded by design.** Context/item/record/operation budgets are visible; overflow becomes pending proposals or a visible refusal, never silent truncation. The model has no write path to the session contract or project memory.

## Install

The current release candidate is `0.5.0`; the latest published release remains `0.4.3` until promotion:

```bash
# exact candidate artifact before npm promotion:
dsh plugin --profile web add ./dsh-charter-0.5.0.tgz
# after promotion:
dsh plugin --profile web add dsh-charter@0.5.0
```

Desktop uses **Plugins → Install/Update** (local tarball if your build supports it). Pin exact versions for reproducible profiles; do not bypass the compatibility gate to force an older release.

### Update and rollback

Update with the exact version or local tarball. The client bundle can hot-swap through the profile; if the new Host service or Remote methods are not live after the install result, reload the Host or Desktop once. A full quit is a fallback, not a requirement for a client-only change. **Rollback:** install the previous exact version (`0.4.3`; before that `0.4.2`). 0.5.0 reads v1–v3 records through a zero-write projection and writes schema v4 on the first mutation; 0.4.x opens v4 records under its read-only `future-schema` fence (diagnostics/export allowed; edit/initialize/restore overwrite refused). Export any v4 record you need before rolling back an older version that must edit it.

### Requirements

- DSH versions listed in the [compatibility matrix](docs/design/compatibility.md); primary baseline `0.3.0-rc.4`.
- Node.js `^22.19.0 || ^24.22.3 || >=26.13.1`.
- Web or Desktop profile. `0.2.1+` is required for per-Peer Remote authorization.

## Quick start

1. Open a Session in DSH and switch to **Charter / 会话契约**.
2. Workspace leads with the objective, deliverables (and next steps), invariants, execution path, and execution facts. Empty sessions show one guide card: set an objective, import project memory, or scan history.
3. Promote accepted decisions/environment facts to project memory when other sessions in the repository should reuse them; import project entries through the Review Center Change Set and rebind probes in the target workspace.
4. Review the Change Set, then Apply atomically. Pin facts you want prioritized in the standing prompt (decisions `pinned > order`; up to six pinned environment facts).
5. For a compacted Session, review drafts and scan coverage in the Review Center. Accept/apply only what you intend to keep.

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
    deltaCollection:
      enabled: true
      extractFacts: true
      maxFactCandidates: 6
    historyScan:
      enabled: true
      includeAssistantText: true
    factConsolidation:
      contradictionScanEnabled: false
    readiness:
      enabled: false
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
| `deltaCollection.extractFacts` | true | extract pending decision/environment fact candidates alongside draft deltas (0.5.0; pending-only) |
| `deltaCollection.maxFactCandidates` | 6 | separate per-summary fact-candidate cap |
| `historyScan.includeAssistantText` | true | include bounded assistant text blocks (≤ 4 KiB each) in scans and sourceQuote lookup; degrades to user+summary |
| `factConsolidation.contradictionScanEnabled` | false | opt-in contradiction scan proposing supersede targets; keep off until its precision gate passes |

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

The exact `dshReleases`/peer list is the matrix-verified support set (17 versions); `engines.dsh` uses a bounded 0.3.x range so future 0.3.x releases are admitted without a rebuild. 0.5.0 keeps schema v4 and the project-memory domain on all 17 declared DSH graphs; 0.4.x records remain readable via lazy projection. DSH 0.3 requires React 19 and Node 24.22.3+ in the client runtime. See [compatibility](docs/design/compatibility.md).

## Security and privacy

- User text stays user-role; the model never receives a write capability.
- Calibration and language normalization are opt-in model calls; no telemetry or upload path is added by the plugin, and credentials stay in DSH.
- Automatic language following is disclosed and uses the configured session/dedicated model. Set `languageFollow: false` to avoid that call.
- Session records live in `dsh_charter_v1`; project shared memory lives in `dsh_charter_projects_v1`, keyed server-side by repository/workspace root. Only the owner can promote or remove project entries; the model has no write path to either domain. Project entries are imported through a reviewed Change Set, never silently injected.
- Read-only probes compare workspace-relative files against a digest or literal text; there is no shell/subprocess probe and no background polling.
- Export/restore are owner-only maintenance operations; see the rollback note for the schema v4 fence.
- Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Development

```bash
npm ci
npm run check                    # typecheck + build + smokes + Vitest + token gate
npm run verify:ui-metrics -- --gate=final
npm run smoke:package
node scripts/verify/recovery-smoke.mjs --artifact dist/dsh-charter-<version>.tgz --sha256 SHA256SUMS
node scripts/verify/compat-matrix.mjs --versions all
node scripts/verify/compat-matrix.mjs --refresh   # regenerate tracked lockfiles after devDependency changes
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
