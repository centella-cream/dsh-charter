# `dsh-charter` Version Roadmap: 0.1 Stabilization, 0.2 Product Upgrade, and 0.3 GUI Refactor

English | [中文](version-roadmap.zh.md)

> This English file is a non-normative summary. The Chinese roadmap is normative when details differ.
>
> **Status:** Active — version and scope authority.
> **Version scope:** 0.1 history, the published 0.2 line, published 0.3.0 through 0.3.5, published 0.4.0–0.5.0, `0.5.1` (Implemented — pending release acceptance: two-tab IA consolidation + opt-in goal-guidance loop; local acceptance passed, A/B not executed), and proposed `0.5.2`.
> **Baseline:** 2026-12-22; `0.5.0` was published on 2026-12-22 (candidate `51009362256` / promotion `51012452014`, SHA-256 `6d0d974e…`); `0.4.3` was published on 2026-12-20 (candidate `50641362026` / promotion `50642983060`, SHA-256 `42ae0df7…`); `0.4.2` is the published bounded-compatibility-range correction; `0.4.1` is the DSH `0.3.0-rc.2` compatibility patch; `0.4.0` was published on 2026-12-14 (candidate `49225615419` / promotion `49227037948`, SHA-256 `5f91344c…`). `0.2.2` and `0.3.0`–`0.3.5` are published (`0.3.3` on 2026-11-24, `0.3.4` on 2026-11-25, `0.3.5` on 2026-12-01); `0.3.4` was the draft-calibration patch line (authority: [charter-draft-calibration-v1.zh.md](charter-draft-calibration-v1.zh.md)); `0.4.0` is the decided full contract-capability upgrade (authority: [charter-execution-v1.zh.md](charter-execution-v1.zh.md); scope revised 2026-12-08: compaction-delta drafts became the primary capability, relation upkeep was added, release gates are E1–E5).
> **Authority:** Chinese [version-roadmap.zh.md](version-roadmap.zh.md) is normative for scope.
> **Supersedes / Superseded by:** none / none

Baseline date: 2026-10-30.

## 1. Decision

The release path is:

```text
0.1.0-rc.4 (published compatibility patch)
  → 0.1.0-rc.5 (published to npm; canonical GitHub tag/release pending restoration)
  → 0.1.0-rc.6 (accepted; published with recovery tag)
  → 0.1.0 stable
  → 0.1.1 only if stable needs a compatible patch
  → 0.2.0 development → 0.2.0
  → 0.2.1 post-0.2.0 UI/diagnostics/recovery-cache patch
  → 0.2.2 dependency graph + §6.5 confirmation (client-only patch, published)
  → 0.3.0 all-section GUI refactor (client-only, published)
  → 0.3.1 dependency-graph/a11y convergence, envelope warning, local traffic forensics (client-only, published)
  → 0.3.2 accessibility/evidence convergence (root-text scaling, six-state evidence; published)
  → 0.3.3 structured draft extraction + automatic language following (additive Remote; published)
  → 0.3.4 contract-draft calibration (semantic aggregation/rewriting, independent language-following fallback, diff review, opt-in; published)
  → 0.3.5 draft apply seam/state/objective-edit fix (published 2026-12-01)
  → 0.4.0 full contract-capability upgrade (readiness/ready queue, stall detection, execution memory + record schema v3,
    relation upkeep (pending relation + lifecycle cascade; draft-time candidate edges and maintenance diagnostics moved to 0.4.x),
    compaction-delta drafts (auto-collected on every compaction, reviewed, then merged into the existing charter — the primary capability),
    history-completion drafts, optional assessor; scope decided 2026-11-24, revised 2026-12-08, detailed design E0 first; published 2026-12-14)
  → 0.4.1: DSH 0.3.0-rc.2 compatibility patch (published 2026-12-14)
  → 0.4.2: restore the bounded DSH compatibility-range policy (published 2026-12-14)
  → 0.4.3: W6 GUI tier-1 visual revision + memory proposal channel + relation diagnostics wrap-up (2026-12-20 published)
  → 0.5.0: dual-layer memory (project-level cross-session shared memory + Session Charter schema v4), multi-source high-signal capture (chatter filtering + optional `agentRole` attribution + Host `sourceQuote` lookup + chained supersede + read-only probes), full GUI rewrite (self-guarded radii, tonal elevation, plain-language copy, Bézier dependency graph); rebuilt on `feat/0.5.0-redesign` ([2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md), Historical; published 2026-12-22; prior attempt archived as `archive/0.5.0-v1`)
  → 0.5.1: goal guidance, long-horizon tail re-anchoring & bounded anti-premature-stop (0.5.x Plan A step 2, zero schema change: G1 static plugin protocol section, G2 `readiness`/`readyQueue` default-on after A/B + intro refinement, G3 `agent/pre-step` tail re-anchor without KV-cache busting, G4 bounded soft completion guard via DSH 0.3 `agent/turn-stopping` + `agent.steer` with one-click pause & 0.1/0.2 graceful degradation; plan charter-guidance-051.zh.md v2, Implemented — pending release acceptance, local acceptance passed, A/B not executed)
  → 0.5.2: adaptive proactive compaction & anti-semantic-degradation loop (0.5.x Plan A step 3, zero schema change: C1 authoritative pressure metering via `assistant/message.usage` + `request/context.contextWindow`, C2 cache-friendly adaptive dual-threshold/milestone trigger invoking optional host `ctx.compaction`, C3 pre-compaction bounded flush + post-compaction charter re-anchor & delta fact catch-up, C4 `off/advisory/auto` modes & long-horizon A/B; plan charter-compaction-052.zh.md, Proposed)
  → 0.6.0 (independent follow-ups): cross-session template export/import & same-project session import (gated on 17-version DSH ABI probe); draft-time candidate edges (calibration prompt v3 + 0.3.4 A/B re-run); optional `memoryFocus` experiment & conditional E6 assessor
```

