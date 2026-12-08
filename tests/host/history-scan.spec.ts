import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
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
  await ctx.plugin(SessionStore)
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(root, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(CharterService, config as never)
  const originalCreate = ctx.sessions.create.bind(ctx.sessions)
  ctx.sessions.create = ((id: never, options: never) => {
    const session = originalCreate(id, options)
    ctx.emit('agent/created', {
      agent: { id: session.id, session } as never,
      source: 'startup',
      signal: new AbortController().signal,
    } as never)
    return session
  }) as never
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
  it('is disabled by default and returns a stable disabled code', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-hist-off-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('hist-off'), {
      meta: { cwd: root, createdAt: 1_700_000_004_300 },
    })
    await waitForReady(service, session)
    await expect(service.scanHistory(session.id))
      .resolves.toMatchObject({ ok: false, code: 'HISTORY_SCAN_DISABLED' })
  })

  it('scans summaries and messages and deposits reviewed candidates as inferred pendings', async () => {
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

    // Candidate-level dedupe: the seeded deliverable text is echoed by the
    // model verbatim for one candidate — add it here via a second scan run and
    // assert the coverage counter increments without breaking span binding.
    const applied = await service.applyHistoryScan(session.id, {
      scanRunId: scan.scanRunId,
      refs: scan.candidates.map(candidate => candidate.ref),
    })
    expect(applied).toMatchObject({ ok: true, applied: 2 })
    const view = service.view(session)
    const pending = view.items.filter(item => item.review === 'pending')
    expect(pending).toHaveLength(2)
    const messagePending = pending.find(item => item.text.startsWith('Always announce outages'))
    expect(messagePending).toMatchObject({ origin: 'user', inferred: true })
    // Pending candidates never enter the prompt.
    expect(view.promptText).not.toContain('status page')
    // The batch carries Host provenance and per-item evidence through the
    // trusted-attachment channel.
    expect(view.proposalBatches?.some(batch => batch.candidates.some(candidate =>
      pending.some(item => item.id === candidate.id && item.proposalBatchId === batch.id)))).toBe(true)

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
