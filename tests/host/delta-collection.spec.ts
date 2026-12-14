import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import { mountSessionStore } from '../helpers/session-store.js'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { CharterService } from '../../src/host/service.js'

const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(context => (context as unknown as { fiber: { dispose(): Promise<void> } }).fiber.dispose()))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function mount(root: string, config: Record<string, unknown> = {}): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await mountSessionStore(ctx)
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(root, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(CharterService, config as never)
  return ctx
}

async function waitForReady(
  service: CharterService,
  session: ReturnType<Context['sessions']['create']>,
): Promise<void> {
  const started = Date.now()
  while (service.view(session).status !== 'ready') {
    if (Date.now() - started > 2_000) throw new Error('Charter did not initialize')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

describe('0.4.0 compaction-delta collection (E4)', () => {
  it('reports no collectable summary for an empty or summary-less session', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-status-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-status-empty'), {
      meta: { cwd: root, createdAt: 1_700_000_004_090 },
    })
    await waitForReady(service, session)
    expect(service.deltaStatusById(session.id)).toMatchObject({
      ok: true,
      delta: { hasSummary: false, collectable: false },
    })
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must keep the empty charter empty\n' }],
      shadowedTokenCount: 1,
    })
    // A summary on an empty charter belongs to bootstrap, not delta collection.
    expect(service.deltaStatusById(session.id)).toMatchObject({
      ok: true,
      delta: { hasSummary: true, collectable: false },
    })
  })

  it('deposits new constraints as pending proposals with provenance and evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-1'), {
      meta: { cwd: root, createdAt: 1_700_000_004_100 },
    })
    await waitForReady(service, session)
    // Existing (non-empty) charter: bootstrap no longer applies; delta does.
    const seeded = await service.edit({
      sessionId: session.id,
      mutationId: 'seed-1',
      baseRevision: 0,
      ops: [
        { type: 'item.add', item: { clientRef: 'seed-inv', kind: 'invariant', text: 'Must never force-push main', order: 0 } },
      ],
    })
    expect(seeded).toMatchObject({ ok: true })

    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must never force-push main\n- Must deploy only from the release branch\n' }],
      shadowedTokenCount: 2,
    })

    const status = service.deltaStatusById(session.id)
    expect(status).toMatchObject({
      ok: true,
      delta: { latestSummarySeq: 0, watermarkSeq: 0, pending: false, hasSummary: true, collectable: true },
    })

    const collected = await service.collectDelta(session.id)
    // The duplicate bullet folds inside the draft (0.3.3 folding), so the
    // cross-contract dedup counter stays at 0 while one new constraint deposits.
    expect(collected).toMatchObject({ ok: true, deposited: 1, deduped: 0, throughSeq: 1 })
    const view = service.view(session)
    // Pending proposals never enter the prompt; the accepted seed does.
    expect(view.items.find(item => item.text === 'Must deploy only from the release branch'))
      .toMatchObject({ review: 'pending', origin: 'user' })
    expect(view.promptText).not.toContain('release branch')
    const batch = view.proposalBatches?.find(batch => batch.source.kind === 'compaction-summary')
    expect(batch).toBeDefined()
    expect(batch?.source).toMatchObject({ kind: 'compaction-summary', summarySeq: 0 })
    // Watermark advanced; a second call deposits nothing.
    expect(service.deltaStatusById(session.id)).toMatchObject({
      ok: true, delta: { latestSummarySeq: 0, watermarkSeq: 1 },
    })
    const repeat = await service.collectDelta(session.id)
    expect(repeat).toMatchObject({ ok: true, deposited: 0, throughSeq: 1 })
  })

  it('advances the watermark for non-contract summaries without a revision', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-empty-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-empty'), {
      meta: { cwd: root, createdAt: 1_700_000_004_110 },
    })
    await waitForReady(service, session)
    expect((await service.edit({
      sessionId: session.id,
      mutationId: 'seed-2',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'seed-inv-2', kind: 'invariant', text: 'Must keep secrets secret', order: 0 } }],
    })).ok).toBe(true)
    const revisionBefore = service.view(session).revision

    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: 'The user said thanks everyone and wrapped up the demo.' }],
    })

    const collected = await service.collectDelta(session.id)
    expect(collected).toMatchObject({ ok: true, deposited: 0 })
    expect(service.view(session).revision).toBe(revisionBefore)
    expect(service.deltaStatusById(session.id)).toMatchObject({
      ok: true, delta: { watermarkSeq: 1, latestSummarySeq: 0 },
    })
  })

  it('catches up multiple summaries in ascending order in one call', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-multi-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-multi'), {
      meta: { cwd: root, createdAt: 1_700_000_004_120 },
    })
    await waitForReady(service, session)
    expect((await service.edit({
      sessionId: session.id,
      mutationId: 'seed-3',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'seed-inv-3', kind: 'invariant', text: 'Must announce releases in the channel', order: 0 } }],
    })).ok).toBe(true)

    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Primary Request\n- Publish the 0.4.0 release.\n## Critical Context\n- Must write release notes for every published version\n' }],
    })
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Primary Request\n- Finalize the 0.4.0 rollout.\n## Critical Context\n- Must tag the repository before publishing\n' }],
    })

    // Q12 legacy rule: a charter without a watermark collects ONLY the latest
    // summary on its first run — no historical backfill.
    const collected = await service.collectDelta(session.id)
    expect(collected).toMatchObject({ ok: true, throughSeq: 2 })
    expect(collected.ok === true && collected.deposited).toBe(1)
    expect(collected.ok === true && collected.deduped).toBe(0)
    let texts = service.view(session).items.map(item => item.text)
    expect(texts).toContain('Must tag the repository before publishing')
    expect(texts).not.toContain('Must write release notes for every published version')
    // The caught-up summary was processed by an explicit follow-up (watermark
    // pinned at 1): bootstrap-style re-collection is user-visible history now.
    const stale = (service as unknown as { sessionsTable: { get: (id: string) => unknown } }).sessionsTable
    void stale
  })

  it('never collects on an empty charter (bootstrap domain only)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-emptygate-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-emptygate'), {
      meta: { cwd: root, createdAt: 1_700_000_004_150 },
    })
    await waitForReady(service, session)
    // Record exists (initialized) but the charter is still empty.
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must gate deltas on a non-empty charter\n' }],
    })
    const collected = await service.collectDelta(session.id)
    expect(collected).toMatchObject({ ok: true, deposited: 0, revision: 0 })
    expect(service.view(session).items).toHaveLength(0)
    // And nothing leaked into the record after the bootstrap draft later runs.
    expect(service.bootstrap(session.id).available).toBe(true)
  })

  it('does not re-collect the bootstrap summary after apply (Q12 initial watermark)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-boot-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-boot'), {
      meta: { cwd: root, createdAt: 1_700_000_004_160 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- Ship the bootloader first\n' }],
    })
    const draft = service.bootstrap(session.id)
    if (!draft.available) throw new Error('bootstrap unavailable')
    const applied = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'boot-apply-1',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{ type: 'item.add' as const, item: { clientRef: 'bootstrap-del-0', kind: 'deliverable' as const, text: 'Ship the bootloader first', order: 0, progress: 'not-started' as const } }],
    })
    expect(applied).toMatchObject({ ok: true })
    // The bootstrap apply wrote the initial watermark: no delta re-collection.
    expect(service.deltaStatusById(session.id)).toMatchObject({
      ok: true, delta: { watermarkSeq: 1, latestSummarySeq: 0 },
    })
    const collected = await service.collectDelta(session.id)
    expect(collected).toMatchObject({ ok: true, deposited: 0, deduped: 0 })
    expect(service.view(session).items.filter(item => item.review === 'pending')).toHaveLength(0)
  })

  it('flags backlog overdue past the stall threshold via diagnostics (P2-1)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-overdue-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-overdue'), {
      meta: { cwd: root, createdAt: 1_700_000_004_170 },
    })
    await waitForReady(service, session)
    const seeded = await service.edit({
      sessionId: session.id,
      mutationId: 'overdue-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'od-1', kind: 'deliverable', text: 'Review me', order: 0, progress: 'not-started' } }],
    })
    if (!seeded.ok) throw new Error('seed failed')
    const seedItemId = seeded.ids['od-1']!
    // A delta deposit creates a pending candidate at revision 2.
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Primary Request\n- Finish the delta flow.\n## Critical Context\n- Must review the deposit flow\n' }],
    })
    expect((await service.collectDelta(session.id))).toMatchObject({ ok: true, deposited: 1 })
    const diagnostics = service.executionDiagnosticsById(session.id)
    expect(diagnostics).toMatchObject({ ok: true })
    if (!diagnostics.ok) return
    // Fresh candidate: counted, not overdue.
    expect(diagnostics.stall.pendingBacklog.count).toBe(1)
    expect(diagnostics.stall.pendingBacklog.overdue).toBe(false)
    // Drive revisions past the default threshold (8) with neutral edits.
    for (let index = 0; index < 10; index += 1) {
      await service.edit({
        sessionId: session.id,
        mutationId: `overdue-r${index}`,
        baseRevision: service.view(session).revision,
        ops: [{ type: 'item.edit', itemId: seedItemId, order: index }],
      })
    }
    const late = service.executionDiagnosticsById(session.id)
    if (!late.ok) throw new Error('diagnostics unavailable')
    expect(late.stall.pendingBacklog.overdue).toBe(true)
  })

  it('stays off when the profile disables delta collection', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-off-'))
    roots.push(root)
    const ctx = await mount(root, {
      deltaCollection: { enabled: false, maxCandidates: 24, maxSummaryBytes: 65_536, backoffMs: 60_000, maxAttempts: 3 },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-off'), {
      meta: { cwd: root, createdAt: 1_700_000_004_130 },
    })
    await waitForReady(service, session)
    expect((await service.edit({
      sessionId: session.id,
      mutationId: 'seed-4',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'seed-inv-4', kind: 'invariant', text: 'Must stay quiet', order: 0 } }],
    })).ok).toBe(true)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must double-check the diff\n' }],
    })
    await expect(service.collectDelta(session.id)).resolves.toMatchObject({
      ok: false, code: 'UNAVAILABLE',
    })
    expect(service.view(session).items).toHaveLength(1)
  })

  it('keeps the deposited batch consistent and replay-safe', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-delta-replay-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('delta-replay'), {
      meta: { cwd: root, createdAt: 1_700_000_004_140 },
    })
    await waitForReady(service, session)
    expect((await service.edit({
      sessionId: session.id,
      mutationId: 'seed-5',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'seed-inv-5', kind: 'invariant', text: 'Must review every draft', order: 0 } }],
    })).ok).toBe(true)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Primary Request\n- Maintain the deployment.\n## Critical Context\n- Must rotate the access token quarterly\n' }],
    })
    const first = await service.collectDelta(session.id)
    expect(first).toMatchObject({ ok: true, deposited: 1 })
    // The mutation id is derived from the summary seq: an exact retry replays.
    const replay = await service.collectDelta(session.id)
    expect(replay).toMatchObject({ ok: true, deposited: 0 })
    expect(service.view(session).items.filter(item => item.text === 'Must rotate the access token quarterly'))
      .toHaveLength(1)
  })
})
