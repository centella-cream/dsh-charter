# `dsh-charter` User and Operations Guide

English | [中文](user-guide.zh.md)

> **Status:** Active — current operating record.
> **Version scope:** current release candidate `0.5.1` (2026-12-22); latest published `0.5.0` (2026-12-22); previous published `0.4.3` (2026-12-20).
> **Baseline:** 2026-12-22

This guide is for installing and using the plugin. For design constraints see the
[design specification](design/charter-design-v1.md); for version differences see the
[compatibility matrix](design/compatibility.md).

## 1. Before installing

```bash
dsh --version                  # a compatibility-matrix version; 0.3.0-rc.4 recommended
node --version                 # ^22.19.0 || ^24.22.3 || >=26.13.1
dsh --profile web --dump-config | grep -n "charter" || true
```

For a Web or Desktop profile the plugin registers:

- Host service `charter`;
- Remote service `charterRemote` (namespace `charter`);
- read-only tool `charter_read`;
- browser entry `dsh-charter/client.js` and the **Charter / 会话契约** tab in the conversation header.

## 2. Install

> **Install channels.** The current release candidate is `0.5.1`; the latest published release is `0.5.0`
> (npm `latest`/`next`), with GitHub Release `v0.5.0`.

### 2.1 Requirements

- DSH: only the versions listed in the [compatibility matrix](design/compatibility.md) are supported — 17 verified versions from `0.1.7-rc.2` through `0.3.0-rc.4` (primary baseline `0.3.0-rc.4`). `engines.dsh` admits future `0.3.x` without a plugin rebuild while peer ranges stay exact for npm prerelease resolution. `0.2.1+` is required for per-Peer Remote resource authorization.

- Node.js **`^22.19.0 || ^24.22.3 || >=26.13.1`**.
- A Web or Desktop profile.

### 2.2 Offline / local tarball fallback

```bash
# offline / exact artifact
npm pack dsh-charter@0.5.1
dsh plugin --profile web add ./dsh-charter-0.5.1.tgz
```

For Desktop, use the Plugins page if local import is available; otherwise install the tarball through the Desktop
profile's own package manager (`dsh plugin --profile desktop` is refused by the Electron app). The profile
dependency is a local `file:` path. Prefer npm install in §2.3 when the registry is reachable.

### 2.3 npm / Registry install (recommended) — Web profile by version or tag

```bash
dsh plugin --profile web add dsh-charter@0.5.0   # latest published exact version
dsh plugin --profile web add ./dsh-charter-0.5.0.tgz # exact tarball fallback
```

The latest published release is `0.5.0`; use the exact `0.5.0` target. npm `next`/`latest` move
together on a stable promotion (npm keeps a `latest` tag and the project chooses where it points; this is our policy,
not an npm requirement). Use the offline tarball fallback only when the registry is unreachable or for
candidate verification. Pin an explicit version for reproducible profiles.

Restart `dsh web`, or let profile HMR recompose, then refresh the page. The profile's `package.json` gains the
dependency and bundle selection:

```json
{
  "dependencies": { "dsh-charter": "0.5.1" },
  "dsh": { "profile": { "bundles": ["...", "dsh-charter"] } }
}
```

pnpm may warn about missing `@deepseek-ai/dsh-*` peers. The DSH runtime supplies those packages; do not install
them into the profile. Trust DSH's peer compatibility check.

### 2.4 Registry channel — Desktop Plugins

If your Desktop build exposes the public catalog and the package is published there, open **Desktop → Plugins**,
search for **`dsh-charter`**, and click **Install**. When already installed, click **Update**; Desktop owns the
plugin lifecycle and hot-applies the new bundle. Otherwise use the tarball path.

### 2.5 Storage & recovery

Open the **Storage & recovery** tab (after **Context**). It shows the structured record state, revision, lifecycle,
short record digest, and over-budget flag.

- **Export** downloads the complete record archive (identity, current snapshot, bounded history, mutation and
  maintenance receipts). The archive contains your charter text and is sensitive.
