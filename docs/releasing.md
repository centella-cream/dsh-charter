# Releasing dsh-charter

English | [中文](releasing.zh.md)

> **Status:** Active — current operating record.
> **Version scope:** current development line.
> **Baseline:** 2026-12-22

This is the current release checklist. It replaces the older per-rc staging notes. Published tags, GitHub
Releases, and npm versions are immutable: never move a tag, delete a published release, or rebuild bytes after
tagging.

## Current state (2026-12-23)

- **Released:** `0.5.1` — two-tab Pane + opt-in goal guidance (static protocol, tail re-anchor, bounded pausable completion guard; zero schema change); 64 files / 711 tests, 17/17 DSH matrix; local package/recovery smoke PASS; **G5 A/B not executed, guidance switches default off**; local human acceptance passed on 2026-12-22; candidate run `51102867994`, promotion run `51107792336`, SHA-256 `6293caa7…`; tag `v0.5.1` targets `a15d6b2`; npm `latest`/`next` and GitHub Release `v0.5.1` are public.
- **Previous release:** `0.5.0` — dual-layer memory (project shared memory + session schema v4), high-signal fact capture, redesigned Pane and Bézier graph; 60 files / 691 tests, 17/17 DSH matrix; candidate run `51009362256`, promotion run `51012452014`, SHA-256 `6d0d974e…`; tag `v0.5.0` targets `9fed11a`; npm `latest`/`next` and GitHub Release `v0.5.0` are public.
- **Previous release:** `0.4.3` — W6 GUI tier-1 visual revision + `charter_propose` fact proposals + E3 relation diagnostics; 17-version DSH matrix including `0.3.0-rc.4`; candidate run `50641362026`, promotion run `50642983060`, SHA-256 `42ae0df7…`; tag `v0.4.3` targets `f864425`; npm `latest`/`next` and GitHub Release `v0.4.3` are public.
- **Previous release:** `0.4.2` — restores the bounded `engines.dsh` compatibility-range policy (future 0.3.x admitted without a rebuild; exact peer ranges and `dshReleases` matrix evidence retained); candidate run `49305969893`, promotion run `49308845004`, SHA-256 `9ac50a7b…`; tag `v0.4.2` targets `3ff0400`; npm `latest`/`next` and GitHub Release `v0.4.2` are public.
- **Previous release:** `0.4.1` — DSH `0.3.0-rc.2` compatibility patch; candidate run `49282335676`, promotion run `49284751253`, SHA-256 `8f7872c7…`; tag `v0.4.1` targets `a48b452`; npm `latest`/`next` and GitHub Release `v0.4.1` are public.
- **Previous release:** `0.4.0` — full contract-capability upgrade; candidate run `49225615419`, promotion run `49227037948`, SHA-256 `5f91344c…`; tag `v0.4.0` targets `2d02f9d`; npm `latest`/`next` and GitHub Release `v0.4.0` are public.
- **Previous release:** `0.3.5` — draft apply contract/state/target-edit fixes; published 2026-12-01 via protected Release candidate run `46689042788` and Promotion run `46692366346`. Exact tarball SHA-256 `b13f7c68…` (root `SHA256SUMS`); tag `v0.3.5` targets `1046e49`; npm `latest`/`next` and GitHub Release `v0.3.5` are public.
- **Previous release:** `0.3.4` — opt-in draft calibration; published 2026-11-25 (SHA-256 `954efd67…`).
- **Earlier release:** `0.3.3` — structured draft extraction + non-blocking zh/en language following; published 2026-11-24.
- **Published:** `0.3.2` — npm `latest`/`next`, GitHub Release `v0.3.2`; exact artifact
  `dsh-charter-0.3.2.tgz`, SHA-256 `9dcb82ae34eaaeb6d266bb98f3e1f92f3a0798042ce3dc282abe9173ff79e056`.
- **Previous release:** `0.3.1` — GitHub Release `v0.3.1`.
- **Earlier release:** `0.3.0` — GitHub Release `v0.3.0`.
- **Earlier release:** `0.2.1`.
- **Post-release diagnostics:** real-model compaction and 512-item core performance both passed.
- Do not manually publish or bypass the protected gates.

## 1. Prepare the source

1. Confirm the scope matches [the version roadmap](design/version-roadmap.md) and the active stabilization
   plan. No unplanned feature should enter a release candidate.
