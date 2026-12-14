import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import { mountSessionStore } from '../helpers/session-store.js'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SystemPrompt, { renderContextSnapshot, renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { CharterService } from '../../src/host/service.js'
import { watchCharter } from '../../src/remote/watch.js'
import type { CharterEditRequest } from '../../src/core/schemas.js'
import { charterBootstrapApplyRequestSchema, CHARTER_RECORD_SCHEMA_VERSION } from '../../src/core/schemas.js'

const contexts: Context[] = []
const roots: string[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(context => context.fiber.dispose()))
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
    // DSH 0.2 has no root tool registry; its ToolRuntime test executor is enough.
  }
}

async function mount(
  root: string,
  config: Record<string, unknown> = {},
  options: { readonly autoStartup?: boolean } = {},
): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await mountSessionStore(ctx, { emitAgent: options.autoStartup !== false })
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(root, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await mountNativeToolRegistry(ctx)
  installToolExecutor(ctx)
  await ctx.plugin(CharterService, config as never)
  // `mountSessionStore` normalizes the DSH 0.2/0.3 Session store and emits
  // the startup Agent event unless `autoStartup` is false.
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

function addInvariant(
  sessionId: string,
  baseRevision: number,
  mutationId: string,
  text: string,
): CharterEditRequest {
  return {
    sessionId,
    baseRevision,
    mutationId,
    ops: [{
      type: 'item.add',
      item: {
        clientRef: mutationId,
        kind: 'invariant',
        text,
        order: baseRevision,
      },
    }],
  }
}

async function waitForStatus(
  service: CharterService,
  session: ReturnType<Context['sessions']['create']>,
  status: 'ready' | 'initializing' | 'unavailable',
): Promise<void> {
  const started = Date.now()
  while (service.view(session).status !== status) {
    if (Date.now() - started > 2_000) {
      throw new Error(`Charter did not reach ${status}: ${service.view(session).status}`)
    }
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

describe('dsh-charter host composition', () => {
  it('persists, edits, exposes prompt context, and registers the read tool', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-composition-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('composition'), {
      meta: { cwd: root, createdAt: 1_700_000_000_000 },
    })
    await waitForReady(service, session)

    expect(ctx.tools.get('charter_read')?.name).toBe('charter_read')
    const allTools = (ctx.tools as unknown as {
      getAll?: () => readonly { readonly name: string }[]
      schemas?: () => readonly { readonly name: string }[]
    })
    const tools = allTools.getAll?.() ?? allTools.schemas?.() ?? []
    expect(tools.some(tool => tool.name === 'charter_read')).toBe(true)

    const first = await service.edit(addInvariant(session.id, 0, 'mutation-1', 'Run the test suite'))
    expect(first).toMatchObject({ ok: true, committedRevision: 1 })
    expect(service.view(session).promptText).toContain('Run the test suite')

    const agent = { id: session.id, session } as Agent
    const assembly = await ctx.systemPrompt.assemble({
      agent,
      scope: agent as never,
    })
    expect(assembly.contexts.some(context => context.name === 'charter:standing')).toBe(true)
    expect(renderContextSnapshot(assembly)).toContain('Run the test suite')

    const left = service.edit(addInvariant(session.id, 1, 'mutation-2', 'Do not edit migrations'))
    const right = service.edit(addInvariant(session.id, 1, 'mutation-3', 'Keep the API backward compatible'))
    const results = await Promise.all([left, right])
    expect(results.filter(result => result.ok)).toHaveLength(1)
    expect(results.filter(result => !result.ok && result.code === 'REVISION_CONFLICT')).toHaveLength(1)
    expect(service.view(session).revision).toBe(2)
  })

  it('enforces owner/user/host edit policies and owner-only purge', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-actors-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('actors'), {
      meta: { cwd: root, createdAt: 1_700_000_000_700 },
    })
    await waitForReady(service, session)

    const added = await service.edit(addInvariant(session.id, 0, 'actor-add', 'Owner edit'), { kind: 'user' })
    expect(added).toMatchObject({ ok: true })
    if (!added.ok) throw new Error('expected user edit to succeed')
    const itemId = added.ids['actor-add']
    if (itemId === undefined) throw new Error('expected item id')

    const archived = await service.edit({
      sessionId: session.id,
      baseRevision: 1,
      mutationId: 'actor-archive',
      ops: [{ type: 'item.archive', itemId }],
    }, { kind: 'owner' })
    expect(archived).toMatchObject({ ok: true })

    let published = 0
    const unsubscribe = service.subscribe(session.id, () => { published += 1 })
    const userPurge = await service.edit({
      sessionId: session.id,
      baseRevision: 2,
      mutationId: 'actor-purge',
      ops: [{ type: 'item.purge', itemId, confirmed: true }],
    }, { kind: 'user' })
    expect(userPurge).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(service.view(session).revision).toBe(2)

    const hostEdit = await service.edit(addInvariant(session.id, 2, 'actor-host', 'Host edit'), { kind: 'host' })
    expect(hostEdit).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(service.view(session).revision).toBe(2)
    expect(published).toBe(0)
    unsubscribe()

    const ownerPurge = await service.edit({
      sessionId: session.id,
      baseRevision: 2,
      mutationId: 'actor-owner-purge',
      ops: [{ type: 'item.purge', itemId, confirmed: true }],
    }, { kind: 'owner' })
    expect(ownerPurge).toMatchObject({ ok: true })
    expect(service.view(session).items).toHaveLength(0)
  })

  it('commits active items and history proposals in one atomic edit', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-proposals-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('proposals'), {
      meta: { cwd: root, createdAt: 1_700_000_000_900 },
    })
    await waitForReady(service, session)

    const result = await service.edit({
      sessionId: session.id,
      mutationId: 'mixed-propose',
      baseRevision: 0,
      ops: [
        { type: 'item.add', item: { clientRef: 'active', kind: 'invariant', text: 'Active constraint', order: 1 } },
        {
          type: 'item.add',
          item: {
            clientRef: 'deliverable',
            kind: 'deliverable',
            text: 'Active deliverable',
            order: 2,
            progress: 'not-started',
          },
        },
        {
          type: 'item.propose',
          item: { clientRef: 'pending', kind: 'invariant', text: 'Deferred proposal', order: 3 },
        },
      ],
    })
    expect(result).toMatchObject({ ok: true, committedRevision: 1 })
    if (!result.ok) throw new Error('expected the mixed batch to commit')
    expect(result.ids['active']).toBeDefined()
    expect(result.ids['deliverable']).toBeDefined()
    expect(result.ids['pending']).toBeDefined()
    expect(new Set(Object.values(result.ids)).size).toBe(3)

    const view = service.view(session)
    expect(view.revision).toBe(1)
    expect(view.items).toHaveLength(3)
    expect(view.items.find(item => item.text === 'Active constraint')).toMatchObject({
      review: 'accepted',
      origin: 'user',
    })
    expect(view.items.find(item => item.text === 'Deferred proposal')).toMatchObject({
      review: 'pending',
      lifecycle: 'current',
      origin: 'user',
    })
    expect(view.promptText).toContain('Active constraint')
    expect(view.promptText).toContain('Active deliverable')
    expect(view.promptText).not.toContain('Deferred proposal')
    expect(view.promptDigest).toMatch(/^sha256:/u)
    await new Promise(resolve => setTimeout(resolve, 10))
  })

  it('converts purged proposal candidates into batch tombstones', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-tombstone-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('tombstone'), {
      meta: { cwd: root, createdAt: 1_700_000_001_300 },
    })
    await waitForReady(service, session)
    const proposed = await service.edit({
      sessionId: session.id,
      mutationId: 'tombstone-propose',
      baseRevision: 0,
      ops: [{ type: 'item.propose', item: { clientRef: 'p', kind: 'invariant', text: 'Discard me', order: 0 } }],
    })
    if (!proposed.ok) throw new Error('proposal failed')
    const itemId = proposed.ids.p!
    await service.edit({
      sessionId: session.id,
      mutationId: 'tombstone-reject',
      baseRevision: 1,
      ops: [{ type: 'item.reject', itemId }],
    })
    const purged = await service.edit({
      sessionId: session.id,
      mutationId: 'tombstone-purge',
      baseRevision: 2,
      ops: [{ type: 'item.purge', itemId, confirmed: true }],
    })
    expect(purged).toMatchObject({ ok: true })
    const view = service.view(session)
    expect(view.items).toEqual([])
    expect(view.proposalBatches?.[0]?.candidates[0]).toMatchObject({
      kind: 'tombstone',
      candidateKind: 'item',
      id: itemId,
      disposition: 'purged',
    })
    expect(service.queryProposalsById(session.id)).toMatchObject({
      ok: true,
      batches: [{ candidates: [{ kind: 'tombstone', id: itemId }] }],
    })
  })

  it('ignores client-supplied contentModified on ordinary edits', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-content-modified-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('content-modified'), {
      meta: { cwd: root, createdAt: 1_700_000_001_260 },
    })
    await waitForReady(service, session)
    await service.edit({
      sessionId: session.id,
      mutationId: 'content-modified-forged',
      baseRevision: 0,
      ops: [{
        type: 'item.propose',
        item: { clientRef: 'p', kind: 'invariant', text: 'Plain', order: 0, contentModified: true },
      }],
    })
    expect(service.view(session).items[0]?.contentModified).toBeUndefined()
  })

  it('keeps proposal batch metadata after accepting an item proposal', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-accepted-proposal-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('accepted-proposal'), {
      meta: { cwd: root, createdAt: 1_700_000_001_250 },
    })
    await waitForReady(service, session)
    const proposed = await service.edit({
      sessionId: session.id,
      mutationId: 'accepted-propose',
      baseRevision: 0,
      ops: [{ type: 'item.propose', item: { clientRef: 'p', kind: 'invariant', text: 'Accept me', order: 0 } }],
    })
    if (!proposed.ok) throw new Error('proposal failed')
    const itemId = proposed.ids.p!
    const batchId = service.view(session).items[0]?.proposalBatchId
    const accepted = await service.edit({
      sessionId: session.id,
      mutationId: 'accepted-accept',
      baseRevision: 1,
      ops: [{ type: 'item.accept', itemId }],
    })
    expect(accepted).toMatchObject({ ok: true })
    expect(service.view(session).items[0]).toMatchObject({
      review: 'accepted',
      proposalBatchId: batchId,
      reviewedAtRevision: 2,
    })
  })

  it('persists objective proposals and records their batch provenance', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-objective-proposal-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('objective-proposal'), {
      meta: { cwd: root, createdAt: 1_700_000_001_200 },
    })
    await waitForReady(service, session)
    const proposed = await service.edit({
      sessionId: session.id,
      mutationId: 'objective-propose',
      baseRevision: 0,
      ops: [{ type: 'objective.propose', clientRef: 'next-objective', text: 'Ship the workspace' }],
    })
    expect(proposed).toMatchObject({ ok: true })
    let view = service.view(session)
    expect(view.objective).toBeNull()
    expect(view.objectiveProposals).toHaveLength(1)
    expect(view.objectiveProposals?.[0]).toMatchObject({ review: 'pending', text: 'Ship the workspace' })
    expect(view.proposalBatches?.[0]?.candidates).toEqual([
      { kind: 'objective', id: view.objectiveProposals![0]!.id },
    ])

    const accepted = await service.edit({
      sessionId: session.id,
      mutationId: 'objective-accept',
      baseRevision: 1,
      ops: [{ type: 'objective.accept', proposalId: view.objectiveProposals![0]!.id }],
    })
    expect(accepted).toMatchObject({ ok: true })
    view = service.view(session)
    expect(view.objective?.current.text).toBe('Ship the workspace')
    expect(view.objectiveProposals?.[0]?.review).toBe('accepted')
    expect(view.promptText).toContain('Ship the workspace')
  })

  it('accepts item.propose from a user actor as a documented client operation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-user-propose-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('user-propose'), {
      meta: { cwd: root, createdAt: 1_700_000_001_000 },
    })
    await waitForReady(service, session)

    const request = {
      sessionId: session.id,
      mutationId: 'user-propose',
      baseRevision: 0,
      ops: [{
        type: 'item.propose' as const,
        item: { clientRef: 'pending', kind: 'invariant' as const, text: 'Review later', order: 0 },
      }],
    }
    const proposed = await service.edit(request, { kind: 'user' })
    expect(proposed).toMatchObject({ ok: true, committedRevision: 1 })
    if (!proposed.ok) throw new Error('proposal failed')
    expect(proposed.changeSet?.summaryDigest).toMatch(/^sha256:/u)
    expect(proposed.changeSet).toMatchObject({ promptChanged: false })
    const view = service.view(session)
    expect(view.items).toHaveLength(1)
    expect(view.items[0]).toMatchObject({ review: 'pending', origin: 'user' })
    expect(view.proposalBatches).toHaveLength(1)
    expect(view.items[0]).toMatchObject({ proposalBatchId: view.proposalBatches?.[0]?.id })
    expect(view.proposalBatches?.[0]).toMatchObject({
      source: { kind: 'manual', actor: 'user' },
      capturedAtRevision: 1,
      candidates: [{ kind: 'item', id: view.items[0]!.id }],
    })
    expect(view.promptText).toBe('')

    // 0.4.0: the host actor may only deposit pending proposals (delta drafts /
    // history applies). The deposit never becomes effective content.
    const hostProposal = await service.edit({
      ...request,
      mutationId: 'host-propose',
      baseRevision: 1,
    }, { kind: 'host' })
    expect(hostProposal).toMatchObject({ ok: true })
    const hostView = service.view(session)
    expect(hostView.revision).toBe(2)
    expect(hostView.items.every(item => item.review === 'pending')).toBe(true)
    expect(hostView.promptText).toBe('')
    const hostForbidden = await service.edit({
      sessionId: session.id,
      mutationId: 'host-add',
      baseRevision: 2,
      ops: [{ type: 'item.add', item: { clientRef: 'host-direct', kind: 'invariant', text: 'Host direct', order: 0 } }],
    }, { kind: 'host' })
    expect(hostForbidden).toMatchObject({ ok: false, code: 'FORBIDDEN' })
  })

  it('runs registered validators and stales results on content edits', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-validators-'))
    roots.push(root)
    await writeFile(join(root, 'evidence.txt'), 'release-ready evidence\n', 'utf8')
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('validators'), {
      meta: { cwd: root, createdAt: 1_700_000_001_060 },
    })
    await waitForReady(service, session)
    const added = await service.edit(addInvariant(session.id, 0, 'validators-seed', 'Release evidence exists'))
    if (!added.ok) throw new Error('seed failed')
    const itemId = added.ids['validators-seed']!
    const exists = await service.runValidators(session.id, [{
      itemId,
      validator: { kind: 'workspace.path-exists', path: 'evidence.txt' },
    }])
    expect(exists).toMatchObject({ ok: true })
    let view = service.view(session)
    expect(view.items[0]?.validity).toMatchObject({ state: 'valid', validator: 'workspace.path-exists' })
    expect(view.items[0]?.evidence?.[0]?.path).toBe('evidence.txt')
    const validItems = service.queryItemsById(session.id, { validity: 'valid' })
    expect(validItems).toMatchObject({ ok: true, items: [expect.objectContaining({ id: itemId })] })
    const integrity = await service.sourceIntegrityById(session.id)
    expect(integrity).toMatchObject({ ok: true, items: [expect.objectContaining({ itemId, integrity: 'intact' })] })
    await writeFile(join(root, 'evidence.txt'), 'changed\n', 'utf8')
    // path-exists evidence only binds the path; content changes do not stale it.
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      items: [expect.objectContaining({ itemId, integrity: 'intact' })],
    })
    await rm(join(root, 'evidence.txt'))
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      items: [expect.objectContaining({ itemId, integrity: 'unavailable' })],
    })
    await writeFile(join(root, 'evidence.txt'), 'release-ready evidence\n', 'utf8')

    const digest = await import('node:crypto').then(crypto =>
      `sha256:${crypto.createHash('sha256').update('release-ready evidence\n').digest('hex')}`)
    const fileDigest = await service.runValidators(session.id, [{
      itemId,
      validator: { kind: 'workspace.file-digest', path: 'evidence.txt', expectedDigest: digest },
    }])
    expect(fileDigest).toMatchObject({ ok: true })
    expect(service.view(session).items[0]?.validity).toMatchObject({ state: 'valid', validator: 'workspace.file-digest' })
    await writeFile(join(root, 'evidence.txt'), 'changed again\n', 'utf8')
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      items: [expect.objectContaining({ itemId, integrity: 'changed' })],
    })

    view = service.view(session)
    await service.edit({
      sessionId: session.id,
      mutationId: 'validators-edit',
      baseRevision: view.revision,
      ops: [{ type: 'item.edit', itemId, text: 'Changed evidence assertion' }],
    })
    expect(service.view(session).items[0]?.validity).toMatchObject({ state: 'stale', previous: 'valid' })

    const traversal = await service.runValidators(session.id, [{
      itemId,
      validator: { kind: 'workspace.path-exists', path: '../outside.txt' },
    }])
    expect(traversal).toMatchObject({ ok: true })
    expect(service.view(session).items[0]?.validity).toMatchObject({ state: 'unknown' })

    const forbidden = await service.runValidators(session.id, [{
      itemId,
      validator: { kind: 'workspace.path-exists', path: 'evidence.txt' },
    }], { kind: 'user' })
    expect(forbidden).toMatchObject({ ok: false, code: 'FORBIDDEN' })

    await writeFile(join(root, 'huge.txt'), Buffer.alloc(1_048_577), 'utf8')
    await service.runValidators(session.id, [{
      itemId,
      validator: {
        kind: 'workspace.file-digest',
        path: 'huge.txt',
        expectedDigest: `sha256:${'0'.repeat(64)}`,
      },
    }])
    expect(service.view(session).items[0]?.validity).toMatchObject({
      state: 'unknown',
      reason: expect.stringMatching(/size limit/i),
    })
  })

  it('flags source integrity truncation when an item carries more than four evidence bindings', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-integrity-trunc-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('integrity-trunc'), {
      meta: { cwd: root, createdAt: 1_700_000_001_066 },
    })
    await waitForReady(service, session)
    const added = await service.edit(addInvariant(session.id, 0, 'integrity-trunc-seed', 'Evidence-heavy item'))
    if (!added.ok) throw new Error('seed failed')
    const itemId = added.ids['integrity-trunc-seed']!
    const evidence = Array.from({ length: 5 }, (_, index) => ({
      kind: 'workspace-file' as const,
      path: `missing-${index}.txt`,
      projectionVersion: 1,
      digest: `sha256:${String(index).padStart(64, '0')}`,
    }))
    const written = await service.edit({
      sessionId: session.id,
      mutationId: 'integrity-trunc-evidence',
      baseRevision: 1,
      ops: [{
        type: 'item.validity.set',
        itemId,
        validity: {
          state: 'unknown',
          validator: 'workspace.path-exists',
          inputDigest: `sha256:${'a'.repeat(64)}`,
          checkedAtRevision: 2,
          reason: 'fixture',
        },
        evidence,
      }],
    }, { kind: 'host' })
    expect(written).toMatchObject({ ok: true })
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({ ok: true, truncated: true })
  })

  it('keeps agent source integrity after proposed prerequisites are accepted', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-agent-source-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('agent-source'), {
      meta: { cwd: root, createdAt: 1_700_000_001_065 },
    })
    await waitForReady(service, session)
    const seed = await service.edit({
      sessionId: session.id,
      mutationId: 'agent-source-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'agent-source-seed', kind: 'deliverable', text: 'Base constraint', order: 0, progress: 'done' } }],
    })
    if (!seed.ok) throw new Error('seed failed')
    const proposed = await service.proposeFromAgent(session, [{
      kind: 'deliverable',
      text: 'Agent dependent',
      requires: [seed.ids['agent-source-seed']!],
    }], 'tool-agent-source')
    expect(proposed).toMatchObject({ ok: true })
    const pending = service.view(session).items.find(item => item.text === 'Agent dependent')
    expect((pending as { proposedRequires?: readonly string[] } | undefined)?.proposedRequires)
    .toHaveLength(1)
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      batches: expect.arrayContaining([expect.objectContaining({ integrity: 'intact' })]),
    })
    expect(service.queryProposalsById(session.id)).toMatchObject({
      ok: true,
      batches: expect.arrayContaining([expect.objectContaining({ sourceIntegrity: 'intact' })]),
    })
    await service.edit({
      sessionId: session.id,
      mutationId: 'agent-source-accept',
      baseRevision: service.view(session).revision,
      ops: [{ type: 'item.accept', itemId: pending!.id }],
    })
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      batches: expect.arrayContaining([expect.objectContaining({ integrity: 'intact' })]),
    })
  })

  it('resolves batch-candidate proposed prerequisites independent of accept order', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-batch-prereq-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('batch-prereq'), {
      meta: { cwd: root, createdAt: 1_700_000_001_063 },
    })
    await waitForReady(service, session)
    const proposed = await service.edit({
      sessionId: session.id,
      mutationId: 'batch-prereq-propose',
      baseRevision: 0,
      ops: [
        { type: 'item.propose', item: { clientRef: 'base', kind: 'deliverable', text: 'Base', order: 0, progress: 'not-started' } },
        {
          type: 'item.propose',
          item: { clientRef: 'dependent', kind: 'deliverable', text: 'Dependent', order: 1, progress: 'not-started', proposedRequires: ['base'] },
        },
      ],
    })
    if (!proposed.ok) throw new Error('batch prerequisite proposal failed')
    const baseId = proposed.ids.base!
    const dependentId = proposed.ids.dependent!
    expect((service.view(session).items.find(item => item.id === dependentId) as
        { proposedRequires?: readonly string[] } | undefined)?.proposedRequires)
      .toEqual([baseId])
    const accepted = await service.edit({
      sessionId: session.id,
      mutationId: 'batch-prereq-accept',
      baseRevision: 1,
      ops: [
        { type: 'item.accept', itemId: dependentId },
        { type: 'item.accept', itemId: baseId },
      ],
    })
    expect(accepted).toMatchObject({ ok: true })
    const dependent = service.view(session).items.find(item => item.id === dependentId)
    expect(dependent !== undefined && 'requires' in dependent ? dependent.requires : undefined).toEqual([baseId])
  })

  it('pages recent changes without treating the next page as stale', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-change-pages-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('change-pages'), {
      meta: { cwd: root, createdAt: 1_700_000_001_067 },
    })
    await waitForReady(service, session)
    await service.edit(addInvariant(session.id, 0, 'change-pages-1', 'First change'))
    await service.edit(addInvariant(session.id, 1, 'change-pages-2', 'Second change'))
    const first = service.queryChangesById(session.id, { limit: 1 })
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.changes).toHaveLength(1)
    expect(first.nextCursor).toBeDefined()
    const second = service.queryChangesById(session.id, { limit: 1, cursor: first.nextCursor! })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.changes).toHaveLength(1)
    expect(second.changes[0]!.revision).toBeGreaterThan(first.changes[0]!.revision)
  })

  it('compacts settled proposal batches before enforcing the batch cap', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-batch-cap-'))
    roots.push(root)
    const ctx = await mount(root, { maxProposalBatches: 2 })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('batch-cap'), {
      meta: { cwd: root, createdAt: 1_700_000_001_068 },
    })
    await waitForReady(service, session)
    const propose = (ref: string, baseRevision: number) => service.edit({
      sessionId: session.id,
      mutationId: `batch-cap-${ref}`,
      baseRevision,
      ops: [{ type: 'item.propose', item: { clientRef: ref, kind: 'invariant', text: ref, order: baseRevision } }],
    })
    const first = await propose('first', 0)
    const second = await propose('second', 1)
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok) return
    const accepted = await service.edit({
      sessionId: session.id,
      mutationId: 'batch-cap-accept',
      baseRevision: 2,
      ops: [{ type: 'item.accept', itemId: first.ids.first! }],
    })
    expect(accepted).toMatchObject({ ok: true })
    const third = await propose('third', 3)
    expect(third).toMatchObject({ ok: true })
    const view = service.view(session)
    expect(view.proposalBatches).toHaveLength(2)
    expect(view.items.find(item => item.text === 'first')?.proposalBatchId).toBeUndefined()
  })

  it('pages objective proposals independently without duplicate rows', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-objective-pages-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('objective-pages'), {
      meta: { cwd: root, createdAt: 1_700_000_001_062 },
    })
    await waitForReady(service, session)
    const ops = Array.from({ length: 70 }, (_, index) => ({
      type: 'objective.propose' as const,
      clientRef: `objective-${index}`,
      text: `Objective ${index}`,
    }))
    const added = await service.edit({
      sessionId: session.id,
      mutationId: 'objective-pages-add',
      baseRevision: 0,
      ops,
    })
    if (!added.ok) throw new Error('objective seed failed')
    const ids = new Set<string>()
    let cursor: string | undefined
    for (let pageCount = 0; pageCount < 4; pageCount += 1) {
      const page = service.queryProposalsById(session.id, {
        limit: 64,
        ...(cursor === undefined ? {} : { objectiveCursor: cursor }),
      })
      expect(page.ok).toBe(true)
      if (!page.ok) throw new Error('objective page failed')
      for (const proposal of page.objectiveProposals) ids.add(proposal.id)
      cursor = page.nextObjectiveCursor
      if (cursor === undefined) break
    }
    expect(ids.size).toBe(70)
  })


  it('returns a canonical Change Set preview digest and rejects a stale preview', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-change-preview-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('change-preview'), {
      meta: { cwd: root, createdAt: 1_700_000_001_050 },
    })
    await waitForReady(service, session)
    const request = {
      sessionId: session.id,
      mutationId: 'change-preview-edit',
      baseRevision: 0,
      ops: [{ type: 'item.add' as const, item: { clientRef: 'p', kind: 'invariant' as const, text: 'Previewed', order: 0 } }],
    }
    const preview = service.previewChangeSet(request)
    expect(preview).toMatchObject({ ok: true, previewDigest: expect.stringMatching(/^sha256:/u) })
    if (!preview.ok) throw new Error('preview failed')
    expect(await service.edit({ ...request, previewDigest: preview.previewDigest }))
      .toMatchObject({ ok: true })
    expect(await service.edit({
      ...request,
      mutationId: 'change-preview-stale',
      baseRevision: 1,
      previewDigest: preview.previewDigest,
    })).toMatchObject({ ok: false, code: 'PREVIEW_MISMATCH' })
    expect(service.view(session).items).toHaveLength(1)
  })

  it('serves bounded summary and item query pages from one revision', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-query-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('query-session'), {
      meta: { cwd: root, createdAt: 1_700_000_001_100 },
    })
    await waitForReady(service, session)
    await service.edit({
      sessionId: session.id,
      mutationId: 'query-edit',
      baseRevision: 0,
      ops: [
        { type: 'item.add', item: { clientRef: 'a', kind: 'invariant', text: 'Alpha', order: 0 } },
        { type: 'item.add', item: { clientRef: 'b', kind: 'deliverable', text: 'Beta', order: 1, progress: 'not-started' } },
        { type: 'item.propose', item: { clientRef: 'c', kind: 'invariant', text: 'Gamma', order: 2 } },
      ],
    })
    const summary = service.summaryById(session.id)
    expect(summary).toMatchObject({
      revision: 1,
      activeItems: 2,
      pendingItems: 1,
      pendingBatches: 1,
    })
    const first = service.queryItemsById(session.id, { limit: 2 })
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error('expected query page')
    expect(first.items).toHaveLength(2)
    expect(first.nextCursor).toBeDefined()
    const second = service.queryItemsById(session.id, { limit: 2, cursor: first.nextCursor })
    expect(second.ok).toBe(true)
    if (second.ok) expect(second.items).toHaveLength(1)
    const manualProposals = service.queryItemsById(session.id, { sourceKind: 'manual' })
    expect(manualProposals.ok).toBe(true)
    if (manualProposals.ok) expect(manualProposals.items.map(item => item.text)).toEqual(['Gamma'])
    const batchId = service.view(session).proposalBatches?.[0]?.id
    const batchItems = service.queryItemsById(session.id, {
      ...(batchId === undefined ? {} : { batchId }),
    })
    expect(batchItems.ok).toBe(true)
    if (batchItems.ok) expect(batchItems.items.map(item => item.text)).toEqual(['Gamma'])
    const proposalPage = service.queryProposalsById(session.id, { sourceKind: 'manual', candidateKind: 'item' })
    expect(proposalPage).toMatchObject({
      ok: true,
      filterDigest: expect.stringMatching(/^sha256:/u),
      batches: [expect.objectContaining({ id: batchId })],
    })
    const deliverables = service.queryItemsById(session.id, { kind: 'deliverable', execution: 'ready' })
    expect(deliverables.ok).toBe(true)
    if (deliverables.ok) expect(deliverables.items.map(item => item.text)).toEqual(['Beta'])
    const changes = service.queryChangesById(session.id, { limit: 1 })
    expect(changes.ok).toBe(true)
    if (changes.ok) {
      expect(changes.changes).toHaveLength(1)
      expect(changes.changes[0]).toMatchObject({ revision: 1, baseRevision: 0 })
      expect(changes.nextCursor).toBeUndefined()
    }
    const filteredChanges = service.queryChangesById(session.id, {
      changeSetId: 'query-edit',
      operationKind: 'item.added',
    })
    expect(filteredChanges.ok).toBe(true)
    if (filteredChanges.ok) {
      expect(filteredChanges.changes).toHaveLength(1)
      expect(filteredChanges.changes[0]?.mutationId).toBe('query-edit')
    }
  })

  it('reopens the same durable record only for the matching Session lifecycle', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-reopen-'))
    roots.push(root)
    const first = await mount(root)
    const firstService = first.charter as CharterService
    const firstSession = first.sessions.create(SessionId('reopen'), {
      meta: { cwd: root, createdAt: 1_700_000_000_001 },
    })
    await waitForReady(firstService, firstSession)
    await firstService.edit(addInvariant(firstSession.id, 0, 'mutation-reopen', 'Keep this after restart'))
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const second = await mount(root)
    const secondService = second.charter as CharterService
    const secondSession = second.sessions.create(SessionId('reopen'), {
      meta: { cwd: root, createdAt: 1_700_000_000_001 },
    })
    await waitForReady(secondService, secondSession)
    expect(secondService.view(secondSession)).toMatchObject({
      status: 'ready',
      revision: 1,
    })
    expect(secondService.view(secondSession).promptText).toContain('Keep this after restart')

    const mismatched = second.sessions.create(SessionId('different'), {
      meta: { cwd: root, createdAt: 1_700_000_000_002 },
    })
    await waitForReady(secondService, mismatched)
    expect(secondService.view(mismatched).status).toBe('ready')
  })

  it('keeps charter text in user-role context and rebuilds it from the record', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-prompt-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('prompt'), {
      meta: { cwd: root, createdAt: 1_700_000_000_020 },
    })
    await waitForReady(service, session)
    const agent = { id: session.id, session } as Agent
    const assemble = async (): Promise<Awaited<ReturnType<Context['systemPrompt']['assemble']>>> =>
      ctx.systemPrompt.assemble({ agent, scope: agent as never })

    const empty = await assemble()
    expect(renderContextSnapshot(empty)).toBe('')

    await service.edit({
      sessionId: session.id,
      mutationId: 'prompt-mutation-1',
      baseRevision: 0,
      ops: [
        { type: 'objective.initialize', text: 'Ship a stable public API' },
        { type: 'item.add', item: { clientRef: 'prompt-invariant', kind: 'invariant', text: 'Keep the public API stable', order: 1 } },
      ],
    })
    const first = await assemble()
    expect(first.contexts.find(context => context.name === 'charter:standing')?.text)
      .toContain('Keep the public API stable')
    expect(renderContextSnapshot(first)).toContain('Keep the public API stable')
    expect(renderContextSnapshot(first).match(/Keep the public API stable/gu)).toHaveLength(1)
    expect(renderPrompt(first)).not.toContain('Keep the public API stable')
    expect(first.sections.some(section => section.text.includes('Keep the public API stable'))).toBe(false)

    await service.edit({
      sessionId: session.id,
      mutationId: 'prompt-mutation-2',
      baseRevision: 1,
      ops: [{ type: 'objective.redirect', text: 'Document the public API before release', reason: 'Scope expanded' }],
    })
    const second = await assemble()
    expect(renderContextSnapshot(second)).toContain('Document the public API before release')
    expect(renderContextSnapshot(second)).not.toContain('Ship a stable public API')
    expect(renderPrompt(second)).not.toContain('Document the public API before release')

    // Reassembling with no new commit must produce exactly the same bytes.
    let bytes: string | undefined
    for (let index = 0; index < 20; index += 1) {
      const assembly = await assemble()
      const snapshot = renderContextSnapshot(assembly)
      if (bytes === undefined) bytes = snapshot
      else expect(snapshot).toBe(bytes)
    }
  })

  it('survives prompt-variable-looking user text on every supported DSH version', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-interpolation-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('interpolation'), {
      meta: { cwd: root, createdAt: 1_700_000_000_070 },
    })
    await waitForReady(service, session)
    await service.edit(addInvariant(
      session.id,
      0,
      'interpolation-1',
      'Mention {{name}} and {{unknown}} literally in the docs',
    ))

    const agent = { id: session.id, session } as Agent
    const assembly = await ctx.systemPrompt.assemble({ agent, scope: agent as never })
    const snapshot = renderContextSnapshot(assembly)
    expect(snapshot).toContain('Mention')
    expect(snapshot).not.toContain('{{name}}')
    expect(snapshot).toContain('\\u007b{name}')
    const charterPayload = snapshot.slice(snapshot.indexOf('{"objective"'))
    expect(JSON.parse(charterPayload).invariants)
      .toEqual(['Mention {{name}} and {{unknown}} literally in the docs'])
  })

  it('replays an idempotent mutation and rejects reuse or a stale base', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-idempotency-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('idempotency'), {
      meta: { cwd: root, createdAt: 1_700_000_000_030 },
    })
    await waitForReady(service, session)

    const request = addInvariant(session.id, 0, 'idempotent-1', 'Run the full test suite')
    const first = await service.edit(request)
    expect(first).toMatchObject({ ok: true, replayed: false, committedRevision: 1 })
    if (!first.ok) throw new Error('unreachable')
    const replay = await service.edit(request)
    expect(replay).toMatchObject({ ok: true, replayed: true, committedRevision: 1 })
    if (!replay.ok) throw new Error('unreachable')
    expect(replay.ids).toEqual(first.ids)

    const reused = await service.edit({
      ...request,
      ops: [{
        type: 'item.add',
        item: { clientRef: 'idempotent-1', kind: 'invariant', text: 'Different content', order: 0 },
      }],
    })
    expect(reused).toMatchObject({ ok: false, code: 'MUTATION_ID_REUSED' })

    const stale = await service.edit(addInvariant(session.id, 0, 'stale-1', 'Stale write'))
    expect(stale).toMatchObject({ ok: false, code: 'REVISION_CONFLICT', currentRevision: 1 })
    expect(service.view(session).revision).toBe(1)
  })

  it('forks a child charter once and isolates later parent edits', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-fork-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const parentId = SessionId('fork-parent')
    const parent = ctx.sessions.create(parentId, {
      meta: { cwd: root, createdAt: 1_700_000_000_040 },
    })
    await waitForReady(service, parent)
    await service.edit({
      sessionId: parent.id,
      mutationId: 'fork-parent-mutation',
      baseRevision: 0,
      ops: [
        { type: 'objective.initialize', text: 'Ship the release' },
        { type: 'item.add', item: { clientRef: 'constraint', kind: 'invariant', text: 'Do not edit migrations', order: 1 } },
        { type: 'item.add', item: { clientRef: 'deliverable', kind: 'deliverable', text: 'Release notes', order: 2, progress: 'in-progress' } },
      ],
    })
    const parentView = service.view(parent)
    expect(parentView.status).toBe('ready')

    const child = ctx.sessions.create(SessionId('fork-child'), {
      meta: { cwd: root, createdAt: 1_700_000_000_041, parentSession: parentId },
    })
    await waitForReady(service, child)
    const childView = service.view(child)
    expect(childView).toMatchObject({ status: 'ready', revision: 1 })
    expect(childView.promptText).toBe(parentView.promptText)
    expect(childView.items.map(item => item.id)).not.toEqual(parentView.items.map(item => item.id))
    expect(childView.items.every(item => item.origin === 'fork')).toBe(true)

    await service.edit(addInvariant(parent.id, 1, 'fork-parent-late', 'Parent-only constraint'))
    expect(service.view(parent).revision).toBe(2)
    expect(service.view(parent).promptText).toContain('Parent-only constraint')
    expect(service.view(child).revision).toBe(1)
    expect(service.view(child).promptText).not.toContain('Parent-only constraint')
  })

  it('refuses a record from another Session lifecycle', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-lifecycle-'))
    roots.push(root)
    const first = await mount(root)
    const firstService = first.charter as CharterService
    const firstSession = first.sessions.create(SessionId('lifecycle'), {
      meta: { cwd: root, createdAt: 1_700_000_000_050 },
    })
    await waitForReady(firstService, firstSession)
    await firstService.edit(addInvariant(firstSession.id, 0, 'lifecycle-1', 'Private constraint'))
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const second = await mount(root)
    const secondService = second.charter as CharterService
    const replacement = second.sessions.create(SessionId('lifecycle'), {
      meta: { cwd: root, createdAt: 1_700_000_000_051 },
    })
    await waitForStatus(secondService, replacement, 'unavailable')
    expect(secondService.promptText(replacement)).toBe('')

    const agent = { id: replacement.id, session: replacement } as Agent
    const assembly = await second.systemPrompt.assemble({ agent, scope: agent as never })
    expect(renderContextSnapshot(assembly)).not.toContain('Private constraint')
    expect(await secondService.edit(addInvariant(replacement.id, 1, 'lifecycle-2', 'Overwrite attempt')))
      .toMatchObject({ ok: false })
    expect(await secondService.edit(addInvariant(replacement.id, 0, 'lifecycle-2', 'Overwrite attempt')))
      .toMatchObject({ ok: false, code: 'UNAVAILABLE' })
  })

  it('rejects an over-quota edit without publishing a new revision', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-quota-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('quota'), {
      meta: { cwd: root, createdAt: 1_700_000_000_080 },
    })
    await waitForReady(service, session)
    await service.edit(addInvariant(session.id, 0, 'quota-1', 'Existing constraint'))
    await new Promise(resolve => setTimeout(resolve, 20))

    let published = 0
    const unsubscribe = service.subscribe(session.id, () => { published += 1 })
    const rejected = await service.edit(addInvariant(
      session.id,
      1,
      'quota-2',
      'x'.repeat(4_096),
    ))
    unsubscribe()
    expect(rejected).toMatchObject({ ok: false, code: 'QUOTA_EXCEEDED' })
    expect(published).toBe(0)
    expect(service.view(session).revision).toBe(1)
    expect(service.view(session).promptText).toContain('Existing constraint')
    expect(service.view(session).promptText).not.toContain('xxxx')
  })

  it('serves charter_read with a bounded standing view and opt-in inactive items', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-tool-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('tool'), {
      meta: { cwd: root, createdAt: 1_700_000_000_060 },
    })
    await waitForReady(service, session)
    const added = await service.edit({
      sessionId: session.id,
      mutationId: 'tool-add',
      baseRevision: 0,
      ops: [
        { type: 'item.add', item: { clientRef: 'inv', kind: 'invariant', text: 'Hidden after archive', order: 1 } },
        { type: 'item.add', item: { clientRef: 'del', kind: 'deliverable', text: 'Visible deliverable', order: 2, progress: 'not-started' } },
      ],
    })
    expect(added.ok).toBe(true)
    if (!added.ok) throw new Error('unreachable')
    const invariantId = added.ids.inv
    if (invariantId === undefined) throw new Error('missing minted id')
    await service.edit({
      sessionId: session.id,
      mutationId: 'tool-archive',
      baseRevision: 1,
      ops: [{ type: 'item.archive', itemId: invariantId }],
    })

    const tool = ctx.tools.get('charter_read')
    expect(tool).toBeDefined()
    if (tool === undefined) throw new Error('unreachable')
    const agent = { id: session.id, session } as Agent
    const exec = { agent, signal: new AbortController().signal } as never
    const standing = await tool.execute({ view: 'standing' }, exec) as {
      readonly items: readonly { readonly text: string }[]
    }
    const all = await tool.execute({ view: 'all' }, exec) as {
      readonly items: readonly { readonly text: string }[]
    }
    expect(standing.items.map(item => item.text)).toEqual(['Visible deliverable'])
    expect(all.items.map(item => item.text)).toContain('Hidden after archive')
  })

  it('stores compaction-summary provenance from the apply request', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-compaction-source-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('compaction-source'), {
      meta: { cwd: root, createdAt: 1_700_000_000_063 },
    })
    await waitForReady(service, session)
    const result = await service.edit({
      sessionId: session.id,
      mutationId: 'compaction-source-propose',
      baseRevision: 0,
      ops: [{ type: 'item.propose', item: { clientRef: 'p', kind: 'invariant', text: 'From summary', order: 0 } }],
    }, { kind: 'user' }, { kind: 'compaction-summary', summarySeq: 7, at: 1 })
    expect(result).toMatchObject({ ok: true })
    expect(service.view(session).proposalBatches?.[0]?.source).toEqual({
      kind: 'compaction-summary',
      summarySeq: 7,
      at: 1,
    })
  })

  it('resolves proposed prerequisites when an agent proposal is accepted', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-proposed-requires-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('proposed-requires'), {
      meta: { cwd: root, createdAt: 1_700_000_000_064 },
    })
    await waitForReady(service, session)
    const seed = await service.edit({
      sessionId: session.id,
      mutationId: 'proposed-requires-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'a', kind: 'deliverable', text: 'Build', order: 0, progress: 'done' } }],
    })
    if (!seed.ok) throw new Error('seed failed')
    const proposal = await service.proposeFromAgent(session, [{
      kind: 'deliverable',
      text: 'Release',
      requires: [seed.ids.a!],
    }], 'tool-proposed-requires')
    expect(proposal.ok).toBe(true)
    const pending = service.view(session).items.find(item => item.text === 'Release')
    expect(pending).toMatchObject({ review: 'pending', proposedRequires: [seed.ids.a] })
    expect(pending !== undefined && 'requires' in pending ? pending.requires : undefined).toBeUndefined()
    await service.edit({
      sessionId: session.id,
      mutationId: 'proposed-requires-accept',
      baseRevision: service.view(session).revision,
      ops: [{ type: 'item.accept', itemId: pending!.id }],
    })
    expect(service.view(session).items.find(item => item.text === 'Release')).toMatchObject({
      review: 'accepted',
      requires: [seed.ids.a],
    })
  })

  it('lets the model address a prerequisite it discovered through charter_read', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-discovered-requires-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('discovered-requires'), {
      meta: { cwd: root, createdAt: 1_700_000_000_070 },
    })
    await waitForReady(service, session)
    const seed = await service.edit({
      sessionId: session.id,
      mutationId: 'discovered-requires-seed',
      baseRevision: 0,
      ops: [
        { type: 'item.add', item: { clientRef: 'rule', kind: 'invariant', text: 'No secrets', order: 0 } },
        { type: 'item.add', item: { clientRef: 'a', kind: 'deliverable', text: 'Build', order: 1, progress: 'done' } },
      ],
    })
    if (!seed.ok) throw new Error('seed failed')

    // The standing read is the model's whole view of the identifier space: the
    // injected prompt carries no ids, so a prerequisite that cannot be named
    // here could never be proposed and no first dependency could ever exist.
    const standing = service.readForModel(session, 'standing')
    const discovered = standing.items.find(item => item.text === 'Build')?.id
    expect(discovered).toBe(seed.ids.a)
    // An invariant can never be a prerequisite, so it stays id-free to keep the
    // bounded standing envelope as small as possible.
    expect(standing.items.find(item => item.text === 'No secrets')).not.toHaveProperty('id')

    const proposal = await service.proposeFromAgent(session, [{
      kind: 'deliverable',
      text: 'Release',
      ...(discovered === undefined ? {} : { requires: [discovered] }),
    }], 'tool-discovered-requires')
    expect(proposal.ok).toBe(true)
    const pending = service.view(session).items.find(item => item.text === 'Release')
    expect(pending).toMatchObject({ review: 'pending', proposedRequires: [seed.ids.a] })
    await service.edit({
      sessionId: session.id,
      mutationId: 'discovered-requires-accept',
      baseRevision: service.view(session).revision,
      ops: [{ type: 'item.accept', itemId: pending!.id }],
    })
    expect(service.view(session).items.find(item => item.text === 'Release')).toMatchObject({
      review: 'accepted',
      requires: [seed.ids.a],
    })

    // A "D1" display key is a label, not a reference. The rejection must stay
    // explicit and create nothing, exactly as the tool description promises.
    const byDisplayKey = await service.proposeFromAgent(session, [{
      kind: 'deliverable',
      text: 'Deploy',
      requires: ['D1'],
    }], 'tool-display-key-requires')
    expect(byDisplayKey.ok).toBe(false)
    expect(byDisplayKey.message).toMatch(/current active deliverables/u)
    expect(service.view(session).items.some(item => item.text === 'Deploy')).toBe(false)
  })

  it('keeps the standing envelope within its cap while exposing deliverable ids', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-standing-envelope-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('standing-envelope'), {
      meta: { cwd: root, createdAt: 1_700_000_000_080 },
    })
    await waitForReady(service, session)
    const ops = Array.from({ length: 64 }, (_, index) => ({
      type: 'item.add' as const,
      item: {
        clientRef: `envelope-${index}`,
        kind: 'deliverable' as const,
        text: `Deliverable ${index} with a realistically long description of the work involved`,
        order: index,
        progress: 'not-started' as const,
      },
    }))
    const result = await service.edit({
      sessionId: session.id,
      mutationId: 'standing-envelope-add',
      baseRevision: 0,
      ops,
    })
    expect(result).toMatchObject({ ok: true })
    const standing = service.readForModel(session, 'standing')
    expect(standing.items).toHaveLength(64)
    expect(standing.items.every(item => typeof item.id === 'string' && item.id.startsWith('item-'))).toBe(true)
    // Worst case for the id cost: the item cap is already reached, so the whole
    // envelope must still fit the hard 32 KiB tool budget.
    expect(Buffer.byteLength(JSON.stringify(standing), 'utf8')).toBeLessThanOrEqual(32 * 1_024)
  })

  it('keeps a bounded cache of recent archives and reads one back', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-archive-cache-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('archive-cache'), {
      meta: { cwd: root, createdAt: 1_700_000_001_200 },
    })
    await waitForReady(service, session)
    for (let index = 0; index < 7; index += 1) {
      const request = addInvariant(session.id, service.view(session).revision, `archive-edit-${index}`, `Cached invariant ${index}`)
      await expect(service.edit(request)).resolves.toMatchObject({ ok: true })
    }
    let listed = service.listArchives(session.id, { kind: 'owner' })
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (listed.ok && listed.archives.length === 5 && listed.archives[0]?.revision === 7) break
      await new Promise(resolve => setTimeout(resolve, 5))
      listed = service.listArchives(session.id, { kind: 'owner' })
    }
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.archives).toHaveLength(5)
    expect(listed.archives.map(entry => entry.revision)).toEqual([7, 6, 5, 4, 3])
    const latest = service.readArchive(session.id, listed.archives[0]!.key, { kind: 'owner' })
    expect(latest).toMatchObject({ ok: true, archive: { source: { revision: 7, sessionId: 'archive-cache' } } })
    expect(service.listArchives(session.id, { kind: 'user' })).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(service.readArchive(session.id, listed.archives[0]!.key, { kind: 'user' }))
      .toMatchObject({ ok: false, code: 'FORBIDDEN' })
  })

  it('keeps the profile-wide archive cache bounded across Sessions', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-archive-global-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const sessions = []
    for (let index = 0; index < 6; index += 1) {
      const session = ctx.sessions.create(SessionId(`archive-global-${index}`), {
        meta: { cwd: root, createdAt: 1_700_000_001_300 + index },
      })
      await waitForReady(service, session)
      for (let edit = 0; edit < 4; edit += 1) {
        const request = addInvariant(
          session.id,
          service.view(session).revision,
          `archive-global-${index}-${edit}`,
          `Global invariant ${index}-${edit}`,
        )
        await expect(service.edit(request)).resolves.toMatchObject({ ok: true })
      }
      sessions.push(session)
    }
    let total = 0
    let stable = 0
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const next = sessions.reduce((sum, session) => {
        const listed = service.listArchives(session.id, { kind: 'owner' })
        return sum + (listed.ok ? listed.archives.length : 0)
      }, 0)
      stable = next === total && next === 25 ? stable + 1 : 0
      total = next
      if (stable >= 3) break
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    expect(total).toBe(25)
  })

  it('proposes a selected message range with the chosen kind', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-message-range-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('message-range'), {
      meta: { cwd: root, createdAt: 1_700_000_001_064 },
    })
    await waitForReady(service, session)
    const append = session as unknown as {
      append(type: string, data: unknown, opts?: unknown): unknown
    }
    append.append('user/message', {
      id: 'message-range-1',
      role: 'user',
      content: [{ type: 'text', text: 'First message' }],
      source: { kind: 'user' },
    }, { surfaceOp: 'append' })
    append.append('user/message', {
      id: 'message-range-2',
      role: 'user',
      content: [{ type: 'text', text: 'Second message body' }],
      source: { kind: 'user' },
    }, { surfaceOp: 'append' })
    append.append('user/message', {
      id: 'message-range-3',
      role: 'user',
      content: [{ type: 'text', text: '  padded message  ' }],
      source: { kind: 'user' },
    }, { surfaceOp: 'append' })
    const candidates = service.messageCandidates(session.id)
    expect(candidates.ok).toBe(true)
    if (!candidates.ok) return
    const second = candidates.messages.at(-2)!
    const proposed = await service.proposeFromMessage(session, {
      seq: second.seq,
      kind: 'deliverable',
      start: 0,
      end: 6,
    })
    expect(proposed).toMatchObject({ ok: true })
    const item = service.view(session).items[0]!
    expect(item).toMatchObject({ kind: 'deliverable', text: 'Second', review: 'pending', origin: 'user' })
    expect(service.view(session).proposalBatches?.[0]?.source).toMatchObject({
      kind: 'message',
      seqs: [second.seq],
      selection: { start: 0, end: 6 },
    })
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      batches: [expect.objectContaining({ integrity: 'intact' })],
    })
    const third = candidates.messages.at(-1)!
    const edited = await service.proposeFromMessage(session, {
      seq: third.seq,
      kind: 'invariant',
      text: 'Edited message proposal',
    })
    expect(edited).toMatchObject({ ok: true })
    expect(service.view(session).items.find(item => item.text === 'Edited message proposal')).toMatchObject({
      kind: 'invariant',
      review: 'pending',
    })
    expect(service.view(session).proposalBatches?.some(batch => batch.source.kind === 'manual')).toBe(true)
    expect(service.queryProposalsById(session.id)).toMatchObject({
      ok: true,
      batches: expect.arrayContaining([expect.objectContaining({ sourceIntegrity: 'intact' })]),
    })
    const padded = candidates.messages.at(-1)!
    const paddedProposal = await service.proposeFromMessage(session, {
      seq: padded.seq,
      kind: 'invariant',
    })
    expect(paddedProposal).toMatchObject({ ok: true })
    expect(service.view(session).items.find(item => item.text === 'padded message')).toBeDefined()
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      batches: expect.arrayContaining([expect.objectContaining({ integrity: 'intact' })]),
    })
  })

  it('saves the latest real user message as a pending message proposal', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-message-proposal-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('message-proposal'), {
      meta: { cwd: root, createdAt: 1_700_000_000_065 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown, opts?: unknown): unknown }
    append.append('user/message', {
      id: 'message-1',
      role: 'user',
      content: [{ type: 'text', text: 'Turn this message into a constraint' }],
      source: { kind: 'user' },
    }, { surfaceOp: 'append' })
    const result = await service.proposeFromLatestMessage(session)
    expect(result).toMatchObject({ ok: true })
    const view = service.view(session)
    expect(view.items[0]).toMatchObject({
      text: 'Turn this message into a constraint',
      review: 'pending',
      origin: 'user',
    })
    expect(view.proposalBatches?.[0]?.source).toMatchObject({
      kind: 'message',
      role: 'user',
      digest: expect.stringMatching(/^sha256:/u),
    })
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      batches: [expect.objectContaining({ integrity: 'intact' })],
    })
  })

  it('allocates agent proposal order above every live row', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-propose-order-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('propose-order'), {
      meta: { cwd: root, createdAt: 1_700_000_000_062 },
    })
    await waitForReady(service, session)
    await service.edit({
      sessionId: session.id,
      mutationId: 'propose-order-seed',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'seed', kind: 'invariant', text: 'Seed', order: 40 } }],
    })
    const result = await service.proposeFromAgent(session, [{ kind: 'invariant', text: 'Later' }], 'tool-call-order')
    expect(result.ok).toBe(true)
    expect(service.view(session).items.find(item => item.text === 'Later')?.order).toBe(41)
  })

  it('creates pending-only agent proposals through charter_propose', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-propose-tool-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('propose-tool'), {
      meta: { cwd: root, createdAt: 1_700_000_000_061 },
    })
    await waitForReady(service, session)
    const tool = ctx.tools.get('charter_propose')
    expect(tool).toBeDefined()
    if (tool === undefined) throw new Error('unreachable')
    const agent = { id: session.id, session } as Agent
    const exec = { agent, callId: 'tool-call-1', signal: new AbortController().signal } as never
    const result = await tool.execute({ items: [
      { kind: 'invariant', text: 'Agent proposal' },
      { kind: 'deliverable', text: 'Agent deliverable' },
    ] }, exec) as { readonly ok: boolean }
    expect(result.ok).toBe(true)
    const view = service.view(session)
    expect(view.items.every(item => item.review === 'pending')).toBe(true)
    expect(view.promptText).toBe('')
    expect(view.proposalBatches?.[0]?.source).toEqual({
      kind: 'agent-tool',
      toolCallId: 'tool-call-1',
      projectionVersion: 1,
      at: expect.any(Number),
      digest: expect.stringMatching(/^sha256:/u),
    })
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      batches: [expect.objectContaining({ integrity: 'intact' })],
    })
    const replayed = await tool.execute({ items: [
      { kind: 'invariant', text: 'Agent proposal' },
      { kind: 'deliverable', text: 'Agent deliverable' },
    ] }, exec) as { readonly ok: boolean }
    expect(replayed.ok).toBe(true)
    expect(service.view(session).items).toHaveLength(2)
    const overflow = await tool.execute({
      items: Array.from({ length: 17 }, (_, index) => ({ kind: 'invariant', text: `Overflow ${index}` })),
    }, exec) as { readonly ok: boolean }
    expect(overflow.ok).toBe(false)
    expect(service.view(session).items).toHaveLength(2)
  })

  it('bounds the charter_read all debugging view', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-read-all-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('read-all'), {
      meta: { cwd: root, createdAt: 1_700_000_000_800 },
    })
    await waitForReady(service, session)
    const ops = Array.from({ length: 70 }, (_, index) => ({
      type: 'item.add' as const,
      item: {
        clientRef: `read-all-${index}`,
        kind: 'invariant' as const,
        text: `Constraint ${index}`,
        order: index,
      },
    }))
    const result = await service.edit({
      sessionId: session.id,
      baseRevision: 0,
      mutationId: 'read-all-add',
      ops,
    })
    expect(result).toMatchObject({ ok: true })
    const all = service.readForModel(session, 'all')
    expect(all.items).toHaveLength(64)
    expect(all.truncated).toBe(6)
    const firstPage = service.readForModel(session, 'all', { limit: 10 })
    expect(firstPage.items).toHaveLength(10)
    expect(firstPage.nextCursor).toBeDefined()
    const secondPage = service.readForModel(session, 'all', {
      limit: 10,
      ...(firstPage.nextCursor === undefined ? {} : { cursor: firstPage.nextCursor }),
    })
    expect(secondPage.items).toHaveLength(10)
    expect(new Set([...firstPage.items, ...secondPage.items].map(item => item.id)).size).toBe(20)
    await service.edit({
      sessionId: session.id,
      mutationId: 'read-all-next-revision',
      baseRevision: 1,
      ops: [{ type: 'item.add', item: { clientRef: 'new', kind: 'invariant', text: 'New', order: 70 } }],
    })
    expect(() => service.readForModel(session, 'all', {
      limit: 10,
      ...(firstPage.nextCursor === undefined ? {} : { cursor: firstPage.nextCursor }),
    })).toThrow(/cursor|STALE_REVISION/u)
    expect(() => service.readForModel(session, 'standing')).toThrow(/no partial standing view|LIMIT_EXCEEDED/u)
    // The standing projection is compact: no debug-only id/review/lifecycle.
    expect(all.items[0]).toMatchObject({
      origin: 'user',
      order: expect.any(Number),
      createdRevision: 1,
    })
    expect(Buffer.byteLength(JSON.stringify(all), 'utf8')).toBeLessThanOrEqual(32 * 1_024)
  })

  it('omits an oversized objective from the all view instead of exceeding its envelope', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-all-objective-'))
    roots.push(root)
    const ctx = await mount(root, { maxObjectiveBytes: 40_000, maxPromptBytes: 60_000 })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('all-objective'), {
      meta: { cwd: root, createdAt: 1_700_000_000_900 },
    })
    await waitForReady(service, session)
    const text = 'x'.repeat(39_000)
    const result = await service.edit({
      sessionId: session.id,
      mutationId: 'all-objective-set',
      baseRevision: 0,
      ops: [{ type: 'objective.initialize', text }],
    })
    expect(result).toMatchObject({ ok: true })
    const all = service.readForModel(session, 'all')
    expect(all).toMatchObject({ objective: null, objectiveTruncated: true })
    expect(Buffer.byteLength(JSON.stringify(all), 'utf8')).toBeLessThanOrEqual(32 * 1_024)
    // Standing never returns a partial working set; it fails explicitly instead.
    expect(() => service.readForModel(session, 'standing')).toThrow(/no partial standing view|LIMIT_EXCEEDED/u)
  })

  it('bounds the all view by the final tool envelope, not item JSON alone', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-read-envelope-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('read-envelope'), {
      meta: { cwd: root, createdAt: 1_700_000_000_810 },
    })
    await waitForReady(service, session)
    let revision = 0
    for (let index = 0; index < 30; index += 1) {
      const added = await service.edit({
        sessionId: session.id,
        mutationId: `envelope-add-${index}`,
        baseRevision: revision,
        ops: [{
          type: 'item.add',
          item: {
            clientRef: `envelope-${index}`,
            kind: 'invariant',
            text: `${index} ${'x'.repeat(900)}`,
            order: index,
          },
        }],
      })
      if (!added.ok) throw new Error(`add failed: ${added.code}`)
      revision += 1
      const archived = await service.edit({
        sessionId: session.id,
        mutationId: `envelope-archive-${index}`,
        baseRevision: revision,
        ops: [{ type: 'item.archive', itemId: added.ids[`envelope-${index}`]! }],
      })
      if (!archived.ok) throw new Error(`archive failed: ${archived.code}`)
      revision += 1
    }
    const all = service.readForModel(session, 'all')
    expect(all.truncated).toBeGreaterThan(0)
    expect(Buffer.byteLength(JSON.stringify(all), 'utf8')).toBeLessThanOrEqual(32 * 1_024)
  })

  it('allows stepwise shrinking of an over-budget objective and item', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-step-shrink-'))
    roots.push(root)
    const first = await mount(root)
    const firstService = first.charter as CharterService
    const sessionId = SessionId('step-shrink')
    const session = first.sessions.create(sessionId, {
      meta: { cwd: root, createdAt: 1_700_000_000_930 },
    })
    await waitForReady(firstService, session)
    const added = await firstService.edit(addInvariant(session.id, 0, 'shrink-item', 'abcdefghijklmnopqrst'))
    if (!added.ok) throw new Error('add failed')
    const objective = await firstService.edit({
      sessionId: session.id,
      mutationId: 'shrink-objective',
      baseRevision: 1,
      ops: [{ type: 'objective.initialize', text: 'abcdefghijklmnopqrst' }],
    })
    if (!objective.ok) throw new Error('objective failed')
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const second = await mount(root, { maxObjectiveBytes: 4, maxItemBytes: 4 })
    const secondService = second.charter as CharterService
    const again = second.sessions.create(sessionId, {
      meta: { cwd: root, createdAt: 1_700_000_000_930 },
    })
    await waitForReady(secondService, again)
    expect(secondService.view(again).overBudget).toBe(true)

    const shortenedObjective = await secondService.edit({
      sessionId: again.id,
      mutationId: 'shrink-objective-step',
      baseRevision: 2,
      ops: [{ type: 'objective.redirect', text: '1234' }],
    })
    expect(shortenedObjective).toMatchObject({ ok: true })
    const shortenedItem = await secondService.edit({
      sessionId: again.id,
      mutationId: 'shrink-item-step',
      baseRevision: 3,
      ops: [{ type: 'item.edit', itemId: added.ids['shrink-item']!, text: '5678' }],
    })
    expect(shortenedItem).toMatchObject({ ok: true })
    expect(secondService.view(again).overBudget).toBe(false)
  })

  it('closes an open watch when its Session is disposed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-watch-close-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('watch-close'), {
      meta: { cwd: root, createdAt: 1_700_000_000_800 },
    })
    await waitForReady(service, session)
    const controller = new AbortController()
    const iterator = watchCharter({
      read: () => service.view(session),
      subscribe: listener => service.subscribe(session.id, listener),
    }, controller.signal)
    await iterator.next()
    // This is the path the `session/disposed` listener invokes; a live watch
    // must be woken instead of remaining on the queue forever.
    ;(service as unknown as { closeListeners: (id: SessionId) => void }).closeListeners(session.id)
    expect(await iterator.next()).toEqual({ done: true, value: undefined })
  })

  it('does not let a closed watch unsubscribe remove a same-id replacement watch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-watch-replace-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('watch-replace'), {
      meta: { cwd: root, createdAt: 1_700_000_000_790 },
    })
    await waitForReady(service, session)
    const oldSeen: string[] = []
    const unsubscribeOld = service.subscribe(session.id, view => { if (view !== null) oldSeen.push(view.status) })
    // Simulate session/disposed closing the old Set before its generator unwinds.
    ;(service as unknown as { closeListeners: (id: SessionId) => void }).closeListeners(session.id)
    const freshSeen: string[] = []
    const unsubscribeFresh = service.subscribe(session.id, view => { if (view !== null) freshSeen.push(view.status) })
    unsubscribeOld()
    ;(service as unknown as { publish: (id: SessionId) => void }).publish(session.id)
    expect(freshSeen).toEqual(['ready'])
    unsubscribeFresh()
    expect(oldSeen).toEqual([])
  })

  it('marks records over the current count limits as over budget', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-count-budget-'))
    roots.push(root)
    const first = await mount(root)
    const service = first.charter as CharterService
    const sessionId = SessionId('count-budget')
    const session = first.sessions.create(sessionId, {
      meta: { cwd: root, createdAt: 1_700_000_000_820 },
    })
    await waitForReady(service, session)
    for (let index = 0; index < 4; index += 1) {
      const baseRevision = index * 2
      const added = await service.edit(addInvariant(session.id, baseRevision, `count-${index}`, `Constraint ${index}`))
      if (!added.ok) throw new Error('add failed')
      const archived = await service.edit({
        sessionId: session.id,
        mutationId: `count-archive-${index}`,
        baseRevision: baseRevision + 1,
        ops: [{ type: 'item.archive', itemId: added.ids[`count-${index}`]! }],
      })
      if (!archived.ok) throw new Error('archive failed')
    }
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)
    const second = await mount(root, { historyLimit: 1, mutationLimit: 1 })
    const secondService = second.charter as CharterService
    const again = second.sessions.create(sessionId, {
      meta: { cwd: root, createdAt: 1_700_000_000_820 },
    })
    await waitForReady(secondService, again)
    expect(secondService.view(again).overBudget).toBe(true)
  })

  it('serves a stored read-only view before a session becomes live in this process', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-stored-view-'))
    roots.push(root)
    const first = await mount(root)
    const firstService = first.charter as CharterService
    const firstSession = first.sessions.create(SessionId('stored'), {
      meta: { cwd: root, createdAt: 1_700_000_000_090 },
    })
    await waitForReady(firstService, firstSession)
    await firstService.edit(addInvariant(firstSession.id, 0, 'stored-1', 'Survives another process'))
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const second = await mount(root)
    const secondService = second.charter as CharterService
    const missing = secondService.viewById(SessionId('not-there'))
    expect(missing).toMatchObject({ status: 'unavailable', revision: 0 })
    expect(missing.message).toContain('not live')

    const stored = secondService.viewById(SessionId('stored'))
    expect(stored).toMatchObject({ status: 'unavailable', revision: 1 })
    expect(stored.items.map(item => item.text)).toEqual(['Survives another process'])
    expect(stored.promptText).toContain('Survives another process')
    expect(stored.message).toContain('read-only')
    const items = secondService.queryItemsById(SessionId('stored'), { limit: 10 })
    expect(items.ok).toBe(true)
    const proposals = secondService.queryProposalsById(SessionId('stored'), { limit: 10 })
    expect(proposals.ok).toBe(true)

    const views: Awaited<ReturnType<CharterService['view']>>[] = []
    const unsubscribe = secondService.subscribe(SessionId('stored'), view => { if (view !== null) views.push(view) })
    const live = second.sessions.create(SessionId('stored'), {
      meta: { cwd: root, createdAt: 1_700_000_000_090 },
    })
    await waitForReady(secondService, live)
    unsubscribe()
    expect(views.at(-1)).toMatchObject({ status: 'ready', revision: 1 })
    expect(views.at(-1)?.promptText).toContain('Survives another process')
  })

  it('rejects a cross-session parent cycle instead of deadlocking initialization', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-parent-cycle-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const a = ctx.sessions.create(SessionId('cycle-a'), {
      meta: { cwd: root, createdAt: 1_700_000_000_020, parentSession: SessionId('cycle-b') },
    })
    const b = ctx.sessions.create(SessionId('cycle-b'), {
      meta: { cwd: root, createdAt: 1_700_000_000_021, parentSession: SessionId('cycle-a') },
    })
    await waitForStatus(service, a, 'unavailable')
    await waitForStatus(service, b, 'unavailable')
    expect(service.view(a).message).toContain('cycle')
    expect(service.view(b).message).toContain('cycle')
  })

  it('publishes the ready frame again after a failed child retry succeeds', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-parent-retry-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const parentId = SessionId('parent-retry')
    const child = ctx.sessions.create(SessionId('child-retry'), {
      meta: { cwd: root, createdAt: 1_700_000_000_010, parentSession: parentId },
    })
    // rc.3: session/created only records intent; the authoritative startup is
    // delivered explicitly here (agent/created in real DSH).
    ctx.emit('agent/created', {
      agent: { id: child.id, session: child } as never,
      source: 'startup',
      signal: new AbortController().signal,
    } as never)
    await waitForStatus(service, child, 'unavailable')

    const published: string[] = []
    const unsubscribe = service.subscribe(child.id, view => { if (view !== null) published.push(view.status) })
    const parent = ctx.sessions.create(parentId, {
      meta: { cwd: root, createdAt: 1_700_000_000_009 },
    })
    ctx.emit('agent/created', {
      agent: { id: parent.id, session: parent } as never,
      source: 'startup',
      signal: new AbortController().signal,
    } as never)
    await waitForReady(service, parent)
    await waitForStatus(service, child, 'ready')
    unsubscribe()
    expect(service.view(child).revision).toBe(1)
    expect(service.view(child).promptText).toBe('')
    expect(published.at(-1)).toBe('ready')
  })

  it('isolates one schema-invalid record from every other Session', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-bad-record-'))
    roots.push(root)
    const first = await mount(root)
    const firstService = first.charter as CharterService
    const badId = SessionId('bad-record')
    const goodId = SessionId('good-record')
    const bad = first.sessions.create(badId, {
      meta: { cwd: root, createdAt: 1_700_000_000_950 },
    })
    const good = first.sessions.create(goodId, {
      meta: { cwd: root, createdAt: 1_700_000_000_951 },
    })
    await waitForReady(firstService, bad)
    await waitForReady(firstService, good)
    await firstService.edit(addInvariant(bad.id, 0, 'bad-1', 'Bad record constraint'))
    await firstService.edit(addInvariant(good.id, 0, 'good-1', 'Good record constraint'))
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const file = join(root, 'storage', 'dsh_charter_v1', 'sessions', `${badId}.json`)
    const stored = JSON.parse(await readFile(file, 'utf8')) as { record: Record<string, unknown> }
    stored.record['unexpectedFutureField'] = 1
    await writeFile(file, JSON.stringify(stored))

    const second = await mount(root)
    const secondService = second.charter as CharterService
    const badAgain = second.sessions.create(badId, {
      meta: { cwd: root, createdAt: 1_700_000_000_950 },
    })
    const goodAgain = second.sessions.create(goodId, {
      meta: { cwd: root, createdAt: 1_700_000_000_951 },
    })
    await waitForReady(secondService, goodAgain)
    await waitForStatus(secondService, badAgain, 'unavailable')
    expect(secondService.view(goodAgain).promptText).toContain('Good record constraint')
    expect(await secondService.edit(addInvariant(goodAgain.id, 1, 'good-2', 'Still editable')))
      .toMatchObject({ ok: true })
    expect(await secondService.edit(addInvariant(badAgain.id, 1, 'bad-2', 'Blocked')))
      .toMatchObject({ ok: false, code: 'UNAVAILABLE' })
    // The invalid document is preserved for diagnosis, not silently replaced.
    const preserved = JSON.parse(await readFile(file, 'utf8')) as { record: Record<string, unknown> }
    expect(preserved.record['unexpectedFutureField']).toBe(1)
  })

  it('rejects a record that becomes schema-invalid while the service is running', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-runtime-invalid-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const bad = ctx.sessions.create(SessionId('runtime-invalid'), {
      meta: { cwd: root, createdAt: 1_700_000_000_990 },
    })
    const good = ctx.sessions.create(SessionId('runtime-good'), {
      meta: { cwd: root, createdAt: 1_700_000_000_991 },
    })
    await waitForReady(service, bad)
    await waitForReady(service, good)
    await service.edit(addInvariant(bad.id, 0, 'runtime-1', 'Will be invalidated'))
    await service.edit(addInvariant(good.id, 0, 'runtime-2', 'Still works'))

    const table = (service as unknown as {
      sessionsTable: {
        get: (id: string) => unknown
        put: (id: string, value: unknown) => Promise<void>
      }
    }).sessionsTable
    const validStored = structuredClone(table.get(bad.id))
    const stored = structuredClone(validStored) as { recordSchemaVersion: number }
    stored.recordSchemaVersion = CHARTER_RECORD_SCHEMA_VERSION + 1
    await table.put(bad.id, stored)

    await waitForStatus(service, bad, 'unavailable')
    expect(service.promptText(bad)).toBe('')
    expect(service.view(good).status).toBe('ready')
    expect(service.view(good).promptText).toContain('Still works')
    expect(await service.edit(addInvariant(bad.id, 1, 'runtime-3', 'Blocked')))
      .toMatchObject({ ok: false, code: 'UNAVAILABLE' })

    // Repairing the raw document is picked up on the next access; no Host
    // restart is needed and the Session becomes editable again.
    await table.put(bad.id, validStored)
    expect(service.view(bad).status).toBe('ready')
    expect(service.promptText(bad)).toContain('Will be invalidated')
    expect(await service.edit(addInvariant(bad.id, 1, 'runtime-repair', 'Recovered')))
      .toMatchObject({ ok: true })
    expect(service.view(bad).promptText).toContain('Recovered')
  })

  it('treats lowered budgets as over-budget state instead of corruption and lets edits shrink it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-over-budget-'))
    roots.push(root)
    const first = await mount(root)
    const firstService = first.charter as CharterService
    const sessionId = SessionId('over-budget')
    const session = first.sessions.create(sessionId, {
      meta: { cwd: root, createdAt: 1_700_000_000_970 },
    })
    await waitForReady(firstService, session)
    const ops = Array.from({ length: 6 }, (_, index) => ({
      type: 'item.add' as const,
      item: {
        clientRef: `over-${index}`,
        kind: 'invariant' as const,
        text: `Constraint ${index} ${'x'.repeat(120)}`,
        order: index,
      },
    }))
    expect(await firstService.edit({
      sessionId: session.id,
      mutationId: 'over-budget-add',
      baseRevision: 0,
      ops,
    })).toMatchObject({ ok: true })
    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const second = await mount(root, { maxPromptBytes: 300 })
    const secondService = second.charter as CharterService
    const again = second.sessions.create(sessionId, {
      meta: { cwd: root, createdAt: 1_700_000_000_970 },
    })
    await waitForReady(secondService, again)
    const overView = secondService.view(again)
    expect(overView.status).toBe('ready')
    expect(overView.overBudget).toBe(true)
    expect(secondService.promptText(again)).toBe('')

    // Adding content is rejected while the record is over budget.
    expect(await secondService.edit(addInvariant(again.id, 1, 'grow', 'New constraint')))
      .toMatchObject({ ok: false, code: 'QUOTA_EXCEEDED' })

    // Removing content is admitted because the prompt only shrinks.
    const archived = await secondService.edit({
      sessionId: again.id,
      mutationId: 'over-budget-shrink',
      baseRevision: 1,
      ops: overView.items.map(item => ({ type: 'item.archive' as const, itemId: item.id })),
    })
    expect(archived).toMatchObject({ ok: true })
    expect(secondService.view(again).overBudget).toBe(false)
  })

  it('clamps non-viable budget configurations instead of making every edit fail', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-clamp-'))
    roots.push(root)
    const ctx = await mount(root, {
      maxPromptBytes: 1,
      maxRecordBytes: 1,
      maxHistoryBytes: 1,
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('clamped'), {
      meta: { cwd: root, createdAt: 1_700_000_000_980 },
    })
    await waitForReady(service, session)
    const view = service.view(session)
    expect(view.limits.maxPromptBytes).toBeGreaterThan(100)
    expect(view.limits.maxRecordBytes).toBeGreaterThanOrEqual(16 * 1_024)
    expect(await service.edit(addInvariant(session.id, 0, 'clamped-1', 'Works'))
      .then(result => result.ok)).toBe(true)
  })
})