Series master architecture for `0.5.x`: [charter-05x-series.zh.md](charter-05x-series.zh.md) (`Proposed`).

**`0.1.0-rc.6`** is published and formally accepted; its GitHub Release uses recovery tag `v0.1.0-rc.6-republished`. **`0.1.0-rc.5`** is the previous accepted release and its canonical GitHub tag/release is pending restoration. `0.1.1-rc.1` remains a post-stable patch spelling, not another rc.6.

rc.5 fixed the correctness defect inside the promised 0.1 workflow: previously every compaction-history candidate started selected, the UI rendered only 40, and Apply could include selected candidates the user had not seen. That conflicted with the mandatory human-review promise; the rc.5 review flow now starts with no selections and never submits hidden rows.

`0.1.1-rc.1` only makes sense after `0.1.0` stable exists and a compatible patch set needs candidate testing. It is not another spelling of `0.1.0-rc.5`.

`0.2.0` is not a bucket for isolated improvements. It is a complete Charter workflow upgrade spanning existing-feature improvements, new capabilities, information architecture and interaction redesign, data-model evolution, query APIs, and client architecture.

`0.3.0` is the published GUI baseline: it unifies the GUI of Workspace, Review Center, and Diagnostics & Maintenance under one design system and interaction contract, and completes real routing, the Change Set contract, and the Pane/store split. The scope and acceptance plan live in [charter-gui-v1.zh.md](charter-gui-v1.zh.md) (`Active`). It was released on 2026-11-13. `0.3.1` was released on 2026-11-13; the next candidate line is `0.4.0`.

## 2. Current Release State

- `0.2.2` was published on 2026-11-11 to npm (`latest`/`next`) and as GitHub Release `v0.2.2`; its tag, assets, and npm bytes are immutable.
- `0.2.1` is published on npm (`latest`/`next`) and as GitHub Release `v0.2.1`; its tag, assets, and npm bytes are immutable.
- `0.2.0` is an earlier public release.
- `0.2.1` is a compatible post-`0.2.0` patch: editable message proposals, clearer diagnostics/typography, and an owner-only bounded recovery cache. It does not change `recordSchemaVersion` 2 or the model tool surface; the `dsh_charter_archives_v1` domain is a bounded derivative cache, not a second authority.
- `0.3.0` was published on 2026-11-13. `0.3.1` was published on 2026-11-13 as the GUI convergence patch.
- `0.3.2` was published on 2026-11-16 (accessibility/evidence convergence). `0.3.3` was published on 2026-11-24
  (structured draft extraction + automatic zh/en language following with `languageFollow` opt-out); tags, assets,
  and npm bytes are immutable.
- `0.3.4` was published on 2026-11-25: contract-draft calibration, semantic aggregation, readable rewriting,
  preserved 0.3.3 language-following fallback, original-vs-calibrated diff review; opt-in, zero record-schema/prompt/tool
  change. Authority: [charter-draft-calibration-v1.zh.md](charter-draft-calibration-v1.zh.md) (`Historical`).
- `0.3.5` was published on 2026-12-01: fixes the structured-draft `items`/`draftItems` seam, serializes
  calibration and language following, accepts user-edited objectives, and surfaces apply errors. The release passed
  source gates, compatibility, candidate/promotion gates, and local human acceptance.
- `0.4.0` was published on 2026-12-14 (exact SHA in verification.md); `0.4.1` (DSH 0.3.0-rc.2 compatibility)
  and `0.4.2` (bounded compatibility-range policy restored) followed.
- `0.4.3` was published on 2026-12-20 (exact SHA in verification.md): W6 GUI tier-1 visual revision +
  `charter_propose` fact proposal channel (wired to Review Center) + relation diagnostics wrap-up; plan:
  [2026-12-20-charter-043-plan.zh.md](../history/2026-12-20-charter-043-plan.zh.md) (`Historical`).
