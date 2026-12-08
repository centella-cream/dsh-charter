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
    })
  })
})
