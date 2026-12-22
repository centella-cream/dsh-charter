# Changelog

English | [中文](CHANGELOG.zh.md)

All notable changes to `dsh-charter` are recorded here. The project follows a pre-1.0 version line while the
DSH plugin ABI is still moving.

## 0.5.1 — 2026-12-22 (release candidate)

- **Two-tab information architecture:** the Pane now has two primary tabs — **Contract** (pending-proposal inbox
  that disappears at zero → objective → deliverables → invariants → folded execution path → execution facts →
  folded model-context preview) and **Memory & Extract** (project memory, message proposals, history scan,
  folded archive timeline) — plus a **Maintenance** utility view (health overview, storage & recovery, folded
  validators and low-level state). Pure client change: no record, wire, or schema change for the IA.
- **Opt-in goal guidance (all model-visible switches default off):**
  - `guidance.protocolEnabled` registers a static English execution-protocol section through
    `ctx.systemPrompt.section` — zero user bytes, zero interpolation, constant for the process (no KV-cache churn).
  - `guidance.reanchor.enabled` appends a bounded (≤ 1 KiB) `<charter-anchor>` user-role notice at
    `agent/pre-step` after `minSteps` (default 8, ≥ 3) steps or `minTokens` (default 16000, ≥ 4000) estimated
    tokens since the last charter snapshot; tokens are estimated from **UTF-8 payload bytes ÷ 4**. Never duplicates
    a snapshot the host is about to re-send, and never rewrites the history prefix.
  - `completionGuard.enabled` steers once at `agent/turn-stopping` when ready deliverables remain (≤ 1 KiB
    `<charter-guard>` notice), capped by `maxNudgesPerTurn` (default 2) and halted by a no-progress breaker
    (`maxNoProgressNudges`, default 1); yields to cancellation, pending external steering, pending
    done/blocked/cancelled proposals, unhealthy records, and a per-session **pause** control.
  - Guidance messages carry `source.kind = 'charter'` and are structurally excluded from message candidates,
    history scans, and evidence lookup.
- **Remote:** additive `charter/setGuidanceControl` (32nd method, owner/user, memory-only pause state);
  `executionDiagnostics.guidance` optional status field. A guidance status strip appears on the Contract tab only
  when at least one guidance capability is enabled.
- **A/B not executed:** the pre-registered execution A/B (G5) has **not** been run; every guidance switch and
  `readiness` therefore stay off by default. Enable them explicitly to evaluate.
- **Tests:** 64 files / **711 tests**, including a real `AgentLoop` test (agent-loop testkit + fake adapter) for
  one persisted guard steer followed by a no-progress halt; 17-version DSH matrix PASS; zero record-schema change.

## 0.5.0 — 2026-12-22 (published)

- **Dual-layer memory:** new project-level shared memory domain `dsh_charter_projects_v1` alongside the session
  contract. The Host derives the project key server-side from the workspace / git root; owners can promote
  accepted invariants, decisions, and environment facts (`projectMemoryList` / `projectMemoryPromote` /
  `projectMemoryRemove`), and imports go through the normal atomic Change Set (never direct prompt injection).
- **Record schema v4:** lazy zero-write projection for v1–v3 records, first 0.5.0 mutation writes v4 in one CAS
  write; new pinned facts, read-only probes, chain supersede (`proposedSupersedes`), and optional `agentRole` /
  `originProjectEntryId`; 0.4.x reads v4 under its read-only `future-schema` fence.
- **High-signal fact capture:** deterministic zh/en chatter filter; message proposals no longer auto-prefill;
  history scan adds bounded assistant text and degradation disclosure; delta collection extracts pending fact
  candidates (`extractFacts`); `charter_propose` accepts `sourceQuote` (Host span lookup on a unique match) and
  `agentRole`; chain supersede / contradiction scan is opt-in; read-only workspace probes (`sha256:` / contains).
- **Deterministic fact guidance:** standing prompt orders decisions `pinned > order`; user-pinned environment
  facts (at most six) enter the prompt; facts never join the dependency graph; fork/prompt equivalence preserved.
- **GUI rewrite:** `charter.css` rewritten from scratch (self-guarded radii, tonal elevation, no nested heavy
  borders), single calm empty-state guide card, plain-language Workspace/Review/Diagnostics, project-memory import
  panel, source-evidence/agent-role/integrity pills, and a modern Bézier dependency graph with focus/history/zoom/
  edge states and subgraph highlighting; 33 static host tokens + 1 dynamic fallback; `verify:ui-metrics` PASS.
- **Tests/tooling:** M0 jsdom/Testing Library render tests; 60 files / **691 tests**; `compat-matrix --refresh`
  mode and refreshed tracked lockfiles for the new devDependencies; clean-checkout typecheck fix.
- **DSH compatibility:** 17-version matrix PASS on `0.1.7-rc.2`–`0.3.0-rc.4`; running baseline `0.3.0-rc.4`;
  `engines.dsh` bounded range and exact peer/`dshReleases` evidence unchanged.
- **Docs/README:** README/README.zh refreshed for 0.5.0, including new Pane screenshots and the redesigned
  dependency map (real Web UI, synthetic demo sessions); release notes and rollout/rollback guidance updated.

## 0.4.3 — 2026-12-20 (published)

- GUI tier-1 visual revision (W6 layer): rebuild the effective type scale (16px section headings, 14px area
  tabs with 600 active weight, 12px meta floor), widen framed utility panels and the dirty action bar
  (14/16px and 10/14px padding with soft borders), clear residual box borders on Review/Diagnostics
  document rows, soften the inline editor surface, wire the monospace font channel to keys/seqs/revisions/
  scan citations/error details, unify overdue backlog styling (`.charter-warningline`), and stop hiding
  live `role="status"` hints inside `.charter-card`. Interaction and accessibility contracts unchanged.
- Execution-memory proposal channel: `charter_propose` accepts decision/environment facts (pending-only,
  agent-tool provenance) and rejects `requires` on facts; Review Center pending list and tab badge now
  surface pending facts with Decision / Environment fact labels. Facts never join the dependency graph and
  never enter the prompt until accepted.
- Relation diagnostics (E3 wrap-up): affected-relation hints in the Change Set panel for lifecycle ops
  (displaying `D<n>` keys and labels, and clearing resolved accepted edges when retargeted in the same
  Change Set; pending proposals strip automatically), plus an optional `relationCoverage` wire field and a
  visible dependency-coverage line in the execution diagnostics card when deliverables exist.
- DSH compatibility: probed `0.3.0-rc.3` and `0.3.0-rc.4` and added both to the exact matrix evidence set and
  peer ranges (17 verified versions; devDependencies baseline `0.3.0-rc.4`). The rc.2 → rc.3 guide only touches
  Chat-preset tools/CWD, Computer Use defaults/skills, and CUA build cleanup; rc.3 → rc.4 has no guide items.
  The compatibility harness now uses a 20s per-test timeout to avoid slow shared-CI-runner timeouts on the
  `0.1.7-rc.2` graph.
- Docs: 0.4.3 usage/visual/diagnostics sections in the user guide; scope/E0 records the E2/E3 wrap-up; README Pane
  screenshots refreshed at `v0.4.3` from the real Web UI (`0.3.0-rc.4` host).

## 0.4.2 — 2026-12-14 (published)

- Restore the bounded DSH compatibility-range policy: `engines.dsh` and DSH peer ranges admit future 0.3.x
  (and future 0.2.2 RCs) without a plugin rebuild, while excluding known-incompatible alpha lines and 0.4.0+;
  `dsh.compatibility.dshReleases` remains the exact 15-version matrix evidence set. Fixes the exact-list
  regression introduced in 0.4.0/0.4.1.

## 0.4.1 — 2026-12-14 (published)

- Compatibility patch for DSH `0.3.0-rc.2`: add it to `engines.dsh`, all DSH peer ranges, and
  `dsh.compatibility.dshReleases`; update the development/compatibility graph and tracked lockfile; refresh
  README screenshots. The `0.3.0-rc.1` → `0.3.0-rc.2` guide only retires the optional Computer use bundle,
  which the plugin does not use; no feature, record, prompt, Remote-wire, or migration change.