- `0.5.x` series (master overview: [charter-05x-series.zh.md](charter-05x-series.zh.md), `Proposed`) follows Plan A across three focused releases targeting DeepSeek long-horizon fact guidance, goal guidance / premature-stop prevention, and adaptive early compaction while keeping user-only write authority, user-role text isolation, and 17-version DSH compatibility:
  - `0.5.0` (redesign spec: [2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md), foundation [charter-memory-050.zh.md](charter-memory-050.zh.md) / [charter-memory-050-e0.zh.md](charter-memory-050-e0.zh.md), `Historical`): builds on the v4 fact-memory loop with a project-level cross-session shared memory domain (`dsh_charter_projects_v1`), deterministic ZH/EN chatter filtering, optional `agentRole` multi-agent attribution, a clean from-scratch `charter.css` rewrite (self-guarded radii, tonal elevation, zero nested boxes, plain-language copy across all three views), and a modernized Bézier dependency graph with hover/focus subgraph dimming.
  - `0.5.1` ([charter-guidance-051.zh.md](charter-guidance-051.zh.md) v2, `Implemented — pending release acceptance`, local acceptance passed, E0 Q1–Q7 frozen, A/B not executed): goal guidance, long-horizon tail re-anchoring & bounded completion guard (zero schema change: G1 static plugin `systemPrompt.section` protocol with zero user bytes & zero KV-cache churn, G2 `readiness`/`readyQueue` default-on after A/B, G3 `agent/pre-step` tail re-anchor, G4 bounded interruptible soft completion guard via DSH 0.3 `agent/turn-stopping` + `agent.steer` — explicitly evolving 0.4.0 §1.1 with hard caps, escape hatches, no-progress circuit breaker, one-click pause, and G5 execution A/B).
  - `0.5.2` ([charter-compaction-052.zh.md](charter-compaction-052.zh.md), `Proposed`, E0 first): adaptive proactive compaction & anti-semantic-degradation loop (zero schema change: C1 authoritative pressure metering via `usage` + `contextWindow`, C2 cache-friendly dual-threshold/milestone triggers invoking optional host `ctx.compaction` without replacing the compaction backend — idle `compactNow` primary path, mid-turn `compactRegion` gated on an E0 live lock probe, C3 pre-compaction bounded flush + post-compaction charter re-anchor & delta fact catch-up, C4 `off` / `advisory` default / `auto` opt-in & multi-compaction A/B).
  - `0.6.0` (independent follow-ups): cross-session template/session import, draft-time candidate edges, `memoryFocus`, and conditional E6 assessor.
- Superseded planning bullet retained for history — `0.4.0` full contract-capability upgrade, scope decided
  2026-11-24; revised 2026-12-08:
  deliverables; draft-time candidate edges and maintenance diagnostics moved to 0.4.x), **compaction-delta drafts (auto-collected
  after every compaction and merged into the existing charter after review; only collection and staging are
  automatic — nothing applies itself)**, history-completion drafts (bounded manual deep scan), conditional LLM
  assessor. Authority:
  [charter-execution-v1.zh.md](charter-execution-v1.zh.md) (`Proposed`, detailed design E0 first). Neither line
  is pushed, merged, tagged, or published before human acceptance.
- `0.1.0-rc.6` remains an earlier public release. Historical rc tags and releases are immutable.

## 3. Why rc.5

SemVer precedence is:

```text
0.1.0-rc.4 < 0.1.0-rc.5 < 0.1.0 < 0.1.1-rc.1 < 0.1.1
```

The confirmed review defect is in the `0.1.0` candidate scope, so it belongs in rc.5. Major zero does not make version semantics optional.

## 4. `0.1.0-rc.5` Scope

rc.5 is limited to review correctness, forward-schema safety, interaction safety, and stable-release evidence. It adds no domain capability. **Status: complete and frozen; the implementation plan is historical.** See the [historical release plan](../history/2026-10-27-release-0.1.0-rc.5-plan.md) and the [verification record](../verification.md).

### 4.1 Mandatory review of history candidates

- Candidates start unselected; hidden candidates can never be applied.
- “Select all” becomes “Select the N currently shown” and never changes hidden rows.
- Show total, visible, and selected counts at all times.
- Group invariants and deliverables with headings and counts.
- Apply submits only explicit selections. Success closes this review; unselected candidates are neither written nor converted to pending and are discarded with review cleanup. Retaining them across commits belongs to the 0.2 Proposal Inbox.
- Checkbox and textarea use separate labels instead of nested interactive controls.

Tests cover 41, 80, and 100 candidates, first-page-only selection, expansion, ordering, budget overflow, pending fallback, and unknown-outcome replay.

### 4.2 Forward-schema read-only fence

To let stable 0.1 safely encounter future 0.2 records, rc.5 tightens schema-invalid recovery:

- If raw data has an integer `recordSchemaVersion` greater than the supported version, classify it as written by a newer release and force `recoverable: false` even when loose identity matches.
- Permit diagnostic export, but reject ordinary edit, explicit initialization, and restore overwrite.
- Tell the user to upgrade rather than calling it generic corruption.
- Keep rc.3 controlled recovery only for schema-invalid values that are not recognized as a future version and whose identity can be proven.
- A same-lifecycle v2 record cannot be overwritten by an old v1 archive; downgrade leaves bytes unchanged and re-upgrade restores access.

This fence adds no record field or Remote method. Same-domain v2 in 0.2 may claim safe downgrade only to the `0.1.0` stable baseline containing this fence, not to rc.3.