describe('charter bootstrap', () => {
  it('dedupes repeated active item.add applications by source digest', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-bootstrap-active-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('bootstrap-active'), {
      meta: { cwd: root, createdAt: 1_700_000_001_061 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- Active task.\n' }],
      shadowedTokenCount: 1,
    })
    const draft = service.bootstrap(session.id)
    if (!draft.available) throw new Error('bootstrap unavailable')
    const request = {
      sessionId: session.id,
      mutationId: 'bootstrap-active-apply',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{
        type: 'item.add' as const,
        item: { clientRef: 'bootstrap-del-0', kind: 'deliverable' as const, text: 'Active task.', order: 0, progress: 'not-started' as const },
      }],
    }
    expect(await service.applyBootstrap(request)).toMatchObject({ ok: true })
    const repeated = await service.applyBootstrap({ ...request, mutationId: 'bootstrap-active-repeat' })
    expect(repeated).toMatchObject({ ok: true, replayed: true })
    expect(service.view(session).items.filter(item => item.text === 'Active task.')).toHaveLength(1)
    expect(service.view(session).items[0]).toMatchObject({ review: 'accepted' })
    const forged = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-active-forged',
      baseRevision: service.view(session).revision,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{
        type: 'item.add',
        item: { clientRef: 'not-from-extraction', kind: 'invariant', text: 'Forged', order: 2 },
      }],
    })
    expect(forged).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(service.view(session).items.map(item => item.text)).not.toContain('Forged')
  })

  it('returns a review-only draft from the latest compaction summary', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-bootstrap-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('bootstrap'), {
      meta: { cwd: root, createdAt: 1_700_000_000_091 },
    })
    await waitForReady(service, session)
    expect(service.bootstrap(session.id)).toEqual({ available: false, reason: 'no-summary' })

    const append = session as unknown as {
      append(type: string, data: unknown): unknown
    }
    append.append('compaction/summary', {
      summary: [{
        type: 'text',
        text: '## Primary Request and Intent\n- Latest correction: "Keep the tab last."\n## Pending Jobs\n- Verify the tab.\n',
      }],
      shadowedTokenCount: 42,
    })

    const result = service.bootstrap(session.id)
    expect(result.available).toBe(true)
    if (!result.available) return
    expect(result.proposal.objective).toBe('Keep the tab last.')
    expect(result.proposal.invariants).toEqual([])
    expect(result.proposal.deliverables).toEqual(['Verify the tab.'])
    expect(result.proposal.source.shadowedTokens).toBe(42)
    const draftHandle = result.proposal.draftHandle!

    const applied = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-apply-source',
      baseRevision: 0,
      draftHandle,
      ops: [{ type: 'item.propose', item: { clientRef: 'bootstrap-del-0', kind: 'deliverable', text: 'Verify the tab.', order: 0, progress: 'not-started' } }],
    })
    expect(applied).toMatchObject({ ok: true })
    expect(service.view(session).proposalBatches?.[0]?.source).toEqual({
      kind: 'compaction-summary',
      summarySeq: 0,
      at: expect.any(Number),
      sessionId: 'bootstrap',
      projectionVersion: 1,
      digest: expect.stringMatching(/^sha256:/u),
    })
    expect(await service.sourceIntegrityById(session.id)).toMatchObject({
      ok: true,
      batches: [expect.objectContaining({ integrity: 'intact' })],
    })

    const forged = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-forged',
      baseRevision: 1,
      draftHandle,
      ops: [{ type: 'item.propose', item: { clientRef: 'f', kind: 'invariant', text: 'Forged text', order: 1 } }],
    })
    expect(forged).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(service.view(session).items.map(item => item.text)).not.toContain('Forged text')

    const edited = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-edited',
      baseRevision: 1,
      draftHandle,
      ops: [{
        type: 'item.propose',
        item: { clientRef: 'bootstrap-del-0', kind: 'deliverable', text: 'Edited tab check', order: 1, progress: 'not-started', contentModified: false },
      }],
    })
    expect(edited).toMatchObject({ ok: true })
    expect(service.view(session).items.find(item => item.text === 'Edited tab check')).toMatchObject({ contentModified: true })

    const objective = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-objective-propose',
      baseRevision: 2,
      draftHandle,
      ops: [{ type: 'objective.propose', clientRef: 'o', text: 'Forged objective' }],
    })
    expect(objective).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })

    const duplicate = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-edited-duplicate',
      baseRevision: 2,
      draftHandle,
      ops: [{
        type: 'item.propose',
        item: { clientRef: 'bootstrap-del-0', kind: 'deliverable', text: 'Edited tab check', order: 2, progress: 'not-started' },
      }],
    })
    expect(duplicate).toMatchObject({ ok: true, replayed: true })
    expect(service.view(session).items.filter(item => item.text === 'Edited tab check')).toHaveLength(1)

    const staleHandle = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-stale-handle',
      baseRevision: 2,
      draftHandle: 'sha256:stale',
      ops: [{ type: 'item.propose', item: { clientRef: 'bootstrap-del-0', kind: 'deliverable', text: 'Stale', order: 2, progress: 'not-started' } }],
    })
    expect(staleHandle).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })

    const concurrentOps = [{
      type: 'item.propose' as const,
      item: { clientRef: 'bootstrap-del-0', kind: 'deliverable' as const, text: 'Concurrent edit', order: 3, progress: 'not-started' as const },
    }]
    const results = await Promise.all([
      service.applyBootstrap({
        sessionId: session.id,
        mutationId: 'bootstrap-concurrent-a',
        baseRevision: 2,
        draftHandle,
        ops: concurrentOps,
      }),
      service.applyBootstrap({
        sessionId: session.id,
        mutationId: 'bootstrap-concurrent-b',
        baseRevision: 2,
        draftHandle,
        ops: concurrentOps,
      }),
    ])
    expect(results.some(result => result.ok)).toBe(true)
    expect(service.view(session).items.filter(item => item.text === 'Concurrent edit')).toHaveLength(1)

    const modifiedObjective = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'bootstrap-objective-edited',
      baseRevision: 3,
      draftHandle,
      ops: [{ type: 'objective.initialize', text: 'A different objective' }],
    })
    expect(modifiedObjective).toMatchObject({ ok: true })
    expect(service.view(session).objective?.current.text).toBe('A different objective')
  })
})