## 0.4.0 — 2026-12-14 (published)

- Add readiness/ready-queue projection and stall diagnostics, including pending-backlog overdue and
  unprojected-decision counts.
- Add execution memory: decision/environment facts with edit/archive/restore, progress proposals, and record
  schema v3 with v2→v3 lazy migration and a downgrade fence.
- Add relation upkeep: pending prerequisite proposals, Review Center resolve, and lifecycle cascades.
- Add compaction-delta drafts with summary watermarks, manual/automatic collection, calibrated candidates,
  language following, source attachments, retry/degraded handling, and Review Center provenance.
- Add manual history-completion scans with bounded sources, `inferred` candidates, selection/apply, and
  provenance.
- Narrow 0.4.0 scope: draft-time candidate edges, relation-maintenance diagnostics, E1 signal ④, and the facts
  evidence product-write path are deferred to 0.4.x.
- Support DSH `0.3.0-rc.1`: React 19 client types, the 0.3 session-store/session-data split in the test harness,
  native tool-registry tests, and the DSH 0.3 slot package entries; all fourteen declared DSH versions pass the matrix.
- Fix compaction-delta review: expose summary/collectability in delta status so the manual Collect button only appears
  when a summary can actually be deposited, and report collection failures. Pending delta proposals no longer mark a
  reviewed history draft stale; only an accepted standing-contract change does, with the draft rebased to the new
  revision.
- Fix Review Center dead actions: hide the history recheck controls for a non-empty Charter, expose history-scan
  enabled/model availability through execution diagnostics so the scan button is disabled with a reason
  instead of failing repeatedly, and move the scan section to the end of the Review Center with standard card styling.
- Enable the 0.4.0 history-completion scan by default. It remains a manual, explicitly triggered action with the
  disclosure shown in the scan section; the separate calibration consent gate no longer blocks it.
- Render scan candidates as compact two-column rows: checkbox and Include label on the left, candidate text and
  provenance on the right, instead of stacking a stretched checkbox above the text.
- Keep a successful history-scan result and its selection in the per-Session draft, so switching away from the
  Conversation view and back no longer discards the scan draft. Scan actions now sit in the card header, and
  aggregated model candidates are split on sentence/semicolon/list boundaries into atomic review rows.
- Make the whole history-scan check cell a label with an explicit 16px checkbox hit area, so hovering or clicking
  the visible checkbox selects the candidate just like clicking Include.
- After applying history-scan candidates, mark the scanned compaction summaries as covered by the delta watermark so
  the automatic delta collector cannot immediately add a second compaction-summary batch after the manual apply.

## 0.3.5 — 2026-12-01 (published)

- Fix structured draft apply: the Host publishes `items`; the client now reads the same field instead of the
  non-existent `draftItems`, so edited candidates keep their `d-*` refs.
- Serialize calibration and language normalization: a late translation cannot overwrite a completed calibration
  run, and fresh drafts clear stale run ids, source handles and objective refs.
- Accept user-edited objectives in legacy, structured and calibrated bootstrap apply; a supplied candidate ref
  still binds the objective to the reviewed draft, while its text may be shortened or rewritten.
- Recover calibration state after a source reconnect; a calibration-only draft with a user-written objective falls back to structured routing so Apply is not blocked.
- Show the Host `detail` for draft-apply failures and localize calibration error codes, including the interrupted-calibration label.
- Add regression coverage for objective edits, translated/calibrated draft apply, failed calibration followed by
  translation, and namespace/ref rejection guards.

## 0.3.4 — 2026-11-25 (published)

- Opt-in draft calibration: capability status, consent gate, strict one-shot Host `ctx.llm` call,
  semantic aggregation/readable rewriting, bounded candidate validation and in-memory run cache.
- Additive `charter/calibrationStatus` and `charter/calibrateBootstrap` Remote methods; additive
  `applyBootstrap.calibrationRunId`; `c-*` candidates with `mergedFrom` and Host-only evidence excerpts.
- No record schema, standing prompt, or model tool changes; `0.3.2`/`0.3.3` records remain readable.
- Calibration is disabled by default. The v8 adaptive-batched core passes a real 10-turn default-parameter engineering run; the v9 contractness gate prevents heading/status/history/optional material from entering the contract, and v10 adds classified Remote errors, source-provenance objective/deliverable kinds, visible conflicts, strict-wire batch diagnostics and degraded-part remapping; v11 restores shortened objectives from source and protects contract deliverables under the candidate cap. A/B, zh→en, full L4 and Desktop formal gates are waived by the release owner for 0.3.4; npm/GitHub release passed.

## 0.3.3 — 2026-11-24 (released)

Structured draft extraction and automatic zh/en language following. No record-schema, prompt-projection, or model-tool change.

### Added

- `charter/bootstrapDraft`: structured candidates with stable refs, language tags, duplicate folding, and oversized/truncated markers.
- Sentence-boundary-only semantic splitting; no silent hard-split fragments.
- Exact and conservative prefix duplicate folding with representative, fold count, and member refs.
- Automatic zh/en normalization: when the draft language differs from the DSH UI locale, the Host performs one bounded strict-JSON translation call through the session model; missing/invalid models fall back to the source draft with a visible notice.
- Compatibility: DSH `0.2.2-rc.4` and `0.2.2-rc.5` added to `engines`/peer/`dshReleases`; thirteen-version local matrix covers the latest `0.2.2-rc.5` baseline.
- Additive `objective.initialize.clientRef` and structured `applyBootstrap` validation; legacy `charter/bootstrap` and `applyBootstrap` behavior stays byte-compatible.

### Verification

- Source gates and new structured/translation tests are expected on the final tree; run the full `npm run check` before release.
- This release is published.

## 0.3.2 — 2026-11-16

Accessibility/evidence convergence patch for the 0.3.x line. No record-schema, Remote-wire, or prompt change.

### Added

- Root-text graph scaling: when the root font size exceeds 16px, the whole graph canvas scales as a unit
  (capped at 200%) and the viewport becomes scrollable, avoiding new node-text clipping.
- A source metric for the graph's 44px path hit target and a pure `graphTextScale` test.
- Final-build evidence for empty/staged/applied/conflict-confirmation, forced-colors, reduced-motion, and
  breakpoint/root-font measurements.

### Changed

- Reconciled the 0.3.0 GUI design header and Appendix D against the published 0.3.0/0.3.1 releases; carried
  unfinished manual gates explicitly into 0.3.2.
- Marked the dependency-graph design Active with real AT and root-text gaps as public known gaps.
- Refreshed verification's current-status section for 0.3.1/0.3.2 and cleaned roadmap/docs-index pending wording.

### Verification

- `npm run check`: 42 files / **500 tests** PASS; token coverage over 11 declared DSH versions PASS;
  `verify:ui-metrics -- --gate=final` PASS.
- Eleven-version source matrix PASS on the 0.3.2 tree.
- Manual gates still open: real VoiceOver/NVDA, native Desktop window matrix, and final human sign-off on the
  frozen mockup side-by-side review.

## 0.3.1 — 2026-11-13

GUI convergence patch for the dependency graph, standing-envelope observability, and local traffic forensics.
No record-schema, Remote-wire, or prompt-projection change.

### Added

- Graph lane headings for execution/candidate/history, directional SVG arrows, a fourth history line style, and
  path-sized 44px edge hit targets.
- Diagnostics standing-envelope estimate: exact `charter_read standing` bytes against the 32 KiB cap, item and
  deliverable counts, `maxPromptBytes`, id overhead, and `<80%` / `>=80%` / over-cap states.
- `traffic-check` `charter_propose` call/rejection counts with display-key vs unknown-id classification, active
  charter-surface hashes, and a `traffic-diff` baseline comparator. Local diagnostics only; no telemetry.

### Changed

- Removed the unused `BuildRelationGraphInput.ops` input and the graph viewport's fixed `max-height`; the graph
  canvas grows with its layout.
- The frozen graph mockup/spec now documents lane headings, arrows, history line style, and the 44px edge hit
  contract.

### Verification