### 4.3 Safe discard and staging

- Cancel editor, clear one composer, discard staged operations, and discard everything become distinct actions.
- Discarding staged operations does not clear editor/composer text.
- Full discard confirms and enumerates affected local work.
- Objective changes have their own unstage action.
- Successful discard uses the existing discarded feedback path.
- Unknown-outcome evidence remains removable only through explicit Abandon.

### 4.4 Correct committed/projected presentation

- Revision displays committed state only and no longer doubles as health color.
- Stored count comes from committed `view.items`; projected count is labeled separately.
- Staged work and staged objective changes are explicit.
- Apply always exposes its primary disabled reason.
- Empty-Charter CTAs remain available after no-summary, not-live, or bootstrap failure.

### 4.5 Recovery and accessibility fixes

- File, client preview, and Host request admission all use UTF-8 byte units but inspect different payloads and may differ; Host request admission is authoritative.
- Errors can wrap and expose accessible details rather than relying on `title`.
- Connection timeout, disconnect, unsupported runtime, missing Host service, and storage failure are distinct.
- Add field-specific accessible names, `aria-invalid`, `aria-describedby`, and meter semantics.
- Raise mobile touch targets and make the primary action explicit rather than relying on `:last-child` layout.

### 4.6 Real security evidence

- Exercise owner, user, and a malformed missing-principal Peer through a real DSH 0.2.1 Gateway; valid modern Peers require a principal.
- Verify all three maintenance methods, cross-Session resource rejection, and no pre-authorization storage access.
- Optionally run real-browser export, file selection, WebCrypto validation, restore, reload, Host restart, and healthy-target refusal as a diagnostic; it is not a promotion gate.
- Complete the stable-gate Desktop restart and tab/tool ABI check.

### 4.7 DSH compatibility and artifact workflow

- rc.4 already added DSH `0.2.1-rc.3` and `rc.4` to engines and peer ranges. rc.5 completes the compatibility map, adds a reproducible matrix runner, and revalidates all seven then-declared releases.
- Retain full coverage for the minimum release, the old resource-boundary release, and the current recommended release.
- Add a pack-once release workflow: source gates do not run normal package smoke; one producer packs, and later jobs run exact-artifact package/recovery/profile smoke on that tarball.

### 4.8 Explicit exclusions

rc.5 adds no `CharterOp`, record field, persistent schema version, Remote method, model tool, provenance, validator, query plane, or new domain. Search, pagination, bulk review, and full information-architecture restructuring belong to 0.2.0.

## 5. Stable and `0.1.1`

After rc.5 publication is resolved, enter feature freeze and publish `0.1.0` only after data-safety, authorization, review, browser, Desktop ABI, compatibility, documentation, and final-artifact gates pass.

Any runtime, wire, storage, or recovery change found during stable preparation requires another `0.1.0-rc.N`.

Do not pre-plan a `0.1.1` feature bundle. After stable, `0.1.1` is limited to compatible bug fixes, security updates, exact DSH compatibility, and contract-preserving performance/accessibility/copy or release fixes. Use `0.1.1-rc.1` only when such a patch needs candidate testing. If no patch is needed, skip it and start the `0.2.0` development line.

## 6. `0.2.0` Product Definition

The theme is:

> Move from editing Charter rows to a complete workflow for capturing sources, reviewing proposals, committing a Change Set, validating facts, and diagnosing the authority.

It has four product pillars.

## 7. Pillar One: Workspace and Explicit Change Sets

Replace seven peer-level technical sections with:

| Area | Responsibility |
| --- | --- |
| Workspace | Current objective, standing invariants, standing deliverables, and progress |
| Review Center | Pending proposals, bootstrap candidates, inactive rows, and recent changes |
| Diagnostics & Maintenance | Context budget, source integrity, validators, record health, export and restore |

The current `mutationId + baseRevision + ops` becomes a user-visible Change Set:

- Group before/after by objective or item.
- Distinguish prompt-affecting changes from metadata-only changes.
- Show prompt bytes, record bytes, and active/pending/stored deltas.
- Support per-change undo and retain destructive changes in the review panel until Apply.
- Re-plan after revision conflict without losing intent.
- Bind unknown outcomes and exact replay to the Change Set id.
- Project committed receipts into Recent Changes without copying historical user text.

One core `planChangeSet()` powers both browser preview and Host commit; the Host returns a canonical summary for client verification.

## 8. Pillar Two: Provenance-Aware Proposal Inbox

The Review Center unifies compaction bootstrap, message-created proposals, agent-tool proposals, existing pending rows, and stale/conflicted Change Sets.

Every new proposal has immutable provenance distinguishing manual, message, compaction-summary, agent-tool, and fork sources.

Existing v1 pending rows cannot reliably recover an original message or compaction-summary reference. Migration gives them explicit `legacy-unknown` provenance and retains v1 `origin` only as a hint; it never fabricates a source kind, event sequence, or digest. They remain reviewable and appear in an “unknown legacy source” facet.

### Message proposal