describe('structured bootstrap draft', () => {
  it('returns folded structured candidates and applies their stable refs', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-structured-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('structured'), {
      meta: { cwd: root, createdAt: 1_700_000_002_000 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- 验证中文草案。\n- 验证中文草案。\n' }],
      shadowedTokenCount: 2,
    })
    const draft = await service.bootstrapDraft(session.id, 'zh')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    expect(draft.proposal.draftLang).toBe('zh')
    expect(draft.proposal.language).toMatchObject({ requested: 'zh', status: 'source' })
    const deliverable = draft.proposal.items.find(item => item.kind === 'deliverable')
    expect(deliverable?.ref).toBe('d-del-0')
    expect(deliverable?.foldCount).toBe(2)
    expect(deliverable?.foldMembers).toHaveLength(1)
    const applied = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'structured-apply',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{
        type: 'item.propose',
        item: {
          clientRef: deliverable!.ref,
          kind: 'deliverable',
          text: deliverable!.text,
          order: 0,
          progress: 'not-started',
        },
      }],
    })
    expect(applied).toMatchObject({ ok: true })
    expect(service.view(session).items.map(item => item.text)).toContain('验证中文草案。')
  })

  it('accepts a user-edited structured objective', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-structured-objective-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('structured-objective'), {
      meta: { cwd: root, createdAt: 1_700_000_002_050 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Primary Request\n- Keep the tab last.\n## Pending Jobs\n- Verify.\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    if (!draft.available) throw new Error('draft unavailable')
    const objective = draft.proposal.items.find(item => item.kind === 'objective')!
    expect(await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'structured-objective-wrong-ref',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{ type: 'objective.initialize', clientRef: 'd-obj-999', text: 'Ship the reviewed release.' }],
    })).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
    const applied = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'structured-objective-edited',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{ type: 'objective.initialize', clientRef: objective.ref, text: 'Ship the reviewed release.' }],
    })
    expect(applied).toMatchObject({ ok: true })
    expect(service.view(session).objective?.current.text).toBe('Ship the reviewed release.')
  })

  it('falls back to source language when no model is available', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-structured-fallback-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('structured-fallback'), {
      meta: { cwd: root, createdAt: 1_700_000_002_100 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- 验证中文草案。\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    expect(draft.proposal.language.status).toBe('unavailable')
    expect(draft.proposal.items[0]?.text).toBe('验证中文草案。')
  })

  it('rejects an oversized candidate until it is edited', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-structured-oversized-'))
    roots.push(root)
    const ctx = await mount(root, { maxItemBytes: 24 })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('structured-oversized'), {
      meta: { cwd: root, createdAt: 1_700_000_002_200 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: `## Pending Jobs\n- ${'界'.repeat(40)}。\n` }],
    })
    const draft = await service.bootstrapDraft(session.id, 'zh')
    if (!draft.available) throw new Error('draft unavailable')
    const item = draft.proposal.items.find(entry => entry.kind === 'deliverable')!
    expect(item.oversized).toBe(true)
    const request = {
      sessionId: session.id,
      mutationId: 'structured-oversized-apply',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{
        type: 'item.propose' as const,
        item: { clientRef: item.ref, kind: 'deliverable' as const, text: item.text, order: 0, progress: 'not-started' as const },
      }],
    }
    expect(await service.applyBootstrap(request)).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
  })
})

