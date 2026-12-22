# Documentation index and conventions

This index is the entry point for repository documentation. It defines the file naming and document-status rules
that every plan, design, review, and release note must follow.

## Status vocabulary

Every design/plan/review document starts with a status block using exactly these statuses:

| Status | Meaning |
| --- | --- |
| `Proposed` | A design proposal that is **not implemented and not authoritative**. It records an option under consideration; it never describes existing behaviour and must not be cited as the current contract. Entering scope requires a roadmap decision first. |
| `Active` | Current authority or current operating guide; kept up to date. |
| `Implemented — pending release acceptance` | Source implementation exists and passes source gates, but the release/manual gates are not complete. |
| `Historical` | Frozen record of a completed or abandoned decision; read-only and not current guidance. |
| `Superseded` | Replaced by a named document; keep only as history. |
| `Archived (local)` | Local/ignored scratch or investigation material; never authoritative and not part of the shipped docs. |
| `Development candidate` | Release-note-only: implemented but unpublished; no tag/Release/npm artifact exists. |

A status block has this shape:

```text
> **Status:** Active
> **Version scope:** 0.2.2
> **Baseline:** 2026-11-06
> **Authority:** docs/design/version-roadmap.zh.md
> **Supersedes / Superseded by:** none / <path or none>
```

Status changes are documentation changes: update this index, the document header, and every inbound link in the
same commit. Do not delete a historical decision just because it is inactive; move it under `docs/history/`.

## Naming rules

- Active product design: `docs/design/<product>-v<major>.md` (Chinese: `.zh.md`), for example
  [charter-design-v1.md](design/charter-design-v1.md).
- Active topic design: `docs/design/<topic>-v<major>.zh.md` when the topic is intentionally Chinese-only, for
  example [charter-workspace-v2.zh.md](design/charter-workspace-v2.zh.md).
- Cross-version roadmap: `docs/design/version-roadmap.md` (`.zh.md` is normative for scope).
- Compatibility matrix: `docs/design/compatibility.md` (`.zh.md` is normative for compatibility claims).
- Historical material: `docs/history/YYYY-MM-DD-<slug>.md` (`.zh.md` for the Chinese version). Never use a
  bare `*-plan.md` or `*-review.md` in `docs/design/`.
- Release notes: `docs/release-notes/<semver>.md`; unpublished development candidates must say so in the header.
- Local ignored scratch: `docs/archive/` (git-ignored). Do not link shipped docs to it.
- English is the default filename language; append `.zh.md` for Chinese. A pair that declares one side normative
  must say so in the header and must stay link-consistent.

## Current map