Because current DSH exposes no public message-row action slot, the baseline UI provides a paged message picker inside Review Center. The Host binds lifecycle, event sequence, role, and content digest. A future public message action slot may add a shortcut; DOM injection and private Conversation stores are forbidden.

### `charter_propose`

- Creates invariant/deliverable pending proposals only.
- Cannot change objective, active items, review, lifecycle, verification, or progress.
- Host derives provenance from tool-call context.
- Enforces item/count/byte quotas and duplicate detection.
- Reports “queued for review”, never “effective”.
- Does not enter standing context before user acceptance.

## 9. Pillar Three: Evidence Integrity and Fact Validity

Split current verification into orthogonal dimensions:

| Dimension | Question |
| --- | --- |
| Review | Did the user accept the item into the Charter? |
| Source Integrity | Is the source still readable and digest-identical? |
| Fact Validity | Is the asserted fact currently true? |

Evidence stores a source reference, projection version, digest, and optional excerpt. Source integrity is derived on read and never acts as a second authority. Missing evidence does not automatically reject, archive, or remove a standing item.

0.2.0 supports only registered, structured, user-triggered validators such as `workspace.path-exists`, `workspace.file-digest`, and `workspace.file-contains`. Arbitrary shell execution is forbidden. Timeout, missing permission, and unreadable dependencies produce `unknown`; changed input makes old results stale; validator metadata never enters standing prompt.

## 10. Pillar Four: Scale and Client Architecture

Add a v2 read plane:

```text
charter.watchSummary
charter.queryItems
charter.queryChanges
charter.applyChangeSet
charter.runValidators
```

Queries support search, facets, revision-bound cursors, and bounded limits. Bulk writes always carry explicit item ids, never a mutable “all current filter results” predicate.

`charter_read all` gains cursor/limit/nextCursor while retaining its 32 KiB envelope; `standing` remains complete and is never silently paged.

### Authorization and execution boundary

M0 freezes a method-level matrix:

| Entry | Caller | Boundary |
| --- | --- | --- |
| summary watch and item/change queries | owner or Session-authorized user | Gateway Session resource decision precedes storage reads |
| apply Change Set | owner/user | Existing op-level authorization remains; destructive purge stays owner-only |
| run validators | owner-only | Principal, Session resource, validator capability, and workspace permission checks precede file/storage reads |
| `charter_propose` | agent tool call for the current live Session | Dedicated pending-only handler, never owner edit authority |

New 0.2 endpoints require modern DSH principal/resource enforcement; no new degraded write path is added for DSH 0.1.7/0.2.0. Queries and validators have page, byte, timeout, and per-Session concurrency limits. Real Gateway tests cover owner, user, missing principal, cross-Session access, denied workspace permission, cancellation, and unknown outcomes.

The 0.2 UI uses summary watch plus paged queries. Existing `watch/edit` stays as a 0.1 compatibility adapter throughout 0.2.x so Host/client skew does not blank the Pane.

Split the monolithic Pane and draft state into Workspace, Review Center, Diagnostics, Change Set, and Recovery components/stores. One operation coordinator remains the sole durable-request state machine for in-flight, known failure, unknown outcome, retry, and abandon.

Long-list acceptance covers 512 items, search/facets, paging or windowing, bulk review, mobile sheets, 40–44px touch targets, keyboard/focus, screen readers, forced colors, reduced motion, 200% text, and Chinese/English copy.

## 11. Data and Migration

The default design uses `recordSchemaVersion: 2` in the existing `dsh_charter_v1` domain because authority, per-Session single-record layout, and storage ownership do not change.

This requires an ADR before implementation and must prove:

- deterministic, pure v1→v2 conversion;
- zero-write v1 reads;
- byte-identical standing prompt without a business change;
- first successful Change Set atomically combines mutation and v2 write;
- `0.1.0` stable and later 0.1.x releases containing the forward-schema fence safely isolate v2 and forbid restore overwrite; rc.3 is not a safe downgrade target;
- v1 archives restore as v1 and migrate only on a later normal mutation;
- fork remints item ids while preserving provenance/evidence references.

If M0 proves that independent item/evidence/validation tables or indexes are required, switch to a new domain with side-by-side copy. Do not create a second authority or long-term dual write merely to make the release look larger.

Map v1 verification into v2 validity as unassessed, user-attested, legacy-validator valid, legacy-validator invalid, or legacy-validator unknown. Evidence integrity never substitutes for fact validity.

For v1 item provenance, preserve provable fork references; map every other existing item/proposal to `legacy-unknown` plus its old `origin` hint. Never infer compaction-summary or agent-tool provenance from `origin: agent`.

## 12. Milestones

| Milestone | Scope | Exit condition |
| --- | --- | --- |
| M0 probes + ADR | Message/tool sources, cursors, record v2, downgrade, authorization matrix, UI slots | Freeze schema, compatibility, authorization, and migration decisions |
| `0.2.0` W1 | Core v2, Change Set planner, v1/v2 parser | Prompt equivalence and atomic first-mutation migration |
| `0.2.0` W2 | Review Center, query API, search/filter/page, message and tool proposals | Every new proposal has provenance; 512-item flow works |
| `0.2.0` W2.5 | Validators, integrity/validity, three-area UI, Pane/store refactor | Feature complete; feature freeze begins |
| `0.2.0` W3 | Migration, downgrade, accessibility, performance, real profiles, artifact gates | Release blockers only |
| `0.2.0` | Stable artifact | All acceptance evidence and documentation complete |

