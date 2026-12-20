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

function installToolExecutor(ctx: Context): void {
  const tools = ctx.tools as unknown as {
    setExecutor?: (executor: unknown) => () => void
  }
  if (typeof tools.setExecutor !== 'function') return
  ctx.effect(() => tools.setExecutor!({
    describe: () => ({ schemas: [], knownNames: [] }),
    execute: async () => ({ results: [], additionalContexts: [], concluded: false }),
  }))
}

async function mountNativeToolRegistry(ctx: Context): Promise<void> {
  try {
    const specifier = '@deepseek-ai/dsh-tool-registry-native'
    const native = await import(specifier)
    await (ctx.plugin as unknown as (plugin: unknown) => Promise<unknown>)(native)
  } catch {
    // DSH 0.1/0.2 has no root tool registry; its ToolRuntime test executor is enough.
  }
}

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
  await mountNativeToolRegistry(ctx)
  installToolExecutor(ctx)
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

describe('0.4.0 E1/E3 host surfaces', () => {
  it('accepts progress and relation proposals through the agent-tool channel', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-exec-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('exec-tool'), {
      meta: { cwd: root, createdAt: 1_700_000_004_200 },
    })
    await waitForReady(service, session)
    const seeded = await service.edit({
      sessionId: session.id,
      mutationId: 'exec-seed',
      baseRevision: 0,
      ops: [
        { type: 'item.add', item: { clientRef: 'd1', kind: 'deliverable', text: 'Publish the artifact', order: 0, progress: 'not-started' } },
        { type: 'item.add', item: { clientRef: 'd2', kind: 'deliverable', text: 'Announce the release', order: 1, progress: 'not-started' } },
      ],
    })
    if (!seeded.ok) throw new Error('seed failed')
    const d1 = seeded.ids['d1']!
    const d2 = seeded.ids['d2']!

    const proposed = await service.proposeFromAgent(session, [], 'tool-call-exec-1', {
      progressProposals: [{ itemId: d1, progress: 'in-progress' }],
      requireProposals: [{ itemId: d2, requires: [d1] }],
    })
    expect(proposed).toMatchObject({ ok: true })
    const view = service.view(session)
    const progress = service.progressProposalsById(session.id)
    expect(progress).toHaveLength(1)
    expect(progress[0]).toMatchObject({ itemId: d1, progress: 'in-progress', review: 'pending' })
    const target = view.items.find(item => item.id === d2)
    expect(target?.kind === 'deliverable' && target.proposedRequires).toEqual([d1])
    // Progress did not apply itself.
    expect(view.items.find(item => item.id === d1)?.kind === 'deliverable'
      && (view.items.find(item => item.id === d1) as { progress: string }).progress).toBe('not-started')

    // User accepts both through a normal Change Set.
    const accepted = await service.edit({
      sessionId: session.id,
      mutationId: 'exec-accept',
      baseRevision: view.revision,
      ops: [
        { type: 'deliverable.progressAccept', proposalId: progress[0]!.id },
        { type: 'deliverable.requiresResolve', itemId: d2, accept: true },
      ],
    })
    expect(accepted).toMatchObject({ ok: true })
    const after = service.view(session)
    expect(after.items.find(item => item.id === d1)?.kind === 'deliverable'
      && (after.items.find(item => item.id === d1) as { progress: string }).progress).toBe('in-progress')
    expect(after.items.find(item => item.id === d2)?.kind === 'deliverable'
      && (after.items.find(item => item.id === d2) as { requires?: string[] }).requires).toEqual([d1])
  })

  it('rejects agent progress proposals that target inactive deliverables', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-exec-bad-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('exec-tool-bad'), {
      meta: { cwd: root, createdAt: 1_700_000_004_210 },
    })
    await waitForReady(service, session)
    const result = await service.proposeFromAgent(session, [], 'tool-call-exec-2', {
      progressProposals: [{ itemId: 'item-missing', progress: 'done' }],
    })
    expect(result).toMatchObject({ ok: false })
  })

  it('projects the ready queue only when readiness is enabled (E1)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-exec-ready-'))
    roots.push(root)
    const ctx = await mount(root, {
      readiness: { enabled: true },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('exec-ready'), {
      meta: { cwd: root, createdAt: 1_700_000_004_220 },
    })
    await waitForReady(service, session)
    await service.edit({
      sessionId: session.id,
      mutationId: 'ready-seed',
      baseRevision: 0,
      ops: [
        { type: 'objective.initialize', text: 'Ship it' },
        { type: 'item.add', item: { clientRef: 'r1', kind: 'deliverable', text: 'First step', order: 0, progress: 'not-started' } },
        { type: 'item.add', item: { clientRef: 'r2', kind: 'deliverable', text: 'Second step', order: 1, progress: 'not-started', requires: [] } },
      ],
    })
    const decorated = service.promptText(session)
    // E0-frozen projection shape (Q8): per-deliverable ready flags + readyQueue.
    expect(decorated).toContain('"ready":true')
    expect(decorated).toContain('"readyQueue":["D1","D2"]')
    // The stored snapshot stays canonical.
    expect(service.view(session).promptText).not.toContain('"readyQueue"')

    const diagnostics = service.executionDiagnosticsById(session.id)
    expect(diagnostics).toMatchObject({ ok: true, readinessEnabled: true })
    if (diagnostics.ok) {
      expect(diagnostics.readyQueueIds).toHaveLength(2)
      expect(diagnostics.stall.signals).toHaveLength(0)
    }
  })

  it('keeps readiness decoration off by default and reports backlog', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-exec-default-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('exec-default'), {
      meta: { cwd: root, createdAt: 1_700_000_004_230 },
    })
    await waitForReady(service, session)
    await service.edit({
      sessionId: session.id,
      mutationId: 'default-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'k1', kind: 'deliverable', text: 'Only step', order: 0, progress: 'not-started' } }],
    })
    expect(service.promptText(session)).not.toContain('Current ready queue')
    expect(service.executionDiagnosticsById(session.id)).toMatchObject({
      ok: true,
      readinessEnabled: false,
      readyQueueIds: expect.anything(),
      historyScan: { enabled: true },
    })
  })
})