| Document | Status | Version scope | Notes |
| --- | --- | --- | --- |
| [design/charter-design-v1.md](design/charter-design-v1.md) | Active | 0.1 core; invariants apply to 0.2 | Core Charter invariants and v1 product baseline. |
| [design/charter-workspace-v2.zh.md](design/charter-workspace-v2.zh.md) | Active | 0.2.0 / 0.3.0 | Workspace, proposal timeline, dependencies; topic-scoped. |
| [design/charter-dependency-graph-v1.zh.md](design/charter-dependency-graph-v1.zh.md) | Active | 0.2.2 / 0.3.1 / 0.3.2 | Client-side dependency graph view. Source implementation lands on the 0.2.2 line; real browser evidence is recorded; real AT and W0-1/2/3 remain 0.3.2 gates. |
| [design/charter-gui-v1.zh.md](design/charter-gui-v1.zh.md) | Active | 0.3.0 / 0.3.1 / 0.3.2 | All-section GUI refactor: design system, IA/routing, Change Set contract, Pane/store split, evidence gates. Frozen visual language (document-feel): [design/mockups/](design/mockups/README.md). |
| [design/charter-draft-extraction-v1.zh.md](design/charter-draft-extraction-v1.zh.md) | Active | 0.3.3 (published) | Draft-extraction quality and automatic zh/en language following: semantics-preserving splits, near-duplicate folding, structured candidates with stable refs, bounded background batch translation with per-batch retry/partial fallback and optional dedicated model. Released with 0.3.3 on 2026-11-24. |
| [design/charter-draft-calibration-v1.zh.md](design/charter-draft-calibration-v1.zh.md) | Historical | 0.3.4 (published) | Draft-calibration patch line, v8 adaptive batched calibration plus v9 contractness gate: local coverage ledger + bounded batches + capped concurrency + split retry + Host-side merge, objective/deliverable quotas and non-contract filtering; replaces the v7 single-call design after a real 10-turn Web case failed default max-tokens and truncated candidates. `ctx.llm` opt-in + consent (disclosure v2 for multi-batch calls), zero record-schema/prompt/tool change; keeps 0.3.3 language following as an independent fallback. Positioning constraint: never claims improved long-horizon task completion. |
| [design/charter-execution-v1.zh.md](design/charter-execution-v1.zh.md) | Active (0.4.0 released) | 0.4.0 (scope frozen 2026-12-08) | Full contract-capability upgrade: readiness/ready queue, stall detection, execution memory (decision/environment/evidence/progress proposal, record schema v3 + migration + downgrade fence), relation upkeep (pending relation + lifecycle cascade; draft-time candidate edges and maintenance diagnostics moved to 0.4.x), compaction-delta drafts — auto-collected after every compaction, reviewed, then merged into the existing charter (primary capability) — history-completion drafts, conditional LLM assessor; execution-metric A/B; E1–E5 all release gates. |
| [design/charter-execution-e0-v1.zh.md](design/charter-execution-e0-v1.zh.md) | Active (0.4.0 released) | 0.4.0 E0 (frozen detailed design; implementation landed) | Frozen detailed design for 0.4.0: Q1–Q15 decisions, record schema v3 shapes, op/wire list, prompt projection spec, migration fixture plan. Implementation lands with the 0.4.0 feature commits. |
| [design/charter-05x-series.zh.md](design/charter-05x-series.zh.md) | Proposed | 0.5.0 / 0.5.1 / 0.5.2 (proposed) | `0.5.x` series master overview (Plan A): DeepSeek long-horizon fact guidance, goal guidance / anti-premature-stop, and adaptive proactive compaction architecture, DSH 0.3 capability map, KV-cache discipline, and A/B gates. |
| [design/charter-memory-050.zh.md](design/charter-memory-050.zh.md) | Superseded | 0.5.0 (prior baseline) | Original `0.5.0` fact-memory closed-loop spec; extended and superseded by [2026-12-22-charter-050-redesign.zh.md](history/2026-12-22-charter-050-redesign.zh.md). |
| [design/charter-memory-050-e0.zh.md](design/charter-memory-050-e0.zh.md) | Superseded | 0.5.0 E0 (prior freeze draft) | Original `0.5.0` E0 backend freeze (v4 semantics retained); GUI and project-memory scope superseded by [2026-12-22-charter-050-redesign.zh.md](history/2026-12-22-charter-050-redesign.zh.md). |
| [design/charter-guidance-051.zh.md](design/charter-guidance-051.zh.md) | Implemented — pending release acceptance (local acceptance passed) | 0.5.1 (`feat/0.5.1`) | `0.5.1` two-tab IA consolidation + goal guidance, long-horizon tail re-anchoring & bounded completion guard (zero schema change: static plugin protocol, `readiness` default-on after A/B, `agent/pre-step` tail re-anchor, `agent/turn-stopping` soft completion guard, and execution A/B). |
| [design/charter-compaction-052.zh.md](design/charter-compaction-052.zh.md) | Proposed | 0.5.2 (proposed) | `0.5.2` adaptive proactive compaction & anti-semantic-degradation loop (zero schema change: authoritative `usage`/`contextWindow` metering, cache-friendly dual-threshold/milestone triggers on optional host `ctx.compaction`, pre/post-compaction memory preservation & re-anchor, `off`/`advisory`/`auto` modes). |
| [design/version-roadmap.md](design/version-roadmap.md) | Active | whole line | Scope/version authority; Chinese is normative. |
| [design/compatibility.md](design/compatibility.md) | Active | declared DSH versions | Compatibility claims and matrix. |
| [history/2026-10-19-charter-design-v1-review.md](history/2026-10-19-charter-design-v1-review.md) | Historical | 0.1 | Frozen v1 design review. |
| [history/2026-10-27-release-0.1.0-rc.5-plan.md](history/2026-10-27-release-0.1.0-rc.5-plan.md) | Historical | 0.1.0-rc.5 | Complete/frozen rc.5 stabilization plan. |
| [history/2026-12-20-charter-043-plan.zh.md](history/2026-12-20-charter-043-plan.zh.md) | Historical | 0.4.3 (published) | 0.4.3 patch line: W6 tier-1 visual revision, `charter_propose` fact proposal channel (Review Center wired), and E3 relation-maintenance diagnostics wrap-up. |
| [history/2026-12-22-charter-050-redesign.zh.md](history/2026-12-22-charter-050-redesign.zh.md) | Historical | 0.5.0 (published 2026-12-22) | `0.5.0` full redesign spec: project-level cross-session memory (`dsh_charter_projects_v1`), ZH/EN chatter filtering, optional `agentRole` attribution, from-scratch `charter.css` rewrite (self-guarded radii, tonal elevation, plain-language copy), and modernized Bézier dependency graph; released after 17-version `compat-matrix` PASS and Desktop manual acceptance. |
| [research/charter-research.md](research/charter-research.md) | Historical | research snapshot | Facts captured for v1; not current decisions. |
| [research/2026-11-24-calibration-ab/report.md](research/2026-11-24-calibration-ab/report.md) | Active | 0.3.3 / 0.3.4 calibration | Real 10-turn Web A/B: 0.3.3 baseline, v7 default/tuned, v8 adaptive batches; evidence for the v8 engineering gate. |
| [research/2026-11-24-calibration-ab/v10-review-remediation.md](research/2026-11-24-calibration-ab/v10-review-remediation.md) | Historical | 0.3.4 (published) | v10 P1/P2 review remediation: Remote business-error envelope, objective/conflicts provenance, wire diagnostics, contractness exemptions, degraded-part remapping and documentation alignment. |
| [verification.md](verification.md) | Active | current tree | Evidence record; counts and matrix results. |
| [releasing.md](releasing.md) | Active | current line | Release/publish process. |
| [user-guide.md](user-guide.md) | Active | current line | Installation and usage guide. |
| [release-notes/0.1.0-rc.5.md](release-notes/0.1.0-rc.5.md) | Historical | 0.1.0-rc.5 | Published npm release note. |
| [release-notes/0.1.0-rc.6.md](release-notes/0.1.0-rc.6.md) | Historical | 0.1.0-rc.6 | Published/accepted release note. |
| [release-notes/0.2.0.md](release-notes/0.2.0.md) | Historical | 0.2.0 | Published npm release and GitHub Release. |
| [release-notes/0.2.2.md](release-notes/0.2.2.md) | Historical | 0.2.2 | Published npm release and GitHub Release; dependency graph and conflict confirmation. |
| [release-notes/0.2.1.md](release-notes/0.2.1.md) | Historical | 0.2.1 | Published npm release and GitHub Release. |

## Maintenance rules

- Add or rename a document only with a matching index update and link repair.
- Historical documents are frozen; correct links/status only, not conclusions.
- Prefer relative links inside `docs/`; keep `docs/archive/` out of shipped documentation.
- When a plan is complete, move it from `docs/design/` to `docs/history/` with its date prefix.
- When a design is replaced, mark the old one `Superseded` and link the replacement before implementing the
  replacement.