Alpha milestones may change the schema, but every change must ship fixture migrations. Beta freezes the persistent schema and primary Remote contracts; RC freezes features.

## 13. Non-Goals

- No new decision/environment item kinds.
- No cross-Session memory or global proposal inbox.
- No model acceptance, rejection, editing, archival, or validator execution.
- No background validator polling or arbitrary shell commands.
- No permanent-audit claim or predicate-based bulk writes.
- No DOM-injected message actions.
- No multi-Host JSON-storage synchronization.
- No attempt to bypass the upstream missing/unreadable outer-JSON limitation.
- No unnecessary new domain.

## 14. Release Acceptance

0.2.0 requires:

- zero-write v1 reads, atomic first-mutation migration, prompt equivalence, safe downgrade isolation, and v1/v2 archive/fork coverage;
- Change Set preview equal to canonical Host result, atomic multi-operation commit, conflict retention, and exact unknown-outcome replay;
- schema-valid provenance for every new proposal, Host-verified message sources, and strict `charter_propose` boundaries;
- `legacy-unknown` provenance for v1 pending rows with no fabricated source;
- independent integrity/validity combinations, stale validator results, safe `unknown` failures, and no executable validators;
- real-Gateway authorization and quota coverage for query, apply, validator, and tool entry points;
- 512-item summary-watch/query performance, cursor correctness, desktop/mobile review and Apply, accessibility matrix, and no regression in rc.3 recovery/fencing;
- full check, migration smoke, packed recovery smoke, final-artifact smoke, and the target DSH matrix.

## 15. Version Boundary

