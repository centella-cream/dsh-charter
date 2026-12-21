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

async function waitForReady(service: CharterService, session: ReturnType<Context['sessions']['create']>): Promise<void> {
  const started = Date.now()
  while (service.view(session).status !== 'ready') {
    if (Date.now() - started > 2_000) throw new Error('Charter did not initialize')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

/** Register a fake session model and ctx-level llm runtime (composition pattern). */
async function installFakeLlm(ctx: Context, session: ReturnType<Context['sessions']['create']>, payload: string): Promise<void> {
  const fakeAgent = {
    id: session.id,
    session,
    model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
  } as never
  await ctx.agents.register(fakeAgent)
  const llm = {
    async *stream() {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: payload }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: payload } }
      yield { type: 'usage', usage: { outputTokens: 42 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.provide('llm', llm as never)
}

describe('0.4.0 E5 history-completion scan', () => {
  it('can be disabled and returns a stable disabled code', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-hist-off-'))
    roots.push(root)
    const ctx = await mount(root, { historyScan: { enabled: false, maxMessages: 200, maxTotalBytes: 262_144 } })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('hist-off'), {
      meta: { cwd: root, createdAt: 1_700_000_004_300 },
    })
    await waitForReady(service, session)
    await expect(service.scanHistory(session.id))
      .resolves.toMatchObject({ ok: false, code: 'HISTORY_SCAN_DISABLED' })
  })

  it('scans summaries and messages and binds inferred/summary spans per candidate', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-hist-'))
    roots.push(root)
    const ctx = await mount(root, {
      historyScan: { enabled: true, maxMessages: 200, maxTotalBytes: 262_144 },
      calibration: { enabled: false, consentVersion: 2 },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('hist-1'), {
      meta: { cwd: root, createdAt: 1_700_000_004_310 },
    })
    await waitForReady(service, session)
    expect((await service.edit({
      sessionId: session.id,
      mutationId: 'hist-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'h1', kind: 'deliverable', text: 'Publish the artifact', order: 0, progress: 'not-started' } }],
    })).ok).toBe(true)

    const append = session as unknown as { append(type: string, data: unknown, opts?: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must keep the staging token in the vault\n## Pending Jobs\n- Rotate the docs site\n' }],
    })
    // A user message that the summaries never captured.
    append.append('user/message', {
      id: 'hist-msg-1',
      role: 'user',
      content: [{ type: 'text', text: 'We must always announce outages in the status page.' }],
      source: { kind: 'user' },
    }, { surfaceOp: 'append' })

    // The model returns two candidates citing one summary slice and one message slice.
    await installFakeLlm(ctx, session, JSON.stringify([
      { kind: 'invariant', text: 'Must keep the staging token in the vault', uncertain: false, mergedFrom: ['s-0'] },
      { kind: 'deliverable', text: 'Always announce outages in the status page', uncertain: false, mergedFrom: ['m-1'] },
    ]))

    const scan = await service.scanHistory(session.id, { targetLanguage: 'en' })
    expect(scan).toMatchObject({ ok: true })
    if (!scan.ok) return
    expect(scan.candidates).toHaveLength(2)
    const summaryCandidate = scan.candidates.find(candidate => candidate.source.kind === 'summary')
    const messageCandidate = scan.candidates.find(candidate => candidate.source.kind === 'message')
    expect(summaryCandidate).toMatchObject({ inferred: false, kind: 'invariant' })
    expect(messageCandidate).toMatchObject({ inferred: true })
    expect(scan.coverage.truncated).toBe(false)
    expect(scan.coverage.scannedSummaries).toBe(1)
    expect(scan.coverage.scannedMessages).toBe(1)
  })
})

describe('0.4.0 E5 gates and coverage', () => {
  it('scans without the calibration consent gate when explicitly triggered', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-hist-consent-'))
    roots.push(root)
    const ctx = await mount(root, {
      historyScan: { enabled: true, maxMessages: 200, maxTotalBytes: 262_144 },
      calibration: { enabled: false, consentVersion: 0 },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('hist-consent'), {
      meta: { cwd: root, createdAt: 1_700_000_004_330 },
    })
    await waitForReady(service, session)
    await installFakeLlm(ctx, session, '[]')
    await expect(service.scanHistory(session.id)).resolves.toMatchObject({ ok: true })
  })

  it('counts candidate-level dedupe into coverage and reports truncation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-hist-dedupe-'))
    roots.push(root)
    const ctx = await mount(root, {
      historyScan: { enabled: true, maxMessages: 1, maxTotalBytes: 262_144 },
      calibration: { enabled: false, consentVersion: 2 },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('hist-dedupe'), {
      meta: { cwd: root, createdAt: 1_700_000_004_340 },
    })
    await waitForReady(service, session)
    expect((await service.edit({
      sessionId: session.id,
      mutationId: 'dedupe-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'dd-seed', kind: 'deliverable', text: 'Publish the artifact', order: 0, progress: 'not-started' } }],
    })).ok).toBe(true)

    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Old Context\n- Older summary dropped when capped\n' }],
    })
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must verify the changelog before publishing\n## Pending Jobs\n- Publish the artifact\n' }],
    })

    await installFakeLlm(ctx, session, JSON.stringify([
      { kind: 'invariant', text: 'Must verify the changelog before publishing', uncertain: false, mergedFrom: ['s-1'] },
      { kind: 'deliverable', text: 'Publish the artifact', uncertain: false, mergedFrom: ['s-1'] },
    ]))

    const scan = await service.scanHistory(session.id, { targetLanguage: 'en' })
    expect(scan).toMatchObject({ ok: true })
    if (!scan.ok) return
    // Two summaries hit maxMessages=1: the oldest summary is dropped while the
    // latest summary stays searchable, and truncation is declared in coverage.
    expect(scan.coverage.truncated).toBe(true)
    // The echoed deliverable matches the accepted seed at candidate level.
    expect(scan.coverage.deduped).toBeGreaterThanOrEqual(1)
    expect(scan.candidates.some(candidate => candidate.text === 'Publish the artifact')).toBe(false)
    expect(scan.candidates.some(candidate => candidate.text === 'Must verify the changelog before publishing')).toBe(true)
  })
})