2. Update every metadata site in one change: `package.json` version, the bounded `engines.dsh`, exact peer
   ranges, `dsh.compatibility.dshReleases`, `package-lock.json`, README/README.zh, compatibility docs,
   verification, CHANGELOGs, release notes, and root `SHA256SUMS`. Before the candidate is built, refresh
   README/README.zh with the latest capabilities and the current Pane screenshots from the accepted build; stale
   README copy or screenshots block the release. Screenshot work must follow
   [CONTRIBUTING.md §README screenshot refresh](../CONTRIBUTING.md#readme-screenshot-refresh): use the Web profile
   current build, the previous accepted demo session's contract content (or an exact synthetic copy), matching
   README language for UI and contract text, Follow-system appearance, and a right-hand `.charter-root` crop.
3. Run `npm ci`, `npm run check`, and the normal `npm run smoke:package`.
4. Run the compatibility regression over every declared DSH version and probe untracked `next`/`latest`
   versions. A missing, peer-drifted, or untested version blocks release.
5. Run the local gates on a local non-`main` branch and build the acceptance tarball/profile. Perform local human
   acceptance against that exact build. For Desktop, install/update through the Desktop **Plugins** flow and
   use its reload/hot-update action; do not terminate or signal the Desktop app/Host, and do not edit the
   Desktop profile to force an install or acceptance. An agent may prepare the artifact and verify profile/
   logs read-only after the human acts; an uninstalled candidate is a blocked gate, not a pass. Only after
   acceptance, merge into local `main` linearly, then push `main`. Do not push development branches; the
   remote keeps only `main`. Keep the worktree free of secrets, user records, test Sessions, and `.tmp`
   artifacts.

### Compatibility declaration guardrails (mandatory)

The `0.4.0`/`0.4.1` regression and `0.4.2` correction are recorded as Lesson 9 in
[Agents.md](../Agents.md#9-dsh-compatibility-stays-range-based--never-re-tighten-it-to-an-exact-list). Every
release must preserve these declarations:

- `engines.dsh` is the DSH compatibility gate and alone controls plugin admission (DSH evaluates it with
  `includePrerelease`). Keep it a bounded per-generation range:
  `0.1.7-rc.2 || >=0.2.0-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.2.3-0 || >=0.3.0-rc.1 <0.4.0-0`.
  Never replace it with the exact matrix list while adapting a DSH release. Future `0.3.x` releases must be
  admitted without a plugin rebuild; a new DSH generation gets a new bounded range, not an exact list.
- `@deepseek-ai/dsh-*` peer ranges and `dsh.compatibility.dshReleases` remain the exact matrix-verified set.
  Do not widen peer ranges to match `engines.dsh`: npm strict peer resolution does not apply
  `includePrerelease`, and the first `0.4.2` candidate failed Gateway installation on `0.2.1-rc.3` for exactly
  that reason. Exact peers preserve installability of verified prereleases and keep the matrix evidence
  auditable.
- Adding a verified DSH release means probing it, adding its lockfile and `dsh.compatibility.dshReleases`/peer
  evidence, and updating the matrix/docs; it does not mean narrowing or serializing `engines.dsh`. If a
  range-admitted release actually fails the matrix, fix the adapter or deliberately narrow the range in a new
  plugin version. Never silently revert to an exact list.
- `tests/verify/package-smoke.spec.ts` pins this declaration shape and `scripts/verify/compat-matrix.mjs`
  rejects a peer/dshReleases mismatch or an `engines.dsh` range that does not admit the declared matrix. Both
  must stay green before the candidate is built.

## 2. Build the candidate bytes once

`release-candidate.yml` is the only producer of release bytes. It runs source gates, compatibility, one
`npm pack`, exact-artifact package smoke, packed-recovery smoke, Gateway acceptance on the exact artifact, and
fresh Web profile install/startup evidence. Every downstream consumer must download that same artifact and
pass `--artifact`/`--sha256`; no downstream job may rebuild or repack.

After the candidate is green, create the checksum-only `C+1` commit on top of candidate `C`:

- `git diff --name-only C C+1` is exactly `SHA256SUMS`;
- `C+1` is a direct child of `C`; commit only `SHA256SUMS` on local `main` and push it directly.
- public CI is green on the exact `C+1` commit;
- the tag targets `C+1`, not `C`.

For a stable release the same C/C+1 ordering applies; `C+1` is the checksum-only commit and the tag target.

## 3. Promotion

Promotion is the only path allowed to create the GitHub Release and move npm channels.

### Repository token

The promotion workflow uses a protected repository secret:

```text
secret: NPM_TOKEN
scope: package write
package: dsh-charter
2FA: bypass enabled
expiry: tracked and rotated before expiry
```

It does not use OIDC or generate a provenance attestation. A missing, expired, or under-scoped token blocks
publication. Rotate the token before expiry and update the secret in the same maintenance window.

### Run

Run `release-promote.yml` from the `release` environment with:

```text
candidate_run_id, candidate_commit=C, release_commit=C+1,
candidate_sha256, version=0.2.0
```

The workflow validates the candidate and main-push CI, publishes the exact tarball under a
temporary non-channel tag, verifies the registry bytes, moves `next`/`latest` with pre-write regression checks,
creates or validates the GitHub Release, attaches `release-evidence.json`, and only then makes the release
public (prerelease only when the version itself is a prerelease).

Do not run manual `npm publish`, `npm dist-tag`, or `gh release` commands for a release. They bypass the repository release workflow, token scope, and release evidence.

## 4. Post-release

- Verify the README install commands against the artifact actually published.
- Confirm npm `version`, `dist-tags`, and tarball digest match the candidate.
- Update the compatibility matrix only after a new DSH version passes the full regression.
- When the matrix gains a newly verified DSH version, add the exact peer/`dshReleases`/lockfile evidence and
  docs; never narrow `engines.dsh` to that exact list (Lesson 9).
- Keep the residual outer-JSON risk disclosed: a completely unreadable outer JSON record is treated as absent
  by the JSON backend and cannot be distinguished by the plugin; stop the Host and restore from backup. This is
  different from an inner schema/consistency-invalid record, which is isolated and preserved.
- Leave `docs/archive/` untracked; it is local historical material and outside the npm `files` whitelist.

## 5. Channel policy

Prerelease candidates use `next`; the stable `0.2.0` promotion moves both `next` and `latest` after registry bytes
and tarball integrity are verified. Exact versions remain the reproducible install path.

Pinned installs should use an exact version together with pnpm's release-age awareness. A freshly published RC
may be invisible to unversioned resolution until the release-age window elapses; do not bypass the compatibility
gate or use an undeclared older release.