- `npm run check`: 41 files / **499 tests** PASS; ten-version token coverage PASS.
- Browser audit covers lane headings, arrow markers, 44px edge hit targets, adaptive viewport, no horizontal
  overflow at 860–1440, and 200% page scale; real AT/VoiceOver remains a separate manual gate.
- `verify:ui-metrics -- --gate=final` and the 0.3.1 source gates run on the final tree.

## 0.3.0 — 2026-11-13

Document-feel GUI release across Workspace, Review Center, and Diagnostics & Maintenance. No record-schema,
Remote-wire, or prompt-projection change.

### Added

- Underline area tabs replace the left vertical navigation; wide screens use a 720px document column plus a
  280px Change Set rail, and narrow screens keep the modal sheet.
- Document rows with aligned D-number/byte metadata, quiet row actions, dashed empty rows, skeleton, and inline
  notice; the Change Set rail is a quiet margin note with grouped ops and quiet unstage links.
- Px-geometry execution graph: fixed 184px nodes, three-layer anatomy, candidate/staged/active edges, static
  legend, compact inspector, and state-aware disclosure label.
- Approved `v0.3.0` version chip in the Pane header.
- `charter_read standing` exposes stable deliverable ids for `charter_propose.requires`; `D<n>` labels are
  display-only and invalid references fail explicitly.

### Changed

- Review Center and Diagnostics share the same document typography, row, chip, notice, and focus contracts.
- Client CSS is upserted by its owned style tag so hot reload replaces stale CSS without duplicate tags.
- Diagnostics is an explicit top-level route instead of a context-preview anchor.

### Verification

- `npm run check`: 39 files / **492 tests** PASS; ten-version token coverage PASS;
  `verify:ui-metrics -- --gate=final` PASS.
- Ten-version compatibility matrix PASS; release-candidate workflow runs exact-artifact package/recovery,
  fresh-profile and Gateway gates.

## 0.2.2 — 2026-11-11

Dependency-graph workspace view and explicit dependency-conflict confirmation. No record-schema, Host, Remote,
or prompt-projection change.

### Added

- Dependency graph in Workspace: a local ego view with execution, candidate, and replacement-history lanes,
  synchronized with the semantic dependency list.
- Isolated contracts render a bounded grid of execution nodes with an explicit "add a prerequisite" hint.
- Graph and candidate-history keyboard traversal: one Tab stop, arrow keys, `[`/`]`, Enter, Escape, and a skip
  link to the semantic list.
- Two-step Apply confirmation when a Change Set adds or worsens a dependency conflict; the affected deliverables
  are listed in the Change Set panel.
- Compact per-row prerequisite editor and 50-row windowing for the dependency list.

### Changed

- The dependency list is a compact summary plus a checkbox editor instead of a native multi-select; row counts
  expose "item i of N" to assistive technology.
- Graph edits and list edits produce identical `deliverable.requires` operations.
- Dense views degrade in order: hide replacement history, reduce depth, then hide the graph with an explicit
  reason.

### Fixed

- Graph-to-list and graph-to-proposal focus paths expand the visible window before moving focus.
- Local prerequisite labels are shown instead of internal item ids.
- Dependency graph edge keys include the relation kind, so requires and supersedes records with the same
  endpoints cannot collide.

## 0.2.1 — 2026-11-06

Post-`0.2.0` UI, diagnostics, and recovery-cache patch. No record-schema bump; existing `0.2.0` records remain
readable.

### Added

- Editable message proposals: selecting a user message preloads its full text into an editable body; edited
  proposals use manual provenance and the Host rejects non-human actors.
- Bounded recovery cache in the owner-only `dsh_charter_archives_v1` domain with `listArchives`/`readArchive`
  Remote entries: at most five snapshots per Session and 25 per profile, oldest-first eviction.
- Diagnostics separates fact validity checks from evidence integrity; proposal batches render the query-plane
  `sourceIntegrity` without an extra Host round trip.

### Changed

- Message-proposal, diagnostics, and recovery forms use one label/description hierarchy; the Pane header follows
  the lighter `dsh-context` page-title scale and spacing.
- Recovery lists cached snapshots directly; download export is independent from restore. Local JSON import stays
  available as an advanced path.
- README capability list and Pane screenshot describe the current 0.2.1 UI.

### Fixed

- Message proposal state resets when the Session changes; diagnostics state and feedback reset as well.
- Same-revision query views retain proposal batch integrity after an Apply.
- Cache snapshots survive Host restarts; no Session-disposal purge, and profile-wide LRU bounds orphan entries.
- Restore wording distinguishes cached recovery from imported files.

## 0.2.0 — 2026-11-05

Workspace and dependency-plan upgrade. Versioning from this release onward uses plain increments
(`0.2.0`, `0.2.1`, ...) and never an `rc` suffix.

### Added

- DSH `0.2.2-rc.1` compatibility across `engines.dsh`, every DSH peer range, `dsh.compatibility.dshReleases`, the tracked nine-version matrix, and its lockfile.
- Three primary areas: Workspace, Review Center, and Diagnostics & Maintenance. Workspace surfaces the
  current objective, invariants, dependency plan, and deliverables together.
- Deliverable `requires` dependencies with canonical graph validation (self-edge, dangling reference,
  inactive endpoint, and cycle rejection), derived prerequisite/readiness states, dependency-aware prompt
  rendering with stable `D<n>` local keys, and an editable prerequisite selector.
- Record schema v2 with in-memory v1 migration, proposal batches with typed source provenance,
  objective-proposal lifecycle, and bounded item/proposal/change query plus `summary`/`watchSummary` Remote
  projections. Query facet filters and final response caps remain tracked gaps.
- Review Center proposal-batch provenance and Change Set summary.

## 0.1.0-rc.6 — 2026-11-01

Compatibility, UI, and observability candidate. No product runtime code path, record schema, Remote method, model tool, or domain change beyond DSH `0.2.1-rc.5` metadata and the shortened model-facing `charter_read` description.

### Added

- DSH `0.2.1-rc.5` compatibility across `engines.dsh`, every DSH peer range, `dsh.compatibility.dshReleases`, the tracked matrix, and its lockfile; the Web/Desktop client entry remains the same `dsh.client` bundle.
- A help affordance on every Charter navigation section; hovering or focusing the `?` badge shows a one-sentence
  description of Overview, Objective, Invariants, Deliverables, History draft, Context, or Storage & recovery.
- The Context preview has Formatted JSON and Exact text modes. Formatted JSON is pretty-printed for reading, while
  the exact view and byte counter retain the model-visible bytes.

### Observability

- Added `scripts/verify/traffic-check.mjs`, a read-only Session transcript checker reporting model attempts,
  active-surface/historical/epoch snapshots, section churn, duplicate bytes, tool-schema bytes, token usage, and
  redundant `charter_read` candidates.
- Shortened the `charter_read` description to discourage redundant reads when the standing charter is already in
  runtime context.

### Documentation

- Consolidated the release, version, verification, compatibility, user-guide, and README documentation around
  the release state: rc.6 accepted and published, rc.5 as the previous accepted release, and the historical rc.4 release.
- Removed stale pre-tag instructions and outdated install claims.
- Pinned the toolchain devDependencies to exact versions (React `18.3.1`, TypeScript `5.9.3`, `@types/node` `22.20.5`, `@tsdown/css` `0.22.2`) so the rc.5 compatibility update does not drift with range resolution.
- Added the version badge in the Charter header as an accepted rc.5 scope addition; the rc.6 client constant is
  synchronized with `package.json` by the existing drift test.

### Release state

- `0.1.0-rc.6` passed formal acceptance and is published under npm `latest`/`next`; GitHub Release uses recovery tag
  `v0.1.0-rc.6-republished`. `0.1.0-rc.5` remains the previous accepted release; its canonical GitHub tag/release is
  pending restoration.
- `0.1.0-rc.6` passed formal acceptance and is published under npm `latest`/`next`; GitHub Release uses recovery tag `v0.1.0-rc.6-republished`.

## 0.1.0-rc.5 — 2026-10-29

Pre-stable correctness and release-hardening candidate. Candidate-green; rc.5 is now published to npm, while its canonical GitHub tag/release is pending restoration. No new 0.2 capability, domain, Remote method, or
persistent schema version.

### Added