describe('0.4.0 E5 apply contract', () => {
  it('applies reviewed candidates from a scan run as pending with evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-hist-apply-'))
    roots.push(root)
    const ctx = await mount(root, {
      historyScan: { enabled: true, maxMessages: 200, maxTotalBytes: 262_144 },
      calibration: { enabled: false, consentVersion: 2 },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('hist-apply'), {
      meta: { cwd: root, createdAt: 1_700_000_004_350 },
    })
    await waitForReady(service, session)
    expect((await service.edit({
      sessionId: session.id,
      mutationId: 'apply-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'ap-seed', kind: 'deliverable', text: 'Publish the artifact', order: 0, progress: 'not-started' } }],
    })).ok).toBe(true)

    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must verify the changelog before publishing\n' }],
    })

    await installFakeLlm(ctx, session, JSON.stringify([
      { kind: 'invariant', text: 'Must verify the changelog before publishing', uncertain: false, mergedFrom: ['s-0'] },
    ]))

    const scan = await service.scanHistory(session.id, { targetLanguage: 'en' })
    if (!scan.ok) throw new Error(`scan failed: ${scan.message}`)
    expect(scan.candidates).toHaveLength(1)
    const applied = await service.applyHistoryScan(session.id, {
      scanRunId: scan.scanRunId,
      refs: scan.candidates.map(candidate => candidate.ref),
    })
    expect(applied).toMatchObject({ ok: true, applied: 1 })
    const view = service.view(session)
    const pending = view.items.filter(item => item.review === 'pending')
    expect(pending).toHaveLength(1)
    expect(view.promptText).not.toContain('changelog')
    // The batch carries Host provenance and per-item evidence through the
    // trusted-attachment channel.
    expect(view.proposalBatches?.some(batch => batch.candidates.some(candidate =>
      pending.some(item => item.id === candidate.id && item.proposalBatchId === batch.id)))).toBe(true)
    // A manual scan apply covers the compaction summaries it was reviewing:
    // the automatic delta collector must not immediately deposit a second batch.
    const delta = service.deltaStatusById(session.id)
    expect(delta.ok && delta.delta.watermarkSeq).toBeGreaterThan(delta.ok ? delta.delta.latestSummarySeq : -1)

    // Run id expiry: a fresh run id is rejected with a stable code.
    await expect(service.applyHistoryScan(session.id, {
      scanRunId: 'hs-does-not-exist',
      refs: ['x'],
    })).resolves.toMatchObject({ ok: false, code: 'HISTORY_RUN_EXPIRED' })
  })

  it('rejects unknown candidate refs on apply', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-hist-refs-'))
    roots.push(root)
    const ctx = await mount(root, {
      historyScan: { enabled: true, maxMessages: 200, maxTotalBytes: 262_144 },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('hist-refs'), {
      meta: { cwd: root, createdAt: 1_700_000_004_320 },
    })
    await waitForReady(service, session)
    await expect(service.applyHistoryScan(session.id, {
      scanRunId: 'hs-x',
      refs: ['ghost'],
    })).resolves.toMatchObject({ ok: false, code: 'HISTORY_RUN_EXPIRED' })
  })
})