- **Recovery** lists the latest five archives cached by the Host; the Pane previews health/revision/lifecycle/digest
  and requires a second confirmation before the Host revalidates and writes anything. No download is needed.
  Restore is offered only for an `absent-unconfirmed` or `invalid` target; a healthy record cannot be overwritten.
- **Advanced import** accepts a local JSON archive only (never a URL or Host path), for archives exported from
  another machine or kept before the cache existed. The same validation and confirmation gates apply.
- The download is for external analysis, auditing, or backup; it is independent from restore. A downloaded
  archive is not required to recover.
- **Explicit empty initialization** is available for `absent-unconfirmed` and requires a destructive second
  confirmation, because an unreadable outer document also appears absent.
- `write-uncertain` means a storage write may or may not have landed. Restart the Host so it reloads the medium; the
  Session stays read-only until then.
- Maintenance is owner-only on DSH `0.2.1+`; older DSH shows the capability as unavailable. Cross-Session or
  cross-lifecycle restore, force import, and healthy-record overwrite are unsupported. Records with a maintenance
  receipt are isolated by rc.2 (preserved, not injected/edited) and readable again after upgrading to rc.3.

### 2.6 Source development

For source changes, link the checkout and rebuild:

```bash
dsh plugin --profile web add "$(pwd)"
npm run build
```

The browser entry is a build artifact; it cannot run TypeScript source directly. See
[CONTRIBUTING.md](../CONTRIBUTING.md) for the development workflow. Do not use source linking as the normal
installation path for users.

## 3. First use

A new Session starts with an **empty** charter. The plugin never writes goals or constraints into the effective
record automatically; until you set an objective or add an item, the model sees no charter context. This is
intentional: only user-confirmed content becomes effective.

If an existing Session has a compaction summary and its charter is empty, the Charter tab automatically shows a
**history draft** extracted from the latest summary. Review/edit the draft and click **Apply draft** to make it
effective. The draft itself never enters the prompt. Extraction is deterministic and local; when language
following is enabled (the default) and the draft's language differs from the active UI language, the host
performs a bounded background translation through your configured model — set `languageFollow: false` to
disable that call. Sessions without a compaction summary keep the normal empty state.

**After the charter is no longer empty (0.4.0):** every new compaction summary is collected automatically as
pending draft candidates in the Review Center (tagged with their compaction-summary provenance in the
proposal list and batches section), never selected by default and never self-applying. A notice offers
"Collect now" when collection is paused, behind, or degraded — retrying after a degradation temporarily
clears the backoff and the failure cap. Applying reviewed history-scan candidates marks the summaries already
covered by that manual scan, so the automatic collector does not immediately add a second compaction batch for the
same history. Set `deltaCollection.enabled: false` to turn collection
off; the same `languageFollow` switch governs cross-language background translation of those drafts.

The **History completion scan** section offers a bounded deep scan of this session's messages and summaries
(`historyScan.enabled`, on by default; each scan is a manual action and sends the bounded excerpts to your
configured model). The scan section states this disclosure and only runs when you explicitly press the scan
button; it does not run in the background. Set `historyScan.enabled: false` to hide the action.