| Version | Allowed | Excluded |
| --- | --- | --- |
| `0.1.0-rc.4` | Published DSH rc.3/rc.4 compatibility-only patch | Any additional content |
| `0.1.0-rc.5` | Review correctness, forward-schema fence, interaction safety, UTF-8 admission, real Gateway/UI evidence, release gates | New schema/API/tool/provenance/validator/query plane/IA refactor |
| `0.1.0` | rc.5 stabilization | New features |
| `0.1.1` | Compatible stable bug/security/DSH/accessibility patches | New persistent state, API, or workflow |
| `0.2.0` | Four product pillars, record v2, query plane, three-area UI, architecture refactor | General memory, execution policy, arbitrary validators, unnecessary domain migration |
| `0.2.2` | Client-side dependency graph, §6.5 conflict confirmation, optional preview fields | New record schema/domain, new Remote methods, model-visible capability changes, graph-only capabilities |
| `0.3.1` | Published dependency/a11y/standing-envelope convergence; no record/Remote/prompt change | New schema/domain, Remote/model capability, DSH ABI/wire change |
| `0.3.3` | Structured draft extraction: additive bootstrapDraft Remote, objective clientRef, folding/oversized/refs; automatic zh/en language follow with `languageFollow` opt-out and source fallback | Record schema/domain, prompt/tool changes, breaking legacy bootstrap/apply, unbounded always-on model call |
| `0.3.0` | All-section GUI refactor: design system, IA/routing, Change Set contract, Pane/store split, a11y/screenshot evidence | New record schema/domain, new Remote/model capability, compatibility declaration changes, pushing/merging/tagging/publishing or availability claims before human acceptance |
| `0.3.5` | Draft apply contract/state fix: canonical Host `items`, serialized calibration/translation, editable objective, apply error details; published 2026-12-01 | Record schema/domain, prompt/tool changes, auto-applied calibration, execution claims, publishing before review/human acceptance |
| `0.3.4` | Draft-calibration patch line: `calibrateBootstrap`/`calibrationStatus` additive Remotes, additive `applyBootstrap` extension, host adaptive batched calibration (per-batch one-shot, capped concurrency, split retry, local cross-batch merge; opt-in + consentVersion + pre-registered A/B), `evidence.excerpt` provenance with zero record-schema change, preserved 0.3.3 language-following fallback (translation + calibration may both call; documented cost) | Record schema/domain, prompt/tool-surface changes, auto-applied calibration, changed bootstrap/apply behavior, "improves model execution/completeness" claims, publishing before human acceptance |
| `0.4.0` | Full contract-capability upgrade: readiness/ready queue and stall detection (prompt projection change), execution memory (decision/environment/evidence/progress proposal, record schema v3 + migration + downgrade fence, carrying the delta watermark / `inferred` marker / pending relation shapes), relation upkeep (pending relation + lifecycle cascade; draft-time candidate edges and maintenance diagnostics moved to 0.4.x; deterministic extraction never guesses dependencies), compaction-delta drafts (auto collection + Change Set merge, never self-applying), history-completion drafts (manual deep scan), conditional assessor; execution-metric A/B | Implementation before E0 detailed design review, schema v3 without migration fixtures/downgrade fence, direct model writes, delta drafts self-applying / auto-applying / entering the prompt as pending, deterministic extraction guessing dependencies, enforced execution policy, model-visible changes on by default without pre-registered A/B, releasing before all of E1–E5 pass (complete 0.4.0, no split), publishing before human acceptance |
| `0.4.1` | DSH 0.3.0-rc.2 compatibility patch (peer ranges/matrix/lockfile/screenshots) | Feature, record, prompt, wire changes |
| `0.4.2` | Restore the bounded DSH compatibility-range policy (future 0.3.x/0.2.2 RCs auto-admitted) | Feature, record, prompt, wire changes; the exact 15-version evidence set remains carried by dshReleases |
| `0.4.3` | W6 GUI tier-1 visual revision (16px headings / 14px active-bold tabs / 12px meta floor / softened utility panels & document rows / mono channel / warning line / live status-hint visibility), `charter_propose` fact proposal channel + Review Center wiring, relation diagnostics (display-key affected hints + optional-wire coverage) | Record schema changes, facts in the dependency graph or prompt before acceptance, empty-state structural redesign (gui-v2), candidate edges (post-0.4.3), scan fact candidates (0.5.0) |
| `0.5.0` | Dual-layer memory, high-signal fact capture & full GUI redesign ([2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md), `Historical`, 0.5.0 published 2026-12-22, `recordSchemaVersion: 4` + lazy migration & 0.4.x fence): isolated project shared-memory domain `dsh_charter_projects_v1` (owner-only promote/remove, atomic Change Set text+role import), ZH/EN chatter filter (never auto-prefilling message proposals), optional `agentRole`/`originProjectEntryId`, M0 render-test infra, shared batch runner & independent fact extraction + Host-verified `sourceQuote` spans + chained supersede + read-only workspace file probes (preserving source evidence), deterministic `decision` `pinned > order` + explicit `pinned environment` (≤ 6), from-scratch `charter.css` (self-guarded radii, tonal elevation, single empty welcome card, plain-language copy) & Bézier dependency graph | Schema v4 without migration fixtures/downgrade fence, unpinned `environment` entering standing prompt, `validity`/`attested` influencing standing prompt, shell/subprocess validators, background polling, automatic merge/supersede, model writes to project memory, facts in dependency graph, bundling 0.5.1 goal guidance/guard or 0.5.2 early compaction or 0.6.0 template export/old-session enumeration/candidate edges, a general memory store |
| `0.5.1` | Two-tab IA consolidation + goal guidance, long-horizon tail re-anchoring & bounded completion guard (`0.5.x` step 2, arrangement B, zero record-schema change): W0 two primary tabs (Contract / Memory & Extract) + Maintenance utility, pending inbox and folded prompt preview, G1 static plugin protocol (`ctx.systemPrompt.section`, zero user bytes, zero KV-cache churn), G2 `readiness`/`readyQueue` default-on after A/B + intro refinement, G3 `agent/pre-step` user-role tail re-anchor (zero KV-cache busting, self-filtered from scans), G4 bounded soft completion guard via DSH 0.3 `agent/turn-stopping` + `agent.steer` (hard caps, proposal escape hatch, no-progress circuit breaker, user-cancel priority, one-click pause) with 0.1/0.2 graceful degradation, G5 DS long-horizon execution A/B | Implementation before E0 review & A/B pre-registration, record-schema changes, any user-editable bytes entering `system`-role, unbounded continuation loops or blocking user cancellation, direct model writes to progress/standing charter, replacing host security/tool policy, triggering compaction (0.5.2), breaking the 17-version DSH matrix, turning completion guard on by default without passing A/B |
| `0.5.2` | Adaptive proactive compaction & anti-semantic-degradation loop (`0.5.x` Plan A step 3, zero record-schema change): C1 authoritative pressure metering via `assistant/message.usage` + `request/context.contextWindow` (and optional `ctx.tokenMeter`) + UI pressure card, C2 cache-friendly dual-threshold/milestone triggers invoking optional host `ctx.compaction` (idle `compactNow` primary path; mid-turn `compactRegion` gated on E0 live lock probe; cooldown/min-gain/recursion guards), C3 bounded pre-compaction flush (pending-only, timeout non-blocking) + post-compaction `RuntimeContextProjection` re-anchor & delta fact catch-up, C4 `off`/`advisory` (default)/`auto` modes & multi-compaction A/B, owner-only `triggerCompaction` Remote | Implementation before E0 probe & A/B pre-registration, record-schema changes, replacing or rewriting the host compaction backend, adding `@deepseek-ai/dsh-compaction` as a required `peerDependencies` (breaks older DSH compatibility), auto-triggering compaction from character heuristics without authoritative usage/window, auto-applying flushed/delta facts, bypassing cooldown and thrashing DeepSeek KV prefix cache, making `auto` default without passing A/B |
| `0.6.0` | Independent follow-ups: cross-session template export/import & same-project old-session import (gated on 17-version DSH cross-session ABI probe), draft-time candidate edges (calibration prompt v3 + `applyBootstrap` same-batch `requires` + 0.3.4 frozen A/B re-run), `memoryFocus` experiment, conditional E6 assessor | Cross-session enumeration before 17-version ABI probe, default-on candidate edges without 0.3.4 A/B re-run, silent cross-session auto-apply, a general long-term memory store |