- Visible-only history review: bootstrap candidates start unselected, the review exposes a stable 40-row window,
  and fresh planning/text admission only see shown rows. Replay still sends the exact retained request.
- Forward-schema read-only fence: a higher finite `recordSchemaVersion` is `future-schema / recoverable:false`;
  prompt/tool/edit/initialize/restore cannot overwrite it, while diagnostic export preserves the raw record.
- Split local-work discard APIs and UI, with a confirmed full-discard summary; unknown-outcome evidence is cleared
  only by explicit Abandon.
- Committed/projected counts, a neutral revision, objective staging controls, explicit Apply block reasons, and
  empty-Charter CTAs in all terminal bootstrap phases.
- UTF-8 archive-preview admission; explicit `cryptoUnavailable` when WebCrypto is missing or rejects.
- Connection error kinds, expandable escaped technical details, composer-specific ARIA labels, meter semantics,
  and larger narrow/coarse-pointer touch targets.
- Seven-version compatibility metadata in all declaration sites, a tracked pnpm-isolated compatibility runner
  (minimum through rc.4), and one-artifact release candidate/promote workflows. A real `TypertGatewayService` smoke installs the exact artifact on isolated rc.3/rc.4 graphs and covers
  owner/guest edit, Session resource denial before business dispatch, maintenance refusal, pre-dispatch cancellation, and
  missing-principal fail-closed behavior; write-uncertain replay is simulated, not a mid-dispatch fault.

### Verification

- `npm run check` and the current exact-artifact/packed smoke commands are the source of truth; real Gateway,
  browser recovery, Desktop ABI, and real-model compaction remain separate acceptance gates.
- No record schema version bump and no domain change; rc.4 records remain readable.
- Release state: tag `v0.1.0-rc.5` exists, exact artifact SHA-256 is recorded in `SHA256SUMS`; rc.5 is not published to npm yet.

## 0.1.0-rc.4 — 2026-10-27

Compatibility-only patch for DSH `0.2.1-rc.3` and `0.2.1-rc.4`. `0.1.0-rc.3` declared exactly five DSH versions
and correctly rejected installation on DSH `0.2.1-rc.3`; the plugin API itself required no change.

### Changed

- `engines.dsh` and every DSH peer range now list the seven verified versions: `0.1.7-rc.2`, `0.2.0-rc.1`,
  `0.2.0-rc.2`, `0.2.1-rc.1`, `0.2.1-rc.2`, `0.2.1-rc.3`, `0.2.1-rc.4`.
- DSH `0.2.1-rc.4` becomes the primary development baseline; `0.2.1-rc.3` is verified by the same full matrix.
- No record schema, domain, Remote, or client behavior changes; rc.3 records upgrade without migration.

### Verification

- Full typecheck, build, client/remote smoke, and 25 files / 331 tests pass on `0.2.1-rc.3` and `0.2.1-rc.4`.
- The seven-version matrix passes 331/331 on every declared version.
- Normal, exact-artifact, and packed recovery smokes pass on the final tarball; public CI passes on Node 22.19.0/24.

## 0.1.0-rc.3 — 2026-10-26

Authority-preserving recovery release. The Charter record is now opened through one structured state machine, an
absent record on a restored Session is never auto-replaced, and owners can export a complete archive and restore it
to the same Session lifecycle.

### Added

- Source-aware initialization: `startup` may create a root or fork record; `resume`, `clear`, `compact`, `reattach`,
  and unknown sources stop at `absent-unconfirmed` without writing. `session/created` records intent only;
  `agent/created` is authoritative; inferred/authoritative startup intents are coalesced; `edit` no longer creates a
  record implicitly and returns `INITIALIZATION_REQUIRED`.
- Structured `CharterRecordState` on the Host view and Remote wire (`healthy`, `absent-unconfirmed`, `invalid`,
  `lifecycle-mismatch`, `unknown`, `write-uncertain`) plus `capabilities.recordMaintenance`, `maxRecoveryBytes`, and
  `maintenanceLimit`; `recordState` is Host-derived and never persisted. Central inspection covers schema,
  consistency, and lifecycle with a loose-identity recoverable flag.
- Complete-record export and controlled restore: owner-only `exportRecord`, `initializeRecord`, and `restoreRecord`
  Remote methods (six methods total) with Session resources, strict codecs, and an outer restore contract that checks
  only small fields before capability/owner/storage access. Archives carry identity, current snapshot, bounded
  history, mutation receipts, and a payload digest; restore requires the same Session and lifecycle, revalidates
  everything, refuses healthy targets, and preserves archived current/history/mutations while appending only a
  maintenance receipt.
- Bounded `recentMaintenance` receipts (default 16) inside `recordSchemaVersion: 1` records, enabling exact replay of
  initialize/restore after a lost response (including restore followed by an ordinary edit) and `OPERATION_ID_REUSED`
  for one operation id with different content.
- Write-uncertain fencing: a storage rejection after a possibly durable write publishes no proposed content, stops
  prompt injection and `charter_read`, rejects edit/initialize/restore/export, emits one structured watch demotion,
  never overwrites the key again in the same Host lifetime, and converges from the medium after restart. Known
  pre-flight `DomainError`s (`missing-key`/`closed`) remain definite outcomes and do not fence.
- Per-Session mutation queue for startup initialization, explicit initialization, ordinary edit, and restore, with a
  re-read/CAS at every queue slot.
- Storage & recovery Pane section after Context: record health/revision/lifecycle/digest/over-budget, sensitive
  complete-record export download, archive file selection + preview, two-step confirmation for explicit empty
  initialization and restore, absent-unconfirmed guidance (including "missing or unreadable; cannot distinguish"
  and stop-the-Host backup advice), write-uncertain restart copy, and capability/record-limit copy. English and
  Chinese copy, light/dark and narrow layouts, keyboard/focus styles.
- Verification: scripted storage fault matrix (open/load/put/update controls incl. reject, defer,
  commit-then-reject), real-JSON Host recovery scenarios, and a final-artifact recovery smoke
  (`scripts/verify/recovery-smoke.mjs`) that runs against the packed tarball: export → remove → restore → two
  restarts with record/state/prompt/tool-projection comparison → healthy-target refusal → packed fault subset; the
  complete source fault matrix is covered by Host tests.

### Changed

- New deterministic business codes: `INITIALIZATION_REQUIRED`, `INVALID_ARCHIVE`, `RECORD_CONFLICT`,
  `OPERATION_ID_REUSED`, `RECOVERY_UNSUPPORTED`.
- Remote namespace expanded from three to six methods; old Host frames default `recordState` to
  `unknown/legacy-host` and `capabilities.recordMaintenance` to false. Same-revision record-state/digest/capability
  changes now emit changed frames and survive watch/client dedupe.
- Client attempt state now covers initialize/restore with exact operation id/lifecycle/target digest/archive
  retention, shared replay/abandon rules, and stable RemoteError classification (documented pre-dispatch failures are
  definite, all possibly-executed failures retain the request; no message/`instanceof` matching).

### Fixed (audit follow-up)

- Removed the read-triggered lazy startup path entirely: a view/watch read in the `session/created → agent/created`
  gap never infers `startup`, writes nothing, and classifies absence as `absent-unconfirmed`; only the authoritative
  `agent/created(startup)` creates a record. Probe tests cover a gap view over absence, malformed/version-rejected
  bytes (byte-identical), and a missing fork child (not re-forked).
- Restore now refuses ambiguous maintenance evidence: an archive whose own record already contains the request
  operation id, while the target has no matching replay receipt, returns `OPERATION_ID_REUSED` without writing; both
  initialize and restore assert record consistency immediately before the durable put.
- `maintenanceLimit: 1` no longer keeps the whole receipt array (`slice(-(limit-1))` bug); exactly the current receipt
  survives, with a test.
- Shutdown closes admission, drains initialization and per-Session mutation queues, then closes the medium; startup
  puts run inside the per-Session queue with a fresh re-read/CAS so they cannot overwrite a concurrent
  initialize/restore.
- Maintenance replay reports the receipt's original result revision (not the current revision after a later edit);
  the view remains the current authority.