describe('automatic draft language follow', () => {
  it('calibrates a structured draft, attaches provenance evidence, and applies c-* refs atomically', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-'))
    roots.push(root)
    const ctx = await mount(root, {
      languageFollow: false,
      calibration: {
        enabled: true,
        consentVersion: 2,
        targetLanguage: 'auto',
        maxInputBytes: 24_576,
        maxOutputTokens: 2_048,
        maxCandidates: 12,
        timeoutMs: 30_000,
      },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('calibration-success'), {
      meta: { cwd: root, createdAt: 1_700_000_003_200 },
    })
    await waitForReady(service, session)
    const fakeAgent = {
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent
    await ctx.agents.register(fakeAgent)
    const llm = {
      async *stream(options: { messages?: readonly { content?: readonly { text?: string }[] }[] }) {
        const prompt = options.messages?.[0]?.content?.[0]?.text ?? ''
        const merged = /^- (d-inv-\d+)/mu.exec(prompt)?.[1]
          ?? /^- (d-(?:del)-\d+)/mu.exec(prompt)?.[1]
        const output = JSON.stringify([{
          kind: 'invariant',
          text: 'Calibrated invariant.',
          uncertain: false,
          ...(merged === undefined ? {} : { mergedFrom: [merged] }),
        }])
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: output }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    ctx.provide('llm', llm as never)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Must keep the API stable.\n- Do not break clients.\n## Pending Jobs\n- Run the full check.\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    expect(service.calibrationStatus(session.id).status).toBe('available')
    const run = await service.calibrateBootstrap({
      sessionId: session.id,
      draftHandle: draft.proposal.draftHandle!,
      locale: 'en',
      consentVersion: 2,
      awaitCalibration: true,
    })
    expect(run.pending).toBe(false)
    expect(run.candidates[0]).toMatchObject({
      ref: 'c-0',
      kind: 'invariant',
      text: 'Calibrated invariant.',
    })
    expect(run.candidates[0]?.mergedFrom?.[0]?.ref).toMatch(/^d-/u)
    const applied = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'calibration-apply',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      calibrationRunId: run.runId,
      ops: [{
        type: 'item.add',
        item: {
          clientRef: 'c-0',
          kind: 'invariant',
          text: 'Calibrated invariant.',
          order: 0,
        },
      }],
    })
    expect(applied).toMatchObject({ ok: true })
    const appliedItem = service.view(session).items.find(item => item.text === 'Calibrated invariant.')
    expect(appliedItem?.evidence?.[0]).toMatchObject({
      kind: 'compaction-summary',
    })
    expect(appliedItem?.evidence?.[0]?.excerpt?.length).toBeGreaterThan(0)
  })

  it('does not append calibration calls or results to the Session transcript', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-transcript-'))
    roots.push(root)
    const ctx = await mount(root, {
      languageFollow: false,
      calibration: {
        enabled: true,
        consentVersion: 2,
        targetLanguage: 'auto',
        maxInputBytes: 24_576,
        maxOutputTokens: 2_048,
        maxCandidates: 12,
        batchCandidates: 4,
        timeoutMs: 30_000,
      },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('calibration-transcript'), { meta: { cwd: root, createdAt: 1_700_000_003_300 } })
    await waitForReady(service, session)
    await ctx.agents.register({
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{
        type: 'text',
        text: `## Critical Context\n${Array.from({ length: 9 }, (_, index) => `- Must keep constraint ${index}.`).join('\n')}\n`,
      }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    const transcript: string[] = []
    const originalAppend = append.append.bind(append)
    append.append = ((type: string, data: unknown) => {
      transcript.push(type)
      return originalAppend(type, data)
    }) as typeof append.append
    ctx.provide('llm', {
      async *stream(options: { messages?: readonly { content?: readonly { text?: string }[] }[] }) {
        const prompt = options.messages?.[0]?.content?.[0]?.text ?? ''
        const refs = [...prompt.matchAll(/^- (d-[a-z]+-\d+) \[/gmu)].map(match => match[1]!)
        const output = JSON.stringify(refs.map(ref => ({ kind: 'invariant', text: `Calibrated ${ref}.`, mergedFrom: [ref] })))
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    } as never)
    const run = await service.calibrateBootstrap({
      sessionId: session.id,
      draftHandle: draft.proposal.draftHandle!,
      locale: 'en',
      consentVersion: 2,
      awaitCalibration: true,
    })
    expect(run.pending).toBe(false)
    expect(run.candidates.length).toBeGreaterThan(0)
    expect(transcript).toEqual([])
  })

  it('requires an exact objective c-* apply and accepts the calibrated objective when exact', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-objective-'))
    roots.push(root)
    const ctx = await mount(root, {
      languageFollow: false,
      calibration: {
        enabled: true,
        consentVersion: 2,
        targetLanguage: 'auto',
        maxInputBytes: 24_576,
        maxOutputTokens: 2_048,
        maxCandidates: 12,
        timeoutMs: 30_000,
      },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('calibration-objective'), { meta: { cwd: root, createdAt: 1_700_000_003_355 } })
    await waitForReady(service, session)
    await ctx.agents.register({
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent)
    ctx.provide('llm', {
      async *stream() {
        const output = JSON.stringify([{ kind: 'objective', text: 'Calibrated objective' }])
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    } as never)
    ;(session as unknown as { append(type: string, data: unknown): unknown }).append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Objective candidate.\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    const run = await service.calibrateBootstrap({ sessionId: session.id, draftHandle: draft.proposal.draftHandle!, locale: 'en', consentVersion: 2, awaitCalibration: true })
    expect(run.candidates[0]).toMatchObject({ ref: 'c-0', kind: 'objective', text: 'Calibrated objective' })
    const base = {
      sessionId: session.id,
      mutationId: 'calibration-objective-apply',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      calibrationRunId: run.runId,
    }
    expect(await service.applyBootstrap({ ...base, ops: [{ type: 'objective.initialize', clientRef: 'c-999', text: 'Unknown objective' }] }))
      .toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(await service.applyBootstrap({ ...base, ops: [{ type: 'objective.initialize', clientRef: 'c-0', text: 'Edited calibrated objective' }] }))
      .toMatchObject({ ok: true })
    expect(service.view(session).objective?.current.text).toBe('Edited calibrated objective')
  })

  it('coalesces concurrent calibration calls and serves the result from cache', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-cache-'))
    roots.push(root)
    const ctx = await mount(root, {
      languageFollow: false,
      calibration: {
        enabled: true,
        consentVersion: 2,
        targetLanguage: 'auto',
        maxInputBytes: 24_576,
        maxOutputTokens: 2_048,
        maxCandidates: 12,
        timeoutMs: 30_000,
      },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('calibration-cache'), { meta: { cwd: root, createdAt: 1_700_000_003_350 } })
    await waitForReady(service, session)
    await ctx.agents.register({
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent)
    let calls = 0
    ctx.provide('llm', {
      async *stream() {
        calls += 1
        await new Promise(resolve => setTimeout(resolve, 10))
        const output = JSON.stringify([{ kind: 'invariant', text: 'cached calibration' }])
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    } as never)
    ;(session as unknown as { append(type: string, data: unknown): unknown }).append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Cache this.\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    const request = {
      sessionId: session.id,
      draftHandle: draft.proposal.draftHandle!,
      locale: 'en' as const,
      consentVersion: 2,
      awaitCalibration: true,
    }
    const [first, second] = await Promise.all([
      service.calibrateBootstrap(request),
      service.calibrateBootstrap(request),
    ])
    expect(calls).toBe(1)
    expect(first.runId).toBe(second.runId)
    expect(second.joined).toBe(true)
    const third = await service.calibrateBootstrap(request)
    expect(third).toMatchObject({ cached: true, runId: first.runId })
    expect(calls).toBe(1)
    // An apply after the 30-minute run TTL is a definitive expiry, not a silent fallback.
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60_000)
    try {
      const expired = await service.applyBootstrap({
        sessionId: session.id,
        mutationId: 'calibration-expired',
        baseRevision: 0,
        draftHandle: draft.proposal.draftHandle!,
        calibrationRunId: first.runId,
        ops: [{ type: 'item.add', item: { clientRef: 'c-0', kind: 'invariant', text: 'cached calibration', order: 0 } }],
      })
      expect(expired).toMatchObject({ ok: false, code: 'CALIBRATION_RUN_EXPIRED' })
    } finally {
      clock.mockRestore()
    }
  })

  it('rejects an explicit effort outside the adapter-advertised set', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-effort-'))
    roots.push(root)
    const ctx = await mount(root, {
      languageFollow: false,
      calibration: {
        enabled: true,
        consentVersion: 2,
        targetLanguage: 'auto',
        maxInputBytes: 24_576,
        maxOutputTokens: 2_048,
        maxCandidates: 12,
        timeoutMs: 30_000,
      },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('calibration-effort'), { meta: { cwd: root, createdAt: 1_700_000_003_365 } })
    await waitForReady(service, session)
    await ctx.agents.register({
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent)
    ctx.provide('llm', {
      async resolveModelInfo() { return { reasoning: { efforts: [{ id: 'high' }] } } },
      async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } },
    } as never)
    ;(session as unknown as { append(type: string, data: unknown): unknown }).append('compaction/summary', {
      summary: [{ type: 'text', text: '## Critical Context\n- Effort check.\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    await expect(service.calibrateBootstrap({
      sessionId: session.id,
      draftHandle: draft.proposal.draftHandle!,
      locale: 'en',
      effort: 'low',
      consentVersion: 2,
    })).rejects.toMatchObject({ code: 'CALIBRATION_EFFORT_UNSUPPORTED' })
  })

  it('reports unavailable, unconfigured, available, and disabled capability states', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-states-'))
    roots.push(root)
    const enabled = {
      enabled: true,
      consentVersion: 2,
      targetLanguage: 'auto',
      maxInputBytes: 24_576,
      maxOutputTokens: 2_048,
      maxCandidates: 12,
      timeoutMs: 30_000,
    }
    const ctx = await mount(root, { calibration: enabled })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('calibration-states'), { meta: { cwd: root, createdAt: 1_700_000_003_360 } })
    await waitForReady(service, session)
    expect(service.calibrationStatus(session.id).status).toBe('unavailable-host')
    ctx.provide('llm', { async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } } } as never)
    expect(service.calibrationStatus(session.id).status).toBe('unconfigured')
    await ctx.agents.register({
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent)
    expect(service.calibrationStatus(session.id).status).toBe('available')
    const disabledCtx = await mount(root, {})
    const disabled = disabledCtx.charter as CharterService
    const disabledSession = disabledCtx.sessions.create(SessionId('calibration-disabled'), { meta: { cwd: root, createdAt: 1_700_000_003_370 } })
    await waitForReady(disabled, disabledSession)
    disabledCtx.provide('llm', { async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } } } as never)
    expect(disabled.calibrationStatus(disabledSession.id).status).toBe('disabled')
  })

  it('rejects calibration without matching consent and rejects invalid c-* apply gates', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-gates-'))
    roots.push(root)
    const ctx = await mount(root, {
      calibration: {
        enabled: true,
        consentVersion: 0,
        targetLanguage: 'auto',
        maxInputBytes: 24_576,
        maxOutputTokens: 2_048,
        maxCandidates: 12,
        timeoutMs: 30_000,
      },
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('calibration-gates'), {
      meta: { cwd: root, createdAt: 1_700_000_003_300 },
    })
    await waitForReady(service, session)
    ctx.provide('llm', {
      async *stream() { yield { type: 'finish', reason: { kind: 'stop' } } },
    } as never)
    expect(service.calibrationStatus(session.id).status).toBe('consent-required')
    await expect(service.calibrateBootstrap({
      sessionId: session.id,
      draftHandle: 'missing',
      locale: 'en',
      consentVersion: 2,
    })).rejects.toMatchObject({ code: 'CALIBRATION_CONSENT_REQUIRED' })
    const apply = (extra: Record<string, unknown>) => service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'calibration-gate',
      baseRevision: 0,
      draftHandle: 'missing',
      ...extra,
      ops: [{
        type: 'item.add' as const,
        item: { clientRef: 'c-0', kind: 'invariant' as const, text: 'x', order: 0 },
      }],
    } as never)
    expect(await apply({})).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(await apply({ calibrationRunId: 'missing' })).toMatchObject({ ok: false, code: 'CALIBRATION_RUN_EXPIRED' })
    const mixed = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'calibration-mixed',
      baseRevision: 0,
      draftHandle: 'draft',
      ops: [
        { type: 'item.add', item: { clientRef: 'c-0', kind: 'invariant', text: 'x', order: 0 } },
        { type: 'item.add', item: { clientRef: 'd-inv-0', kind: 'invariant', text: 'y', order: 1 } },
      ],
    })
    expect(mixed).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
  })

  it('rejects Host-only evidence on the wire and accepts no evidence field', () => {
    const base = {
      sessionId: 'session-1',
      mutationId: 'm-1',
      baseRevision: 0,
      draftHandle: 'handle-1',
      ops: [{
        type: 'item.add',
        item: {
          clientRef: 'c-0',
          kind: 'invariant',
          text: 'x',
          order: 0,
          evidence: [{ kind: 'compaction-summary', sessionId: 'session-1', seq: 1, projectionVersion: 1, digest: 'sha256:x', excerpt: 'x' }],
        },
      }],
    }
    expect(charterBootstrapApplyRequestSchema.safeParse(base).success).toBe(false)
  })

  it('binds a calibration run to the draft handle that produced it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-calibration-binding-'))
    roots.push(root)
    const ctx = await mount(root, {
      languageFollow: false,
      calibration: {
        enabled: true,
        consentVersion: 2,
        targetLanguage: 'auto',
        maxInputBytes: 24_576,
        maxOutputTokens: 2_048,
        maxCandidates: 12,
        timeoutMs: 30_000,
      },
    })
    const service = ctx.charter as CharterService
    const sessionA = ctx.sessions.create(SessionId('calibration-binding-a'), { meta: { cwd: root, createdAt: 1_700_000_003_400 } })
    const sessionB = ctx.sessions.create(SessionId('calibration-binding-b'), { meta: { cwd: root, createdAt: 1_700_000_003_500 } })
    await waitForReady(service, sessionA)
    await waitForReady(service, sessionB)
    await ctx.agents.register({
      id: sessionA.id,
      session: sessionA,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent)
    ctx.provide('llm', {
      async *stream() {
        const output = JSON.stringify([{ kind: 'invariant', text: 'bound', mergedFrom: [] }])
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    } as never)
    for (const [session, text] of [[sessionA, 'A'], [sessionB, 'B']] as const) {
      ;(session as unknown as { append(type: string, data: unknown): unknown }).append('compaction/summary', {
        summary: [{ type: 'text', text: `## Critical Context\n- ${text}\n` }],
      })
    }
    const draftA = await service.bootstrapDraft(sessionA.id, 'en')
    const draftB = await service.bootstrapDraft(sessionB.id, 'en')
    expect(draftA.available && draftB.available).toBe(true)
    if (!draftA.available || !draftB.available) return
    const run = await service.calibrateBootstrap({
      sessionId: sessionA.id,
      draftHandle: draftA.proposal.draftHandle!,
      locale: 'en',
      consentVersion: 2,
      awaitCalibration: true,
    })
    const applied = await service.applyBootstrap({
      sessionId: sessionA.id,
      mutationId: 'calibration-binding',
      baseRevision: 0,
      draftHandle: draftB.proposal.draftHandle!,
      calibrationRunId: run.runId,
      ops: [{ type: 'item.add', item: { clientRef: 'c-0', kind: 'invariant', text: 'bound', order: 0 } }],
    })
    expect(applied).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' })
  })

  it('can disable automatic language following without blocking drafts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-language-disabled-'))
    roots.push(root)
    const ctx = await mount(root, { languageFollow: false })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('language-disabled'), {
      meta: { cwd: root, createdAt: 1_700_000_003_100 },
    })
    await waitForReady(service, session)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', { summary: [{ type: 'text', text: '## Pending Jobs\n- 验证中文草案。\n' }] })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    expect(draft.proposal.language).toMatchObject({ requested: 'en', status: 'disabled' })
    expect(draft.proposal.items.some(item => item.kind === 'deliverable')).toBe(true)
  })

  it('returns the source draft immediately while language normalization is deferred', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-language-deferred-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('language-deferred'), {
      meta: { cwd: root, createdAt: 1_700_000_003_100 },
    })
    await waitForReady(service, session)
    const fakeAgent = {
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent
    await ctx.agents.register(fakeAgent)
    let calls = 0
    const llm = {
      async *stream() {
        calls += 1
        const output = JSON.stringify({ items: [
          { ref: 'd-obj-0', text: 'Verify the English draft.' },
          { ref: 'd-del-0', text: 'Verify the English draft.' },
        ] })
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: output }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    ctx.provide('llm', llm as never)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- 验证中文草案。\n' }],
    })
    const immediate = await service.bootstrapDraft(session.id, 'en', false)
    expect(immediate.available).toBe(true)
    if (!immediate.available) return
    expect(immediate.proposal.language).toMatchObject({ requested: 'en', status: 'pending' })
    expect(calls).toBe(0)
    const localized = await service.bootstrapDraft(session.id, 'en', true)
    expect(localized.available).toBe(true)
    if (!localized.available) return
    expect(localized.proposal.language).toMatchObject({ requested: 'en', status: 'translated' })
    expect(calls).toBe(1)
  })

  it('keeps successful candidates and marks a partial translation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-language-partial-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('language-partial'), {
      meta: { cwd: root, createdAt: 1_700_000_003_160 },
    })
    await waitForReady(service, session)
    const fakeAgent = {
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent
    await ctx.agents.register(fakeAgent)
    const llm = {
      async *stream() {
        const output = JSON.stringify({ items: [{ ref: 'd-del-0', text: 'Verify the English draft.' }] })
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: output }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    ctx.provide('llm', llm as never)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- 验证中文草案。\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    expect(draft.proposal.language).toMatchObject({ requested: 'en', status: 'partial' })
    expect(draft.proposal.draftLang).toBe('mixed')
    expect(draft.proposal.items.find(item => item.ref === 'd-obj-0')?.text).toContain('验证')
    expect(draft.proposal.items.find(item => item.ref === 'd-del-0')?.text).toBe('Verify the English draft.')
  })

  it('uses the configured dedicated translation route instead of the session model', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-language-route-'))
    roots.push(root)
    const ctx = await mount(root, {
      languageFollowProvider: 'fast-provider',
      languageFollowModel: 'fast-model',
    })
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('language-route'), {
      meta: { cwd: root, createdAt: 1_700_000_003_150 },
    })
    await waitForReady(service, session)
    let seen = { provider: '', model: '' }
    const llm = {
      async *stream(options: { provider?: string; model?: string }) {
        seen = { provider: options.provider ?? '', model: options.model ?? '' }
        const output = JSON.stringify({ items: [
          { ref: 'd-obj-0', text: 'Verify the English draft.' },
          { ref: 'd-del-0', text: 'Verify the English draft.' },
        ] })
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: output }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    ctx.provide('llm', llm as never)
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- 验证中文草案。\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    expect(seen).toEqual({ provider: 'fast-provider', model: 'fast-model' })
    expect(draft.proposal.language).toMatchObject({
      requested: 'en',
      status: 'translated',
      provider: 'fast-provider',
      model: 'fast-model',
    })
  })

  it('translates an extracted draft with the session model and the host llm service', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-charter-language-'))
    roots.push(root)
    const ctx = await mount(root)
    const service = ctx.charter as CharterService
    const session = ctx.sessions.create(SessionId('language-follow'), {
      meta: { cwd: root, createdAt: 1_700_000_003_000 },
    })
    await waitForReady(service, session)
    const fakeAgent = {
      id: session.id,
      session,
      model: { current: () => ({ provider: 'fake', model: 'fake-model' }) },
    } as unknown as Agent
    await ctx.agents.register(fakeAgent)
    const llm = {
      async *stream() {
        const output = JSON.stringify({ items: [
          { ref: 'd-obj-0', text: 'Verify the English draft.' },
          { ref: 'd-del-0', text: 'Verify the English draft.' },
        ] })
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: output }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    ctx.provide('llm', llm as never)
    expect(ctx.get('llm')).toBe(llm)
    const liveAgent = ctx.agents.get(session.id) as unknown as { readonly model?: { current(): unknown } } | undefined
    expect(liveAgent?.model?.current()).toEqual({ provider: 'fake', model: 'fake-model' })
    const append = session as unknown as { append(type: string, data: unknown): unknown }
    append.append('compaction/summary', {
      summary: [{ type: 'text', text: '## Pending Jobs\n- 验证中文草案。\n' }],
    })
    const draft = await service.bootstrapDraft(session.id, 'en')
    expect(draft.available).toBe(true)
    if (!draft.available) return
    expect(draft.proposal.language).toMatchObject({
      requested: 'en',
      status: 'translated',
      provider: 'fake',
      model: 'fake-model',
    })
    expect(draft.proposal.draftLang).toBe('en')
    const deliverable = draft.proposal.items.find(item => item.kind === 'deliverable')!
    expect(deliverable.text).toBe('Verify the English draft.')
    const applied = await service.applyBootstrap({
      sessionId: session.id,
      mutationId: 'language-apply',
      baseRevision: 0,
      draftHandle: draft.proposal.draftHandle!,
      ops: [{
        type: 'item.propose',
        item: {
          clientRef: deliverable.ref,
          kind: 'deliverable',
          text: deliverable.text,
          order: 0,
          progress: 'not-started',
        },
      }],
    })
    expect(applied).toMatchObject({ ok: true })
    expect(service.view(session).items.find(item => item.text === 'Verify the English draft.')).toMatchObject({
      review: 'pending',
    })
  })
})