describe('0.4.3 fact proposal channel (R2)', () => {
  it('routes decision and environment proposals through charter_propose as pending-only until accepted', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-exec-facts-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('exec-facts'), {
      meta: { cwd: root, createdAt: 1_700_000_004_300 },
    })
    await waitForReady(service, session)
    const tool = ctx.tools.get('charter_propose')
    expect(tool).toBeDefined()
    const exec = { agent: { id: session.id, session }, callId: 'tool-facts-1', signal: new AbortController().signal } as never
    const proposed = await tool!.execute({
      items: [
        { kind: 'decision', text: 'Use PostgreSQL for durable storage' },
        { kind: 'environment', text: 'Node v22.23.1 on macOS arm64' },
      ],
    }, exec) as { ok: boolean; revision?: number }
    expect(proposed).toMatchObject({ ok: true })

    // Pending facts never enter the standing prompt and carry agent-tool provenance.
    const beforeAccept = service.view(session)
    const decision = beforeAccept.items.find(item => item.kind === 'decision')
    const env = beforeAccept.items.find(item => item.kind === 'environment')
    expect(decision).toMatchObject({ review: 'pending', lifecycle: 'current', text: 'Use PostgreSQL for durable storage' })
    expect(env).toMatchObject({ review: 'pending', lifecycle: 'current', text: 'Node v22.23.1 on macOS arm64' })
    expect(beforeAccept.proposalBatches?.some(batch => batch.source.kind === 'agent-tool')).toBe(true)
    expect(service.promptText(session)).not.toContain('Use PostgreSQL for durable storage')
    expect(service.promptText(session)).not.toContain('Node v22.23.1 on macOS arm64')

    // Owner accepts both facts: decision enters the prompt, environment stays out of the prompt.
    const accepted = await service.edit({
      sessionId: session.id,
      mutationId: 'accept-facts',
      baseRevision: beforeAccept.revision,
      ops: [
        { type: 'item.accept', itemId: decision!.id },
        { type: 'item.accept', itemId: env!.id },
      ],
    })
    expect(accepted).toMatchObject({ ok: true })
    const afterAccept = service.view(session)
    expect(afterAccept.items.find(item => item.id === decision!.id)).toMatchObject({ review: 'accepted', lifecycle: 'current' })
    expect(afterAccept.items.find(item => item.id === env!.id)).toMatchObject({ review: 'accepted', lifecycle: 'current' })
    expect(service.promptText(session)).toContain('Use PostgreSQL for durable storage')
    expect(service.promptText(session)).not.toContain('Node v22.23.1 on macOS arm64')
  })

  it('rejects requires on fact proposals and dependency proposals targeting or referencing facts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-exec-facts-bad-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('exec-facts-bad'), {
      meta: { cwd: root, createdAt: 1_700_000_004_310 },
    })
    await waitForReady(service, session)
    const seeded = await service.edit({
      sessionId: session.id,
      mutationId: 'seed-fact-and-del',
      baseRevision: 0,
      ops: [
        { type: 'item.add', item: { clientRef: 'd1', kind: 'deliverable', text: 'Build package', order: 0, progress: 'not-started' } },
        { type: 'item.add', item: { clientRef: 'f1', kind: 'decision', text: 'Keep API strict', order: 1 } },
      ],
    })
    if (!seeded.ok) throw new Error('seed failed')
    const d1 = seeded.ids['d1']!
    const f1 = seeded.ids['f1']!

    // Fact carrying requires is rejected even when the referenced deliverable exists.
    const factWithRequires = await service.proposeFromAgent(session, [
      { kind: 'decision', text: 'Invalid decision with requires', requires: [d1] },
    ], 'tool-fact-req-1')
    expect(factWithRequires).toMatchObject({ ok: false })

    const envWithEmptyRequires = await service.proposeFromAgent(session, [
      { kind: 'environment', text: 'Invalid env with requires', requires: [] },
    ], 'tool-fact-req-2')
    expect(envWithEmptyRequires).toMatchObject({ ok: false })

    // Deliverable requiring a fact is rejected.
    const delRequiringFact = await service.proposeFromAgent(session, [
      { kind: 'deliverable', text: 'Invalid deliverable', requires: [f1] },
    ], 'tool-fact-req-3')
    expect(delRequiringFact).toMatchObject({ ok: false })

    // requireProposals targeting or referencing a fact are rejected.
    const targetFact = await service.proposeFromAgent(session, [], 'tool-fact-req-4', {
      requireProposals: [{ itemId: f1, requires: [d1] }],
    })
    expect(targetFact).toMatchObject({ ok: false })

    const refFact = await service.proposeFromAgent(session, [], 'tool-fact-req-5', {
      requireProposals: [{ itemId: d1, requires: [f1] }],
    })
    expect(refFact).toMatchObject({ ok: false })
  })
})