- Client archive preview verifies the payload and record digests with WebCrypto, shows export time/source Session,
  includes the envelope in the size check, and requires a healthy, integrity-checked archive before restore is
  offered; export/initialize/restore use the shared admission predicate with localized disabled reasons; destructive
  confirmations reset on section/target/archive/lifecycle changes and provide Cancel; in-flight and unknown-outcome
  states have separate live-region semantics; export failures are localized by deterministic code; the dark-mode
  `prefers-color-scheme` file-input override was removed in favor of DSH tokens; lifecycle display no longer exposes
  the raw cwd JSON.

### Fixed (post-review races)

- Queued `initializeRecord`/`restoreRecord` re-confirm the live Session object and lifecycle and re-check the
  write-uncertain fence before any target read; a replaced Session returns `LIFECYCLE_MISMATCH` without writing.
- A lifecycle change during an in-flight maintenance request converts the attempt to `unknown` and clears
  `maintenanceSaving`, so Retry/Abandon remain reachable.
- A failed maintenance result's authoritative view is accepted before classification, exposing write-uncertain
  immediately instead of the pre-write state.
- Archive selection and record export use request generations; a slower earlier file/export cannot overwrite a newer
  selection or complete against a different Session/lifecycle.
- Complete restore requests and exported/re-restored archive envelopes are checked against `maxRecoveryBytes`;
  `exportedAt` is bounded to the JavaScript Date range and UI previews use safe formatting.

### Security

- Maintenance is owner-only and requires DSH 0.2.1+ principal/resource enforcement; on 0.1.7/0.2.0 the Host fails
  closed with `RECOVERY_UNSUPPORTED` before deep archive parsing or storage access. Archives contain user text and
  are labeled sensitive; payload digests detect accidental corruption, not malicious provenance.

### Known limitations

- **rc.2 downgrade:** rc.2 uses a strict record schema without `recentMaintenance`. Once rc.3 writes a maintenance
  receipt for a Session, rc.2 isolates that Session as schema-invalid (no injection/editing) while preserving the raw
  record; upgrading back to rc.3 restores access. Records without maintenance operations stay readable by rc.2. This
  is forward-readable upgrade compatibility, not rc.2 rollback compatibility.
- The storage API still cannot distinguish a missing record from an unreadable outer document; the UI/Plugin reports
  "missing or unreadable; cannot distinguish", never claims corruption was identified. Stop the Host and back up or
  repair the storage file if forensic bytes are needed.
- `maxRecoveryBytes` defaults to 4 MiB (at least `maxRecordBytes + 64 KiB`, 16 MiB hard ceiling). A profile whose
  record budget leaves no room disables maintenance (`recordMaintenance:false`, reason `record-limit`) and requires
  offline backup after stopping the Host; the existing record limit is never silently lowered.
- Bounded maintenance receipts: replay is guaranteed only while the receipt remains in the window.
- No cross-Session/cross-lifecycle import, healthy-record overwrite, or force option. No v2 domain or migration.

### Tests

- 25 test files / 330 tests (`npm test`), including the new core archive/maintenance suite, Host recovery/fault
  scenarios, Remote six-method contract, client attempt/classification tests, and real `react-test-renderer`
  recovery UI tests; plus the packed-artifact recovery smoke and the five-version matrix.

## 0.1.0-rc.2 — 2026-10-24

Small patch candidate: a Pane hook-order crash fix, a security upgrade, and release-channel/doc corrections.

### Fixed

- `CharterPane` no longer crashes with "Rendered more hooks than during the previous render" when a Session
  transitions connecting/null → ready or error/null → retry → ready: the replay-state predicates
  (`editReplay`/`bootstrapReplay`/`unknownReplay`) and the `confirmAbandon` reset effect now run above every early
  return, so hook order is invariant across connection states.
- Real `react-test-renderer` regression tests (three cases: connecting/null → ready, error/null → retry → ready,
  ready → revision update) exercise the actual Pane component; the pre-fix code fails them with the exact
  "Rendered more hooks than during the previous render" error.

### Security

- Upgrade `zod` from `4.4.3` to `4.6.7` exactly (GHSA memory-exhaustion advisory for oversized constrained
  collections). `npm audit --omit=dev` reports 0 vulnerabilities and `npm ls zod` shows the production dependency
  at 4.6.7; because tsdown inlines Zod into the browser bundle, the full build/wire/client-bundle/package smoke
  and the five-version compatibility matrix are re-run against the upgraded build.

### Tests

- 20 test files / 263 tests (`npm test`), including the three real `react-test-renderer` Pane regression tests;
  the repaired hook placement is required for two of them.

### Changed

- Version and current-release documentation move to `0.1.0-rc.2`; historical `0.1.0-rc.1` evidence and CHANGELOG
  history are preserved.
- Channel policy is now explicit and deliberate: rc.2 is published under the `next` dist-tag, and we also point
  `latest` at the newest RC until a stable release exists. This is our current policy (npm keeps a `latest` tag and
  we choose where it points), not an npm requirement or a claim about npm's behavior.

## 0.1.0-rc.1 — 2026-10-22

Initial MVP.

### Added

- Durable per-Session charter in a `dsh-storage-domain` domain (`dsh_charter_v1`).
- Original/current objective, invariants, deliverables, review/lifecycle/verification/progress state.
- Atomic single-record Apply with revision conflicts, idempotent mutation receipts, quota admission, and
  bounded history.
- Deterministic user-role runtime context injected through `systemPrompt.context()`.
- Read-only `charter_read` tool with standing and all-item views.
- One-time fork copy of the parent charter with re-minted item ids.
- Non-live sessions (for example a Desktop session opened in a separate Web process) show their stored charter
  read-only with an explanatory notice, then upgrade in place when the session becomes live instead of failing
  the Remote stream with a raw "not live" error.
- Redesigned Charter pane with DSH semantic tokens: compact page header and budget meter, sticky Preview/Discard/
  Apply toolbar, objective card, responsive invariants/deliverables columns, hover/focus item actions, inline
  add composers, and light/dark support.
- Raised the default charter-contribution budget to 8 KiB, the objective to 4 KiB, and one item to 1 KiB. No path silently truncates:
  long history-draft items are split into candidates, over-limit fields are highlighted, and Apply is disabled
  until the selection fits the budget.
- Review-only history draft extracted deterministically from the latest compaction summary for an empty
  existing Session; no model call and no automatic write. The user edits/unchecks the draft and applies it.
- Complete English/Chinese localization for the Charter tab and pane, driven by `dsh-client-locale` and the
  active DSH language, including counts, statuses, buttons, placeholders, and error-code messages.
- Conversation-view Charter tab (中文「会话契约」/ English 「Charter」) with draft staging, conflict preservation,
  preview, archive/restore, supersede, pending review (history overflow; model proposal entry reserved), purge confirmation, progress, and verification
  controls. The tab is registered once at a stable high order (1000) and follows Chat, Trajectory, and common
  plugin tabs without ever re-registering itself.
- Session-scoped Remote stream and edit endpoints.
- Compatibility layer for DSH 0.1.7-rc.2 / 0.2.0 (`@Remote` resource fallback, prompt-context extra fields,
  actor fallback) and prompt-variable escaping for their interpolator.
- Self-contained factory-form browser bundle, with inlined CSS and bundled zod, matching the DSH Web module
  loader contract.
- History import now treats the real context byte budget as the gate, not per-kind active counts: overflowing
  candidates are applied in one atomic edit as pending proposals (`item.propose`) instead of blocking the draft.
  No candidate is dropped or truncated. The per-kind active caps were removed; storage limits were raised to
  `maxItems` 512, `maxPendingItems` 512, `maxOps` 1024, and `maxRecordBytes` 1 MiB.
- A newly built browser client now tolerates a view snapshot from an older Host that still exposes the legacy
  active-count limit fields, preventing a blank Charter pane during a host/client revision skew; a full Host
  restart is still required for the new pending-import semantics.
- Verified against DSH `0.2.1-rc.2` with no code changes required; the existing peer range and compatibility layer
  cover the release candidate.
