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

async function installFakeLlm(
  ctx: Context,
  session: ReturnType<Context['sessions']['create']>,
  respond: (system: string, user: string) => string,
): Promise<void> {
  const fakeAgent = {
    id: session.id,
    session,
    model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
  } as never
  await ctx.agents.register(fakeAgent)
  const llm = {
    async *stream(options: { system: string; messages: readonly { content: readonly { text?: string }[] }[] }) {
      const user = options.messages[0]?.content[0]?.text ?? ''
      const payload = respond(options.system, user)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: payload }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: payload } }
      yield { type: 'usage', usage: { outputTokens: 32 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  ctx.provide('llm', llm as never)
}

function appendUser(session: ReturnType<Context['sessions']['create']>, text: string): void {
  session.append('user/message', {
    id: `u-${Math.random().toString(36).slice(2, 10)}`,
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text }],
  } as never, { surfaceOp: 'append' })
}

describe('0.5.0 CharterService end-to-end integration', () => {
  it('attaches verified span evidence on unique sourceQuote and degrades honestly otherwise', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-m1-quote-'))
    roots.push(root)
    const ctx = await mount(root)
    const session = ctx.sessions.create(SessionId('m1-quote-session'), { meta: { cwd: root } })
    const service = ctx.get('charter') as CharterService
    await waitForReady(service, session)

    appendUser(session, 'We standardized on PostgreSQL 16 for ACID JSONB queries.')
    appendUser(session, 'Use pnpm on macOS arm64 for local runs.')
    appendUser(session, 'Use pnpm on macOS arm64 for CI runs.')

    // Reject sourceQuote on non-fact kinds.
    const badKind = await service.proposeFromAgent(session, [
      { kind: 'invariant', text: 'Stay pure', sourceQuote: 'PostgreSQL 16 for ACID JSONB queries' },
    ], 'call-bad-kind')
    expect(badKind.ok).toBe(false)
    expect(badKind.message).toContain('decision/environment')

    // Reject oversized sourceQuote (> 512 bytes).
    const badSize = await service.proposeFromAgent(session, [
      { kind: 'decision', text: 'Too big', sourceQuote: 'x'.repeat(513) },
    ], 'call-bad-size')
    expect(badSize.ok).toBe(false)
    expect(badSize.message).toContain('512')

    // Unique match attaches canonical evidence verified `intact`.
    const unique = await service.proposeFromAgent(session, [
      { kind: 'decision', text: 'Adopt PostgreSQL 16', sourceQuote: 'PostgreSQL 16 for ACID JSONB queries' },
    ], 'call-unique')
    expect(unique.ok).toBe(true)
    expect(unique.message).toBeUndefined()

    const proposed = service.view(session).items.find(item => item.text === 'Adopt PostgreSQL 16')!
    expect(proposed.evidence).toHaveLength(1)
    expect(proposed.evidence?.[0]?.excerpt).toBe('PostgreSQL 16 for ACID JSONB queries')
    const integrity = await service.sourceIntegrityById(session.id, { kind: 'owner' })
    expect(integrity.ok).toBe(true)
    if (integrity.ok) {
      expect(integrity.items.find((row: { itemId: string; integrity: string }) => row.itemId === proposed.id)?.integrity).toBe('intact')
    }

    // Ambiguous & missing quotes store without span evidence and report notice.
    const degraded = await service.proposeFromAgent(session, [
      { kind: 'environment', text: 'Use pnpm on macOS arm64', sourceQuote: 'Use pnpm on macOS arm64' },
      { kind: 'environment', text: 'Unknown runtime fact', sourceQuote: 'completely absent runtime phrase' },
    ], 'call-degraded')
    expect(degraded.ok).toBe(true)
    expect(degraded.message).toContain('matches=2')
    expect(degraded.message).toContain('matches=0')
    expect(service.view(session).items.find(item => item.text === 'Use pnpm on macOS arm64')?.evidence).toBeUndefined()
    expect(service.view(session).items.find(item => item.text === 'Unknown runtime fact')?.evidence).toBeUndefined()
  })

  it('runs history scan + apply with history-scan batch source and intact canonical evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-m1-scan-'))
    roots.push(root)
    const ctx = await mount(root)
    const session = ctx.sessions.create(SessionId('m1-scan-session'), { meta: { cwd: root } })
    const service = ctx.get('charter') as CharterService
    await waitForReady(service, session)

    appendUser(session, 'Runtime requires Node 22.19.0 or newer for native strip-types.')
    const userSeq = session.snapshotEvents().find(e => e.type === 'user/message')!.seq
    await installFakeLlm(ctx, session, (system) => {
      if (system.includes('session execution-memory fact extractor')) {
        return JSON.stringify([
          { kind: 'environment', text: 'Node 22.19.0+ is required', sourceRef: `m-${userSeq}`, quote: 'Node 22.19.0 or newer' },
        ])
      }
      return JSON.stringify([
        { kind: 'invariant', text: 'Keep core pure', uncertain: false, mergedFrom: [`m-${userSeq}`] },
      ])
    })

    const scan = await service.scanHistory(session.id, { targetLanguage: 'en' }, { kind: 'owner' })
    expect(scan.ok).toBe(true)
    if (!scan.ok) return
    expect(scan.candidates.some(c => c.kind === 'environment' && c.text === 'Node 22.19.0+ is required')).toBe(true)
    expect(scan.candidates.some(c => c.kind === 'invariant' && c.text === 'Keep core pure')).toBe(true)

    const applied = await service.applyHistoryScan(session.id, {
      scanRunId: scan.scanRunId,
      refs: scan.candidates.map(c => c.ref),
    })
    expect(applied.ok).toBe(true)

    const view = service.view(session)
    const hsBatch = view.proposalBatches?.find(batch => batch.source.kind === 'history-scan')
    expect(hsBatch).toBeDefined()
    expect(hsBatch?.source.kind).toBe('history-scan')

    const integrity = await service.sourceIntegrityById(session.id, { kind: 'owner' })
    expect(integrity.ok).toBe(true)
    if (integrity.ok) {
      const envItem = view.items.find(item => item.kind === 'environment')!
      expect(integrity.items.find((row: { itemId: string; integrity: string }) => row.itemId === envItem.id)?.integrity).toBe('intact')
      expect(integrity.batches.find((row: { batchId: string; integrity: string }) => row.batchId === hsBatch!.id)?.integrity).toBe('not-applicable')
    }
  })

  it('collects delta contract and fact candidates in separate buckets and reports memorySummary', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-m1-delta-'))
    roots.push(root)
    const ctx = await mount(root, {
      deltaCollection: { enabled: true, maxCandidates: 24, maxSummaryBytes: 65_536, backoffMs: 1_000, maxAttempts: 3, extractFacts: true, maxFactCandidates: 2 },
    })
    const session = ctx.sessions.create(SessionId('m1-delta-session'), { meta: { cwd: root } })
    const service = ctx.get('charter') as CharterService
    await waitForReady(service, session)

    // Initialize charter with one accepted objective & one pinned environment.
    const init = await service.edit({
      sessionId: session.id,
      mutationId: 'init-1',
      baseRevision: 0,
      ops: [
        { type: 'objective.initialize', text: 'Ship 0.5.0' },
        { type: 'item.add', item: { clientRef: 'e0', kind: 'environment', text: 'macOS arm64 host', order: 0 } },
      ],
    }, { kind: 'owner' })
    expect(init.ok).toBe(true)
    if (!init.ok) return
    const envId = init.ids['e0']!
    await service.edit({
      sessionId: session.id,
      mutationId: 'pin-1',
      baseRevision: init.committedRevision,
      ops: [{ type: 'item.pin', itemId: envId, pinned: true }],
    }, { kind: 'owner' })

    const diag = service.executionDiagnosticsById(session.id)
    expect(diag.ok).toBe(true)
    if (diag.ok) {
      expect(diag.memorySummary).toEqual({
        decisionsProjected: 0,
        decisionsCapped: 0,
        environmentsPinned: 1,
        environmentsUnpinned: 0,
        invalidProbes: 0,
      })
    }

    // Append compaction summary & install fake LLM returning 3 fact candidates (capped at maxFactCandidates=2).
    ;(session.append as (...args: unknown[]) => unknown)('compaction/summary', {
      compactionId: 'cmp-1',
      summary: [{ type: 'text', text: 'Requirements:\n- Always keep unit tests green.\nDecision: chose SQLite WAL mode.' }],
      shadowedRange: { start: 0, end: 0 },
      shadowedSeqs: [],
      shadowedTokenCount: 100,
      provider: 'fake',
      model: 'fake',
    })
    await installFakeLlm(ctx, session, (system, user) => {
      if (system.includes('session execution-memory fact extractor')) {
        const ref = /^- (s-\d+)/m.exec(user)?.[1] ?? 's-0'
        return JSON.stringify([
          { kind: 'decision', text: 'Use SQLite WAL mode', sourceRef: ref, quote: 'SQLite WAL mode' },
          { kind: 'environment', text: 'Fact two', sourceRef: ref },
          { kind: 'environment', text: 'Fact three should be capped', sourceRef: ref },
        ])
      }
      return '[]'
    })

    const delta = await service.collectDelta(session.id, { targetLanguage: 'en' })
    expect(delta.ok).toBe(true)
    const pendingFacts = service.view(session).items.filter(item =>
      item.review === 'pending' && (item.kind === 'decision' || item.kind === 'environment'))
    expect(pendingFacts).toHaveLength(2)
  })
})