**Execution facts (0.4.0):** the Workspace "Execution facts" card creates decision/environment items —
facts already settled or worth keeping beside the charter (e.g. "We chose PostgreSQL", "Node 22 is the
runtime"). They never join the dependency graph and can be edited inline or archived from the same card.
In 0.4.0 facts are written from your own knowledge and carry no source attachments; binding evidence spans
to facts is planned for 0.4.x (the schema and storage contract already support it).

**Progress and dependency proposals (0.4.0):** the agent can propose progress values for existing
deliverables and prerequisite changes on them; both appear in the Review Center as pending entries that you
accept or discard. Accepting a progress proposal updates the deliverable's progress; accepting a dependency
proposal atomically revalidates the whole graph.

**Execution diagnostics (0.4.0):** the Diagnostics tab shows the ready queue (also the completion checklist
behind a written completion standard), stall signals, the pending-review backlog with an overdue flag, and
the count of decisions beyond the 16-item prompt cap. `readiness.enabled` additionally projects the ready
queue into the model-visible prompt (off by default; keep it off until the pre-registered A/B passes).

**Visual polish (0.4.3):** the Pane keeps the gui-v1 document-feel layout and keyboard/a11y contracts while
stepping up section headings (16px), active area tabs (14px / bold), 12px metadata floor, softer utility
panels and inline editors, flat hairline Review/Diagnostics rows, monospace identifiers (`D<n>`, `#seq`,
revisions, scan citations), and unified warning/status lines.

**Fact proposals from the agent (0.4.3):** the agent can propose decision/environment facts (via
`charter_propose`), which land in the Review Center pending list (and tab badge count) labeled Decision /
Environment fact. Accepting a fact adds it to the execution-memory list; facts never join the dependency
graph (attaching `requires` to a fact is rejected) and never enter the prompt until accepted. In 0.4.3
agent facts carry agent-tool provenance (no message spans yet — span-bound fact candidates are planned for
0.5.0).

**Dependency diagnostics (0.4.3):** staging a supersede/archive/reject/purge now lists the relations
referencing the removed item using display keys (`D<n>`) and summaries (accepted edges must be cleared or
retargeted in the same Change Set and clear from the warning once fixed; pending proposals are stripped
automatically at apply). The Diagnostics tab also reports dependency coverage whenever deliverables exist.

1. Open a started Session. The header shows Chat, Trajectory, then Charter. If Charter is missing, confirm the
   profile boot graph contains `dsh-charter/client.js` and that the Session is not blank (a blank Session hides
   the View tab bar). The Charter tab is registered once at a stable high order, so it follows Chat, Trajectory, and
   common plugin tabs without re-registering itself.
2. Use the left section navigation: **Overview / Objective / Invariants / Deliverables / History draft /
   Context / Storage & recovery**. Every section has a `?` help badge; hover or focus it for a one-sentence
   description. History is always available: it shows the current bootstrap phase and offers **Check again**.
   Narrow windows turn this navigation into a horizontal tab strip.
3. In **Objective**, set the objective. The original objective is written once and is immutable.
4. In **Invariants**, add constraints that must remain visible, for example:
   - `Do not modify migrations/`
   - `Run pnpm test before delivery`
   - `Keep the public API backward compatible`
5. In **Deliverables**, add outcomes with `not-started` / `in-progress` / `blocked` / `done` / `cancelled`.
   The tab label and every pane string follow the active DSH language: **Charter** in English, **会话契约** in Chinese.
6. Every change first enters a draft, and the list itself renders the projected result immediately. **Preview
   context** shows the model-visible context in **Formatted JSON** (pretty-printed for reading) or **Exact text**
   (raw bytes); the byte counter always reflects the exact text.
7. **Apply** commits atomically. On success the revision increases and the next request sees it. A network
   failure keeps the same mutation id so Retry can safely replay an unknown-outcome write.
8. If another tab or process commits first, the pane keeps the draft and offers **Apply draft to revision N**;
   choose it to re-target the same changes, or discard the draft to start over.
9. Staged edits, an open inline editor, and a reviewed history draft belong to the Session, not to the mounted
   tab: switching to Chat and back restores them. Only Apply, explicit Discard, or a Session change clears them.

### 3.1 Item actions and replacement chains

Item actions live in an **Actions** menu on each row (only while the row is editable), so a long charter does
not create thousands of tab stops. A replacement successor cannot be archived or replaced again: purge its
superseded predecessor first, which detaches the successor and makes it an ordinary item again. Historical rows
are collapsed by default; use **Show N historical items** to inspect and restore/purge them.

Verification is a human mark: **Mark verified** records `verified (marked)`. A validator-produced
`failed`/`unavailable` state is read-only and its reason is shown; the UI cannot create those states.

### 3.2 State dimensions

| Dimension | Values | Notes |
| --- | --- | --- |
| `review` | `pending` / `accepted` / `rejected` | user-created items are accepted; history-overflow imports and explicit client `item.propose` operations are pending; the model has no write tool |
| `lifecycle` | `current` / `superseded` / `archived` | archived can be restored; superseded is not revived |
| `verification` | `unchecked` / `verified` / `failed` / `unavailable` | independent of lifecycle |
| `progress` | deliverable only | independent of verification |

Only `accepted + current` enters the standing working set and model-visible context. `done` does not imply
verified, and `verification.failed` does not archive automatically. The MVP UI only toggles
`unchecked`/`verified`; `failed`/`unavailable` are accepted read-only record states reserved for a future
validator integration, not states you can create from this UI.

### 3.3 Permanent purge

Archived, rejected, and superseded items still count toward the all-items quota. **Purge** is owner-only, asks
for confirmation, and in one atomic record update:

- removes the item;
- clears replacement links that can be safely cleared;
- scrubs body text from recent history and mutation receipts.

Active accepted/pending items are rejected by the core; only archived, rejected, or superseded chain entries
can be purged. If a later item still references it, Purge is rejected; handle the referrer first.

### 3.4 Read-only tool views

`charter_read` defaults to `standing`, which returns the complete current working set (the objective plus every
accepted/current item, bounded by the record quotas). The `all` view is a **bounded debugging view**, not the
current working set: it includes rejected, archived, and superseded items, returns at most 64 items / 32 KiB, and reports the
omitted count as `truncated`. It is not a substitute for the standing charter and should not be used
routinely.

### 3.5 Actor policy

- `owner`: all charter edits, including irreversible purge.
- `user`: ordinary objective/item/progress/verification edits, but **not** `item.purge`.
- `host`: never accepted through the Remote edit path; internal initialization/fork uses dedicated code.
- agent/model: no write tool or edit API is exposed.

### 3.6 Non-live Sessions

A Web process can show the stored charter of a Session that is live in another process as a read-only view.
Editing and history-draft extraction require the Session to be live in the current process; reconnecting the
Session upgrades the tab to editable. `charter.bootstrap` therefore returns `not-live` rather than reading
another process's event log.

### 3.7 Dependency graph

The Workspace dependency card has two synchronized parts:

- a graph area showing execution, candidate, and replacement-history lanes;
- a compact semantic list that remains the authoritative editing surface.

The graph is a lens, not a second store. Adding or removing a prerequisite in the graph stages the same
`deliverable.requires` Change Set operation as the list; **Apply** remains the only commit point.

Keyboard and fallback behavior:

- `Tab` enters the graph once; `↑/↓/←/→` move through dependency relations and `[`/`]` walk every visible node
  and edge; `Enter` opens details and `Esc` closes details or returns toward the list.
- The skip link moves focus directly to the semantic list.
- With no dependency edges, a bounded grid of isolated nodes is shown with an “add a prerequisite” hint.
- If there are too many isolated nodes or navigable graph elements, the graph is hidden and the list remains.

When a Change Set introduces or worsens a dependency conflict, Review/Apply lists the affected deliverables and
requires a second confirmation before Apply. The graph displays the same conflict state; it does not auto-change
progress or lifecycle.

### 3.8 0.5.0 dual-layer memory, pins, probes, and redesigned Pane

- **Project memory.** Accepted invariants, decisions, and environment facts can be promoted to the project-level
  `dsh_charter_projects_v1` store (owner-only) and imported into another Session in the same repository through
  the Review Center Change Set. The Host derives the project key from the workspace / git root; a model can never
  write project memory. Imported entries keep their source evidence; probes must be rebound in the target
  workspace.
- **Schema v4.** Existing v1–v3 records are read through a zero-write projection and become v4 on the first 0.5.0
  edit. v4 adds pinned facts, read-only probes, chain supersede, and `agentRole` attribution. A 0.4.x Host opens a
  v4 record read-only under its future-schema fence; export before rolling back if you need to edit it.
- **Pinned guidance.** Pin decisions to prioritize them (`pinned > order`); at most six user-pinned environment
  facts enter the standing prompt. Non-pinned environment facts stay recorded but outside the prompt.
- **Chatter filter and message proposals.** Chinese/English greetings, acknowledgements, and progress questions are
  flagged as low-signal and excluded from fact candidates. Message proposals never auto-prefill; select a source
  message explicitly. Review Center discloses scan coverage and degradation.
- **Probes.** Bind a read-only check to an accepted environment fact (workspace-relative path + `sha256:` digest or
  literal text). Run probes manually; there is no shell/subprocess probe and no background polling.
- **Redesigned Pane and graph.** Workspace, Review Center, and Diagnostics use plain-language copy and a from-scratch
  visual system; the modern Bézier dependency map is an enhancement while the semantic list remains authoritative.
- **Project memory import vs. session copy.** Importing a project entry creates an ordinary Change Set `item.add`; it
  is a snapshot in the Session, not a live link. Later project changes do not mutate existing Sessions.

### 3.9 0.5.1 two-tab Pane and opt-in goal guidance

- **Two primary tabs.** **Contract** shows the pending-proposal inbox (hidden at zero), objective, deliverables,
  invariants, the folded execution path, execution facts, and a folded model-context preview. **Memory & Extract**
  holds project memory import, message proposals, the history scan, and the folded archive timeline. Storage,
  recovery, validators, and low-level state live in the **Maintenance** utility view (header button; use *Back to
  Contract* to return).
- **Goal guidance is off by default.** The pre-registered execution A/B has not been run, so enable these keys only
  to evaluate them (see §4): `guidance.protocolEnabled` (static execution protocol, no user bytes),
  `guidance.reanchor.enabled` (re-states objective and ready deliverables after `minSteps` steps or `minTokens`
  estimated tokens — UTF-8 payload bytes ÷ 4 — since the last charter snapshot), and `completionGuard.enabled`
  (one bounded steer when the model stops while ready deliverables remain; capped per turn and halted after a
  no-progress reply).
- **Escape hatches.** The guard yields to cancellation, other pending steering, pending done/blocked/cancelled
  progress proposals, and unhealthy records. Use **Pause** on the Contract-tab guidance strip to stop the guard for
  the current Session; the pause is memory-only and resets when the Host restarts.
- **Self-exclusion.** Guidance messages use `source.kind = 'charter'` and are never offered as message proposals,
  scanned as history, or matched as source evidence.

## 4. Configuration

Defaults live in `cordis.patch.yml`. Override the same keys in the profile's `cordis.patch.yml`:

```yaml
- id: charter
  config:
    maxPromptBytes: 8192
    maxObjectiveBytes: 4096
    maxItemBytes: 1024
    contextOrder: 130
    languageFollow: true
    languageFollowTimeoutMs: 60000
    # Optional dedicated translation route; omit to use the session model.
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
    guidance:                   # 0.5.1, opt-in (A/B not yet run)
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
      consentVersion: 2          # set to 2 after reading the v2 disclosure
      maxCandidates: 32
      batchCandidates: 8
      maxOutputTokens: 4096      # per batch
      maxTotalOutputTokens: 16384
      maxConcurrency: 3
      timeoutMs: 45000           # per batch
      runTimeoutMs: 120000
```

| Field | Default | Meaning |
| --- | ---: | --- |
| `maxPromptBytes` | 8192 | UTF-8 budget for the charter contribution only (excludes history, system, tools, and other contexts) |
| `maxObjectiveBytes` | 4096 | UTF-8 budget for the objective |
| `maxItemBytes` | 1024 | per-item text budget |
| `maxItems` | 512 | all-items storage limit |
| `maxPendingItems` | 512 | pending-items limit; `0` disables new proposals |
| `maxRecordBytes` | 1048576 | one Session record including bounded history/receipts; shown in the pane |
| `maxOps` | 1024 | operations per Apply |
| `historyLimit` | 64 | recent history receipts |
| `maxHistoryBytes` | 131072 | recent history bytes |
| `mutationLimit` | 128 | recent mutation receipts |
| `contextOrder` | 130 | runtime-context order; after sandbox/approval/subagent by default |
| `languageFollow` | true | normalize a review draft to the active `zh`/`en` DSH language through the session model; set `false` to disable the automatic model call |
| `languageFollowTimeoutMs` | 60000 | upper bound for one background translation call; failed batches split and keep source text |
| `languageFollowProvider` | unset | optional dedicated translation provider; requires `languageFollowModel` |
| `languageFollowModel` | unset | optional dedicated translation model; omit both to use the current session model |
| `calibration.enabled` | false | opt-in draft calibration; no calibration model call occurs unless enabled |
| `deltaCollection.enabled` | true | automatic collection of compaction-delta drafts (never self-applying) |
| `deltaCollection.maxCandidates` | 24 | candidate cap per delta deposit |
| `deltaCollection.maxSummaryBytes` | 65536 | per-summary extraction input cap |
| `deltaCollection.backoffMs` | 60000 | backoff base after a failed deposit |
| `deltaCollection.maxAttempts` | 3 | consecutive failures before delta collection degrades |
| `deltaCollection.extractFacts` | true | extract pending decision/environment fact candidates alongside draft deltas (0.5.0; pending-only) |
| `deltaCollection.maxFactCandidates` | 6 | separate per-summary fact-candidate cap |
| `historyScan.includeAssistantText` | true | include bounded assistant text blocks (≤ 4 KiB each) in scans/sourceQuote lookup; degrades to user+summary |
| `factConsolidation.contradictionScanEnabled` | false | opt-in contradiction scan proposing supersede targets; keep off until its precision gate passes |
| `guidance.protocolEnabled` | false | 0.5.1 static execution-protocol system-prompt section (zero user bytes); opt-in until the A/B runs |
| `guidance.reanchor.enabled` | false | 0.5.1 tail re-anchor notice at `agent/pre-step` |
| `guidance.reanchor.minSteps` / `.minTokens` | 8 / 16000 | re-anchor thresholds (floors 3 / 4000; tokens ≈ UTF-8 payload bytes ÷ 4) |
| `completionGuard.enabled` | false | 0.5.1 bounded completion guard at `agent/turn-stopping`; pausable per Session |
| `completionGuard.maxNudgesPerTurn` / `.maxNoProgressNudges` | 2 / 1 | per-turn steer cap (1..5) / no-progress breaker (1..2) |
| `readiness.enabled` | false | project the ready queue into the model-visible prompt (keep off until the A/B passes) |
| `stall.revisionThreshold` | 8 | revisions without execution progress before the stall signal fires |
| `historyScan.enabled` | true | manual history-completion scan (model call per scan) |
| `historyScan.maxMessages` | 200 | scanned history entries per scan |
| `historyScan.maxTotalBytes` | 262144 | scanned source bytes per scan |
| `calibration.consentVersion` | 0 | accepted disclosure version; set to `2` after reading the v2 calibration disclosure |
| `calibration.provider` / `.model` | unset | optional dedicated calibration route; omit both to use the session model |
| `calibration.reasoningEffort` | unset | optional reasoning effort for the calibration route |
| `calibration.targetLanguage` | auto | output language: `auto`, `zh`, or `en` |
| `calibration.maxInputBytes` | 24576 | maximum calibration input bytes |
| `calibration.maxCandidates` | 32 | global calibrated-candidate cap |
| `calibration.batchCandidates` | 8 | maximum candidates per batch |
| `calibration.maxBatchInputBytes` | 8192 | per-batch input byte cap |
| `calibration.maxOutputTokens` | 4096 | per-batch output-token cap |
| `calibration.maxTotalOutputTokens` | 16384 | total output-token cap for one calibration run |
| `calibration.maxConcurrency` | 3 | maximum concurrently running batches |
| `calibration.retrySplitDepth` | 2 | maximum split-retry depth for a failed batch |
| `calibration.timeoutMs` | 45000 | per-batch timeout |
| `calibration.runTimeoutMs` | 120000 | overall calibration run timeout |

The only model-visible capacity is `maxPromptBytes`; active item counts are not capped separately. Storage is
bounded by `maxItems`, `maxPendingItems`, and `maxRecordBytes`. Values that would make a Session ready but
permanently uneditable are raised to documented minimums with a Host warning.

### 4.1 Budgets and overflow

While the Charter tab is active it owns the reading surface: the chat composer is hidden and its unsent draft is
preserved; switching back to **Chat** restores the composer and the draft. Approval, question, and plan-review
seats remain visible.

The tab shows a live context meter and per-field byte counters. Nothing is silently truncated:

- Long history-draft items are split only at sentence boundaries; an over-limit sentence is kept whole and
  marked. An oversized/truncated candidate is highlighted and Apply stays disabled until you edit or split it.
- The objective is kept whole. If it exceeds `maxObjectiveBytes`, the draft shows the full text and an over-limit
  message; shorten it before applying.
- If candidates do not fit the context budget, the candidates that fit become active and the rest are saved as
  **pending proposals**. Apply remains available; nothing is rejected, truncated, dropped, or re-summarized.
  Review and accept the proposals when you have context room.
- The objective, per-item byte limits, and storage/atomic limits remain hard gates; the UI shows the exact
  problem and Apply stays disabled only for those real limits.

When `languageFollow` is enabled and the draft language differs from the DSH UI language, the source draft renders
first; the Host then sends active candidates to the session model in bounded background calls and replaces the
draft if it is still untouched. Set `languageFollow: false` in the profile to keep the source language and avoid
that automatic call; the deterministic extraction still runs. For custom APIs with very different latency, set the optional `languageFollowProvider`/`languageFollowModel` pair so translation uses a known fast model instead of the session default.

Raise the budgets in the profile when your charter needs more room.

### 4.2 Over-budget records

Budgets are admission policy, not record validity. If a profile lowers a limit after records exist, the
affected Session shows an **over-budget** state: its view remains readable, the Host does not inject the
charter into the prompt, and the Pane explains the state. Adding content is rejected, while archive, purge, and
shorten operations are admitted until the record fits again. The editor compares against the previous value, so
an objective or same-id item may be submitted while still above the limit as long as it strictly shrinks. The
record ceiling is shown in **Context**.

## 5. Data and privacy

- Authority: the `sessions` table in the `dsh_charter_v1` domain, one record per Session. Recovery snapshots live
  in the bounded owner-only `archives` table of the `dsh_charter_archives_v1` domain (at most five per Session,
  oldest-first eviction, and at most 25 across the profile).
- The record contains the objective, items (including optional pinned facts, probes, `proposedSupersedes`, and `agentRole`), derived `promptText`/digest, recent history, and mutation receipts.
- Project memory lives in the separate `dsh_charter_projects_v1` domain, keyed server-side by repository/workspace root and capped per project; only the owner can promote or remove entries. It is never injected into the prompt automatically; imports create an ordinary Change Set.
- Read-only probes compare workspace-relative files against a digest or literal text; no shell/subprocess execution and no background polling.
- 0.5.0 records are schema v4. 0.4.x opens v4 records read-only under its future-schema fence; export before a downgrade that must edit them.
- The record is bound to `createdAt`, `cwd`, and `parentSession`; reusing a Session id with a different
  lifecycle rejects reads and overwrites.
- Ordinary logs contain stable ids, kinds, revisions, and error codes only; never user body text.
- Model-visible context excludes revision, time, verification, origin, evidence, and counts.

## 6. Degradation and troubleshooting

| Symptom | Cause | Action |
| --- | --- | --- |
| Pane stays at `Loading charter...` | Session not initialized or initialization blocked | Check `charter:` lines in Host logs; confirm the Session is alive |
| Charter pane is blank after a plugin update | Browser bundle and Host bundle are from different revisions (especially after a manual profile install) | Fully restart `dsh web` / DeepSeek Harness so the new Host loads; refreshing only the browser may not restart it |
| `unavailable` + lifecycle mismatch | Same id, different Session lifecycle | Old record is not read; the new Session uses a new record |
| Pane says the Session is not live / read-only | The Session belongs to another DSH process (for example Desktop) and is not loaded in this Web process | Create or start a Session in Web; the tab upgrades to editable automatically |
| `unavailable` + inner schema/consistency-invalid record | The stored wrapper is readable, but its inner record has unknown fields, a wrong shape, or derived digest/history/state inconsistency | No injection. While the inner record stays invalid it is isolated and its raw bytes are preserved (never overwritten by this plugin). After repairing it, the next view/initialize re-parses it and the Session recovers without a Host restart |
| `unavailable` or silently empty after an outer record error | The storage file itself is malformed/truncated or its outer version stamp is rejected (the JSON backend cannot read the wrapper at all) | **Known overwrite risk, not repaired by this plugin**: the backend reads the file as absent and a later initialization can write a fresh record over it. Stop the Host immediately, back up `storages/dsh_charter_v1/sessions/<id>.json`, repair it from the backup, then restart. Do not keep running and letting the plugin initialize that Session |
| `unavailable` + semantic corruption | Derived digest/history/state inconsistency inside an otherwise schema-valid record | Reparse cannot repair this. Inspect storage and repair the record manually, then restart the Host if the in-memory Session still holds the bad revision; no injection in the meantime |
| `unavailable` + lifecycle mismatch | Same Session id with a different `createdAt`/`cwd`/parent identity | This is not corruption and must not be overwritten. The old record is not read; the new lifecycle gets its own record |
| Apply returns `REVISION_CONFLICT` | Another commit happened first | Draft is preserved. Close the open editor first — while it is open the **Apply draft to revision N** action is hidden because the editor keeps the revision you reviewed. Then re-target the same ops at the latest revision. A reviewed history draft is not rebased: it becomes stale and must be re-extracted at the new revision. An unknown-outcome retry keeps the same mutation id, so it cannot duplicate items |
| Apply returns `QUOTA_EXCEEDED` | Prompt, per-item, or storage/batch limit exceeded | Check the highlighted field; reduce candidates or raise the relevant limit. Active item counts are not capped |
| `charter_read` returns `UNAVAILABLE` | Storage not ready or record unavailable | The Session remains usable; retry after repair |
| No Charter tab | Client bundle not loaded/injected, or blank Session | Check `dsh --profile web --dump-config` for `charter`; send a message to start the Session; refresh |
| Authorization concern on 0.1.7-rc.2 / 0.2.0 | Gateway has no `@Remote.resources` | Upgrade to 0.2.1+, or use a trusted single-operator environment |

Startup or write failures never roll back Session creation and never block ordinary conversation. When Charter
is unavailable the Host injects no context and the UI shows an explicit state.

## 7. Verify it works

1. Set an objective in the **Charter** tab and Apply.
2. Continue the Session for several turns to trigger compaction.
3. Reopen the Charter tab and confirm the objective/invariants are still present.
4. Ask the model to call `charter_read` (or ask "what is the current charter?"); confirm standing content is
   visible.
5. Confirm Host logs contain no `charter:` errors.
6. For transcript-level evidence, run `npm run verify:compaction` after the first post-compaction message. It
   compares the persisted runtime-context snapshot with the storage authority (see the verification record,
   section 8).
7. Restart DSH, reopen the same Session, and confirm the revision and body are unchanged.

Re-materialization after compaction is performed by DSH's runtime-context projection. The plugin guarantees
that every assembly reads the storage authority and that the UI preview uses the same renderer.

## 8. Uninstall

```bash
dsh plugin --profile web remove dsh-charter
```

After uninstalling:

- the durable record remains in storage and is not deleted;
- open Sessions still resume and continue normally;
- reinstalling reads the same record for the same Session.

UI Purge is **per-item only**: it cannot remove the objective, the record identity/revision, or a whole Session
record. To delete charter data permanently, stop DSH and remove both the corresponding `dsh_charter_v1` record and
its `dsh_charter_archives_v1` cache entries (or the whole profile storage directory) after verifying the path.

## 9. Development

```bash
npm run typecheck
npm test
npm run build
```

- Core logic must not depend on Cordis, Session, storage, React, or LLM;
- inject time, UUID, actor, and Session lookup at the boundary;
- new UI styles use the `charter-` prefix and DSH semantic tokens;
- never put user body text into the system prompt;
- do not add write capability for the model without redesigning approval and resource authorization.