- 260 tests across core, host composition, fork, idempotency, quota, prompt boundary, Remote stream, history
  extraction, client reordering, compatibility, and decorator compatibility. Verified on DSH `0.1.7-rc.2`, `0.2.0-rc.1`, `0.2.0-rc.2`,
  `0.2.1-rc.1`, and `0.2.1-rc.2`. The actual Web UI was exercised on `0.2.0-rc.2`: tab order, Chinese/English
  switching, objective and invariant editing, preview, Apply, and reload persistence.

### Security

- Principal-aware Remote actor resolution: DSH 0.2.1+ requires a `PeerScope.principal`. An absent principal
  is denied with `FORBIDDEN` instead of being elevated to `owner`; the owner fallback applies only to a
  runtime confirmed to be DSH 0.1.7/0.2.0 (no principal field).
- User-authored text never enters a system-role message.
- The model has no charter write capability.
- DSH 0.1.7-rc.2 and 0.2.0 cannot enforce per-Peer Remote resources; the plugin degrades to live-Session and
  lifecycle checks and documents the restriction.

### Known limitations

- Watch/edit frames still carry the full item set for a maximum-size charter; splitting history into a paged
  Remote endpoint is a follow-up rather than part of this round.
- `charter_read` `standing` is the complete working set and has no fixed byte cap: a maximum-size charter can
  produce a large tool result. Paging or an explicit response cap is a follow-up, not part of this round.
- Active client drafts are not byte-capped beyond their UI inputs; the idle TTL/LRU bounds released drafts, not
  text held by a currently mounted editor/bootstrap sheet.
- This tree is the `0.1.0-rc.1` pre-release and is published with a non-latest `npm publish --tag next`; a stable
  `latest` release additionally requires a post-restart confirmation of the installed profile. Release-state
  prerequisites (repository metadata, tag ordering, CI gating) are tracked only in `docs/releasing.md`.
- Compaction rematerialization depends on the DSH runtime-context projection contract; the real-model
  end-to-end PASS is recorded in verification §8.4 (2026-10-22).
- Browser interaction was verified on `0.2.0-rc.2`; 0.1.7/0.2.1 were verified by typecheck/build/tests, not by
  repeated interactive flows.
- Default quotas are not calibrated against production samples.
- History extraction is deterministic and heuristic; stale or noisy items can appear in the draft and require
  review.

### Fixed

- Make watch unsubscribe instance-safe: a disposed generation's late unsubscribe can no longer delete the
  Map entry of a same-id replacement watch (the entry is removed only when it still owns the captured Set).
- Fix attach/stream generation races: duplicate attach of the live stream is a true no-op, and `replace`/`update`
  frames from a replaced stream generation are ignored before they can touch state or reset a draft lifecycle.
- Track a pending Remote attach as a cancellable state: a detach that arrives before the previous stream finishes
  disposing cancels the pending generation, so the cancelled attach can never start its stream late; the source
  reports itself detached instead.
- Disable and reject Rebase while an Apply or bootstrap save is in flight, preserving the mutation attempt for an
  unknown-outcome retry; bind bootstrap extraction results to the source instance/connection generation so a
  reconnected Host cannot inject a stale proposal.
- Never silently evict dirty drafts: the idle TTL and LRU capacity target only empty drafts, and capacity eviction
  also clears the draft timestamp; staged ops, editor text, and reviewed history drafts survive tab/Session churn.
- Let the editor submit a stepwise shrink of an already over-budget objective/same-id item, matching Host
  admission, while new or growing content still requires the hard limit.
- Accept the first lifecycle fingerprint on reconnect even at a lower revision, and include `overBudget` plus all
  limits in client frame deduplication so a tightened-config snapshot is delivered.
- Close every open watch subscription when its Session is disposed (listeners receive `null` and the generator
  exits), so a recreated Session is not stuck behind a listener removed from the service map; Host frame dedupe
  and client acceptance now compare the lifecycle, and a new lifecycle whose revision restarts at 0 is accepted.
- Lock mutating draft actions while a request is in flight: Unstage is rejected and disabled during Apply, all
  bootstrap editors/selectors are disabled during a bootstrap save, setters reject edits, retained bootstrap
  requests are only replayed when their ops and base revision still match the reviewed plan, and `dismissBootstrap`
  clears the attempt.
- Preserve a reviewed history draft across Chat/Charter tab switches by treating any non-empty bootstrap draft as
  dirty in the lease-release cleanup.
- Admit stepwise shrinking of an already over-budget objective or item even while it is still above the limit, so
  a tightened budget can converge without rejecting every intermediate edit.
- Gate the Apply button by the Host's exact `overLimitGrowth` rule: an over-budget rendered prompt is blocked
  only when the edit makes it grow, so a shrinking or unchanged over-budget render is accepted.
- Consolidate the two stacked over-budget alerts into one alert with one remedy; show replacement and
  verification-failure reasons as visible item-row text instead of title attributes, and restore keyboard focus
  to the item row after row actions.
- Correct the live-region pattern: `status`/`alert` roles now wrap only the message text, so action buttons are
  never nested inside live regions; the history-draft idle phase shows a dedicated no-draft message instead of
  the extracted-draft copy.
- Use real DSH semantic tokens for the primary-button fill/hover, content font size, and font family, and unify
  Chinese UI terminology (章节 / 待审 / 硬约束 / 会话 / 标记为未验证).
- Keep the `all` tool envelope bounded even when `maxObjectiveBytes` exceeds it: omit the objective with
  `objectiveTruncated: true` instead of returning an oversized response; validate `shadowedTokenCount` as a
  non-negative integer before the Remote codec sees it.
- Normalize a legacy debug-shaped `charter_read` tool result (extra id/review/lifecycle fields from a Host that
  has not been restarted after a package update) to the current compact standing projection before evidence
  comparison, and record the real-model compaction PASS in verification §8.4.
- Make every compaction-checker success criterion participate in the exit code: the checker compares the Host's
  compact standing projection, fails on a dirty system prompt, and now **requires** a matching `charter_read`
  standing result recorded after the latest compaction (a missing or mismatched post-compaction read fails; reads
  before the compaction are ignored by seq); a leaking summary is a recorded warning, and fixture tests cover
  each combination.
- Fence edit and bootstrap Apply results by draft generation, source connection epoch, source instance, lifecycle,
  and request identity, so a late response from a destroyed source or a detach/reattach cycle cannot clear or
  overwrite a newer draft; source invalidation keeps the mutation id for an idempotent retry through the replacement
  source.
- Drop empty drafts immediately on the last lease release, apply an idle TTL, and bound released drafts; a
  runtime-invalid record that is repaired in place is re-parsed on the next access and recovers without a Host
  restart, while a still-invalid document stays isolated and is never overwritten.
- Enforce actor policy at the service and `commitRecord()` boundaries: `host` edits are rejected, `user` may make
  ordinary edits but not `item.purge`, and `owner` may purge; forbidden calls do not change storage, revision, or
  published views.
- Reject purging an active accepted or pending item at the core operation layer; only archived, rejected, or
  superseded chain entries are purgeable.
- Detect self/multi-node `parentSession` cycles and depth overflow instead of leaving initialization promises
  waiting forever.
- Fall back to older compaction summaries when the newest valid summary yields no candidates.
- Add bootstrap retry/stale-request handling and release per-Session client sources on view unmount; guard the
  detach generation race.
- Bound the `charter_read` all view to 64 items / 32 KiB and report the omitted count.
- Isolate the deprecated `snapshotEvents()` read behind one compatibility adapter. This is a known technical
  debt, not a completed migration: DSH 0.2.1-rc.2 exposes no public non-deprecated historical-event reader.
- Mint Host ids for `item.propose` client refs, so a history Apply that contains both active items and
  overflow proposals commits atomically instead of failing with `INVALID_REFERENCE`.
- Replace the per-`sessionId` client source release with an instance-bound lease and ref counting: several
  view bindings share one stream and only the last lease disposes it; a stale lease can no longer dispose a
  newer binding.
- Surface `bootstrap` unavailability reasons (`not-live` / `no-summary` / `unavailable`) with a Retry action,
  allow a later view/lifecycle change to ask again, and silently discard an in-flight draft when the user
  started editing instead of showing a stale error.