## 16. `0.3.x` GUI line, `0.3.3` extraction, `0.3.4` calibration, and `0.4.0` contract upgrade

The `0.3.0`–`0.3.2` line published the all-section GUI design, dependency graph, and accessibility/evidence
convergence. `0.3.3` (published 2026-11-24) added structured draft extraction and optional automatic language
following. The GUI remains client-only except for the additive draft methods documented in the extraction design.

`0.3.4` (decided 2026-11-24) adds opt-in model calibration of review drafts on top of the shipped 0.3.3
infrastructure: semantic aggregation, readable rewriting in the UI language (translation remains an independent fallback so both may call), and
original-vs-calibrated diff review, with zero record-schema change and full degradation to the deterministic
draft. `0.4.0` (scope decided 2026-11-24; revised 2026-12-08) is the full contract-capability upgrade — readiness,
stall detection, execution memory with record schema v3, relation upkeep, compaction-delta drafts (auto-collected
after every compaction, reviewed, then merged into the existing charter), and history completion — with detailed
design (E0) required before implementation. 0.4.0 ships complete: E1–E5 are all release gates with no partial
split; the conditional assessor (E6) is not a release gate.

Authority: [charter-gui-v1.zh.md](charter-gui-v1.zh.md) (`Active`), [the extraction design](charter-draft-extraction-v1.zh.md)
(`Active`, released with 0.3.3), [the calibration design](charter-draft-calibration-v1.zh.md) (`Historical`, published 0.3.4,
0.3.4 development scope), and [the execution upgrade design](charter-execution-v1.zh.md) (`Active`,
0.4.0 released).

## 17. `0.5.x` series: DeepSeek long-horizon fact guidance, goal guidance, and adaptive early compaction (`Proposed`, Plan A)

Master overview: [charter-05x-series.zh.md](charter-05x-series.zh.md) (`Proposed`). Planned in three focused releases following Plan A, each gated on its own E0 detailed design freeze and pre-registered execution-metric A/B:

- **`0.5.0`** ([2026-12-22-charter-050-redesign.zh.md](../history/2026-12-22-charter-050-redesign.zh.md), `Historical`; published 2026-12-22): dual-layer memory (`dsh_charter_projects_v1` + `recordSchemaVersion: 4` with `agentRole`/`originProjectEntryId`), ZH/EN chatter filtering (no message auto-prefill), independent scan fact extraction + Host `sourceQuote` span lookup + chained supersede + read-only workspace file probes (preserving source evidence), controlled `pinned` projection (≤ 6), from-scratch `charter.css` rewrite, and modernized Bézier dependency graph.
- **`0.5.1`** ([charter-guidance-051.zh.md](charter-guidance-051.zh.md) v2, `Implemented — pending release acceptance`; local acceptance passed, G5 A/B not executed so all model-visible switches default off): W0 two-tab IA consolidation plus goal guidance, long-horizon tail re-anchoring, and bounded anti-premature-stop (zero schema change) — G1 static plugin protocol (`ctx.systemPrompt.section`, zero user bytes, zero KV-cache churn), G2 `readiness`/`readyQueue` default-on after A/B, G3 `agent/pre-step` tail re-anchor, and G4 bounded interruptible soft completion guard (`agent/turn-stopping` + `agent.steer`, hard caps, escape hatches, no-progress circuit breaker, one-click pause, graceful 0.1/0.2 degradation).
- **`0.5.2`** ([charter-compaction-052.zh.md](charter-compaction-052.zh.md)): adaptive proactive compaction & anti-semantic-degradation loop (zero schema change) — C1 authoritative pressure metering (`assistant/message.usage` + `request/context.contextWindow` + optional `ctx.tokenMeter`), C2 cache-friendly dual-threshold/milestone triggers invoking optional host `ctx.compaction` (idle `compactNow` primary path; mid-turn `compactRegion` conditional on an E0 live lock probe; cooldown/min-gain/recursion guards), C3 bounded pre-compaction flush + post-compaction `RuntimeContextProjection` re-anchor & delta fact catch-up, and C4 `off` / `advisory` (default) / `auto` modes.
- **Three formally recorded bounded boundary evolutions**: (1) `0.5.0` permits only user-explicitly `pinned` `environment` items (≤ 6) in standing prompt; (2) `0.5.1` adds a user-controllable, bounded, interruptible soft completion guard (never hard security/tool enforcement); (3) `0.5.2` invokes optional host `ctx.compaction` proactively under authorization and anti-thrashing guards (never replacing the host compaction backend).
- **`0.6.0`** remains split out for template export/import & same-project old-session enumeration (gated on a 17-version DSH cross-session ABI probe; `dsh_charter_projects_v1` shared memory ships in `0.5.0`), draft-time candidate edges (calibration prompt v3 + 0.3.4 A/B re-run), `memoryFocus`, and conditional E6 assessor.