- Validate `view.sessionId` on stream snapshots and updates, not only on the immediate edit response.
- Reset every Pane draft field when the view binding switches Sessions, and route Apply through a
  Session-scoped request builder so one Session's staged ops can never be submitted under another Session id;
  async Apply completions are fenced by a Session generation.
- Make the opening runtime snapshot revision-monotonic, so an older stream generation cannot roll the accepted
  view back after an edit response.
- Return the complete standing working set from `charter_read`; only the `all` debugging view is paged.
- Accept `maxPendingItems: 0` in the Remote wire schema, matching the Host configuration that disables proposals.
- Document `item.propose` as a normal client edit operation (never model-facing) instead of a host-internal
  operation.
- Re-validate every stored record against the strict schema on every runtime read and write path
  (`recordFor`, read-only views, parent/fork reads, and the `table.update` transform), not only at startup; a
  record that becomes invalid at runtime disables only its Session and is never overwritten.
- Fail closed when decorating Remote methods: only the documented "unsupported decorator options" rejection may
  select the legacy no-resources path; arbitrary modern-factory errors propagate, so a broken modern runtime can
  no longer be misclassified as legacy and re-open the owner fallback for missing principals.
- Bind client drafts to the Session lifecycle fingerprint and keep the per-Session draft map bounded with an LRU
  of released entries, so a reused Session id cannot inherit staged work and long browsing does not grow memory
  without limit.
- Share the Host's text normalization rules with the client: control characters and unpaired surrogates are
  rejected in the editor and in reviewed history candidates, with localized feedback before Apply.
- Exclude pending proposals from active UI counts and lists while keeping them visible in their own section; add a
  non-blocking reconnecting banner that explains the temporary read-only state.
- Return a complete bounded debug projection from `charter_read all` (origin/order/createdRevision/supersede
  chain/verification provenance) and cap the final tool envelope at 32 KiB; include history/mutation count limits
  in the over-budget state.
- Add a packed-artifact smoke to CI (installable tarball, exports resolve, client bundle loads), remove the
  redundant `@deepseek-ai/schemastery` peer declaration, and make the pre-release/compaction wording explicit.
- Isolate stored-record validation per Session: the domain boundary keeps raw documents and the service parses
  each one, so one corrupt or forward-skewed record marks only that Session unavailable while every other
  Session still reads and edits. The raw document is preserved for diagnosis.
- Separate structural validation from admission policy. Lowering a budget later now renders the charter as
  `overBudget` (not corrupt), stops injecting it, and admits shrinking edits so it can converge; non-viable
  profile values are clamped to documented minimums with a warning. `maxRecordBytes` is exposed in the view.
- Enforce the single-hop replacement model at the operation layer: archiving or replacing a replacement now
  fails with `INVALID_TRANSITION` instead of `CORRUPT_STATE`, and the pane exposes the supported escape hatch
  (purge the superseded predecessor to detach the successor).
- Cache record validation per immutable record object and compare snapshot digests instead of serialising the
  full item set; plan history imports in one pass (with an exact-render verification/fallback) and split
  pathological single-line summaries with a running byte counter.
- Move Pane draft ownership into a per-Session store: staged edits, inline editors, new-item text, feedback and
  the reviewed history draft survive switching to Chat/Trajectory and back. Apply reuses a stable mutation id
  for unknown-outcome retries, offers apply-to-latest after a conflict, and reports connection failures with a
  working Retry path (including an attach watchdog and stream re-attach).
- Render the projected draft view in the Pane: staged rows are visible immediately, counts split active/pending/
  historical, historical rows collapse by default, item actions move into an accessible per-row menu, and the
  sticky footer mirrors history-draft apply/discard.
- Make bootstrap a persisted phase machine (checking / draft / no-summary / not-live / failed / unavailable /
  dismissed) with Overview callouts and a stable Check again action, never stealing the section while the user
  edits.
- Keep feedback and bootstrap errors as locale-independent descriptors, make the redirect reason optional
  instead of persisting UI copy, and localise byte units, counts, verification provenance, and preview labels.
- Harden `npm run verify:compaction`: validate the storage record shape, accept `--store`, compare the full
  `charter_read` standing projection, and check multiple system-prompt leak signals. Document it as a manual
  check (the automated gate never runs a model).
- Register the Charter conversation view exactly once at the stable order 1000 instead of re-registering on every
  slot change: two plugins that both try to stay "last" can no longer reorder each other forever, and the bundle
  neither queries nor subscribes to the slot roster.
- Tighten every DSH peer dependency range to the five versions in the tested compatibility matrix
  (`0.1.7-rc.2 || 0.2.0-rc.1 || 0.2.0-rc.2 || 0.2.1-rc.1 || 0.2.1-rc.2`).
- Replace the quadratic bootstrap-plan measurement with exact O(1) incremental byte accounting (objective token
  plus joined invariant/deliverable tokens); the full renderer stays as verification/fallback, and a
  3,000-candidate all-active plan is covered by tests.
- Use a plain `<details>` disclosure for the item action menu (no `menu`/`menuitem` ARIA contract), autofocus the
  purge confirmation, return focus to the summary on cancel, and keep keyboard focus on the row after actions.
- Detach a successor's `supersedes` link in the draft preview when its purged predecessor is removed, matching
  the Host purge semantics.
- Keep install documentation channel-neutral (the immutable tarball does not claim the registry is unavailable)
  and document the correct release order: repository metadata, CI, verified artifact, tag, then publish.
- Make `package-smoke` wording match what the empty consumer actually checks (packed `core` import plus
  root/remote export/file presence); Host/Remote runtime imports stay covered by the workspace build smokes.
- Authenticate the compaction checker's `charter_read` evidence by resolving the unique tool call (top-level
  `sourceEventSeqs`, legacy callId fallback) and requiring the call to follow the latest compaction **and**
  runtime-context snapshot, with the default/standing view and a non-error, later result; fixture tests cover
  every rejection path.
- Tighten `engines.dsh` to the same five exact verified versions as the peer ranges, and document that future
  `0.2.x` releases are not covered until the compatibility matrix is extended after verification.
- Normalize reviewed draft text with `inspectUserText` before the bootstrap planner's incremental byte accounting
  so CRLF/NFD candidates stay on the O(1) path; add 2,000-4,000 candidate CRLF/NFD coverage.
- Mark a purge-detached successor as a derived staged row (`unstageTarget: null`) so the pane never offers an
  Unstage action that cannot remove any staged operation.
- Keep mutable release-state wording out of the immutable tarball docs; repository/CI/tag prerequisites, the
  no-provisional-tag rule, and the required docs refresh before the final tag live only in `docs/releasing.md`.
- Separate connection readiness from business-data dedupe: a retry/reattach that delivers the identical revision
  now recovers `ready` and clears the first-frame watchdog, while an identical revision on an already-ready pane
  stays deduped; a snapshot stream that ends or fails is terminal, so Retry recreates the Remote watch instead of
  restarting an aborted lifetime (before or after the first snapshot).
- Freeze the editor's revision baseline at open time so an unrelated remote commit cannot silently retarget an
  objective/item edit; only an explicit rebase advances the baseline, and later staging never advances a frozen
  batch baseline.
- Compute byte budgets, unchanged checks, reasons, candidate limits, and generated op text from
  `inspectUserText(...).value`, so CRLF/NFD input cannot bypass or waste the limit; normalization-only edits count
  as unchanged.
- Allocate the next staged order from the committed max plus the max effective order among current staged
  add/propose/supersede/order-edit ops, so add/unstage/add never reuses an order, and derive `Unstage` from the
  real op-target rules so a purge-detached successor keeps its own removable operations.
- Keep the quadratic bootstrap-planner fallback only for an actual estimator/render mismatch: an already
  over-budget base prompt returns the all-pending plan without per-candidate re-rendering, and `usedExactFallback`
  / `exactRenders` expose the diagnostic.
- Make the compaction checker a pure event-array evaluator that only accepts a complete start+summary+no-error-end
  lifecycle, requires the charter commit before the compaction start, associates the checkpoint by `compactionId`
  for leak warnings, treats post-compaction execution without a runtime snapshot as FAIL, and pairs legacy
  duplicate call ids by turn/step plus event order.
- Narrow the stored-record preservation guarantee honestly: it covers an inner schema/consistency-invalid record;
  an unreadable outer JSON document is treated as absent by the JSON storage backend and remains a documented
  residual risk (no plugin-side read-error API, no path-specific workaround). The user guide, design acceptance
  clause, verification record, and release checklist now split the two cases and give the outer-unreadable
  recovery (stop the Host, restore the file from a backup).
- Advance the connection epoch on a terminal snapshot-stream failure before publishing the error, so in-flight
  draft requests are invalidated while staged ops and the mutation id survive; a late Apply success can no longer
  be accepted and Retry reuses the mutation id.
- Refuse Rebase while an editor or a reviewed history draft owns another baseline: the Pane hides its Rebase
  action through the same `rebaseAvailable` predicate and the store refuses the call, so an explicit conflict
  entry cannot silently retarget the reviewed revision.
- Capture `bootstrapBaseRevision` when a history draft is accepted; Apply sends that revision and admission
  requires the live view to still match it with an empty charter, otherwise the draft becomes stale and must be
  re-extracted rather than silently applied to a newer revision.
- Preflight every staged edit batch through one shared `draftAdmission` (maxOps, projected maxItems, projected
  maxPendingItems with the Host stepwise rule, and prompt-budget growth/shrink): the Pane Apply button and
  `applyDraft` agree, and an inadmissible batch never reaches the Remote.
- Render the single sorted projected list for working rows instead of active-then-pending groups, so a pending
  order-1 row stays above an active order-2 row and accepting it does not reorder the list.
- Treat the first lifecycle fingerprint reported after an older Host as a lifecycle transition only for an empty
  draft; dirty work is reset (section preserved) instead of being claimed into the new lifecycle.
- Tighten the compaction checker: strict seq-ordered start→summary→end attempt state machine (no out-of-order or
  duplicate-id PASS), modern `charter_read` producing-call authentication (source seqs must identify exactly one
  earlier charter_read call matching toolCallId/turn/step), strict argument parsing (only missing/plain
  object/`standing`), WAIT exit 3 when no post-compaction activity exists (FAIL only for execution without a
  runtime snapshot), checkpoint association only by compactionId with an id-less-only fallback, and a transcript
  parser that rejects middle corruption with its line number instead of skipping lines.
- Replay a retryable unknown-outcome edit request verbatim (same mutationId/baseRevision/ops) before any current
  admission or limit check, so a committed-but-lost batch is never dropped or duplicated; Rebase is blocked while
  an attempt is unresolved and becomes available again after a deterministic replay conflict clears it.
- Make bootstrap lifecycle handling atomic: the Pane binds the lifecycle before starting extraction, a first real
  lifecycle fingerprint invalidates an extraction started under the unknown lifecycle and re-extracts, switching
  lifecycles discards the previous result and accepts only the new one, and a reviewed draft that becomes stale is
  cleaned up through one path (objective/items/base/attempt/generation cleared, `isEmpty` true).
- Preflight bootstrap drafts in the store before any Remote call (shared admission + draft text validation), and
  extend admission with the Host's objective/item field budgets (unchanged or strict shrink admitted while over
  limit; new, grown, or equal-byte-different values rejected).
- Checker follow-ups: distinguish an absent `sourceEventSeqs` from a present-but-malformed one (no legacy
  fallback), account for later landed failed/open compaction attempts (FAIL when a failed attempt landed a
  checkpoint, WAIT while an attempt is still open), keep no-activity WAIT free of false evidence failures, and
  render OPEN compaction attempts in the CLI instead of formatting a missing end time.
- Add an exact-artifact `smoke:package` mode (`--artifact <tgz> --sha256 <sums>`) that validates the supplied
  archive's SHA-256 and runs the full consumer checks on those exact bytes without building or packing, and parse
  the full `npm pack --json` output (object, keyed object, or one-element array) instead of slicing from the first
  brace.
- Lock all draft edits while an unknown-outcome Apply is unresolved through one shared `editReplayPending`
  predicate: the Pane shows an enabled **Retry last Apply** that ignores revision conflict/fresh admission and
  replays the exact stored request (same mutationId/baseRevision/ops), while stage/unstage/add/editor/discard are
  no-ops and Rebase stays blocked until a deterministic reply clears the attempt.
- Give bootstrap Apply the analogous unknown-outcome handling: replay the retained request before stale/text/plan/
  limit checks, lock candidate/objective/selection edits, derive success feedback counts from the retained request,
  keep the reviewed payload visible while a stream change arrives during an in-flight RPC (needs-stale marker
  instead of a half-dismiss), and make explicit Dismiss the single full cleanup.
- Harden the exact-artifact smoke against malicious/inconsistent tarballs: reject absolute/traversal paths,
  links/special members, duplicate members and anything outside `package/`, read the packed `package.json` from the
  archive and validate its identity/files/exports/dependencies/peers/engines against the working tree, then install
  only that verified tree.
- Tighten the compaction checker's release-blocking edges: inspect ALL attempts after the successful evidence (a
  landed-failed attempt behind a newer unlanded one still FAILs; same-id retry checkpoints associate by attempt seq
  interval), require the modern `charter_read` call's toolCallId/turn/step to be present and exactly equal, validate
  transcript event envelopes (shape/type/seq/time/data/strict ordering) with line-numbered corruption, and make
  WAIT states internally consistent (`verification.evaluated=false`, empty failures, no FAIL verdict lines; only
  evaluated active evidence can FAIL).
- Correct the release documentation: CI runs `npm run check` plus the normal `npm run smoke:package`, while the
  exact-artifact check is the local release gate after building the final tarball and before tag/push/publish; a
  separate release workflow would be needed to run it in CI.
- Unify the unknown-outcome attempt lifecycle for edit and bootstrap with one persisted
  `{request, sourceGeneration, status: in-flight|unknown}` state: transport failures and every UNAVAILABLE
  (including source-not-attached/remote unavailable) become unknown without clearing mutationId/baseRevision/ops,
  all request-changing actions and ordinary discard/dismiss are locked, Retry always resends the exact retained
  request before conflict/admission checks, and a separate confirmed **Abandon unknown request** action is the only
  way to clear the attempt; stream frames during an in-flight/unknown bootstrap Apply only mark needs-stale and keep
  the replayable payload visible. Tests drive the real controller/store paths (lost M1 + detached source +
  UNAVAILABLE → exact replay applies once; bootstrap stream-first + transport error → visible replayable draft).
- Replace the package-smoke `tar -v` text parsing with a structured Node ustar/PAX reader (node:zlib + 512-byte
  header parsing, checksum verification, GNU longname/longlink and PAX paths; regular files/directories only;
  rejects links/special/absolute/traversal/backslash/outside-package/duplicate/truncated/bad-checksum members), read
  `package/package.json` from the parsed archive before installing, and cover it with JS-built GNU/BSD/PAX fixture
  archives — Ubuntu GNU tar/`LC_ALL` differences no longer affect parsing, and both normal and exact-artifact smoke
  pass on the real final tarball.
- Centralize unknown-outcome classification for edit and bootstrap replay: every UNAVAILABLE result (including a
  detached source or an `ok:false` UNAVAILABLE reply) and every transport throw become `unknown`; the
  attempt-clearing audit guarantees generation/lifecycle/source changes preserve the exact mutationId/base/ops and
  that views can no longer drop a replayable attempt. The Pane now has one `syncView` effect backed by one store
  method (bind lifecycle → ensure bootstrap → reconcile reviewed draft atomically), so a bootstrap Apply in flight
  or replay-pending can never end invisible; `ensureBootstrap` only starts extraction and all dismissal/cleanup is
  owned by the atomic reconcile path (Retry/Abandon stay visible; ordinary dismiss stays locked while unknown).
- Release prerequisites/known limitations documented accurately: public repo + remote, restored metadata, verified
  private security reporting, public Node 22.19/24 CI (check + normal smoke only), one final tarball build,
  exact-artifact smoke + SHA + fresh-profile UI check on that same file, final annotated tag, then GitHub Release
  and `npm publish --tag next` reusing that tarball; accepted non-blocking limitations are disclosed in
  verification §9.
