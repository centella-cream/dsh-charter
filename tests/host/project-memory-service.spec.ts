import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { mountSessionStore } from '../helpers/session-store.js'
import { CharterService } from '../../src/host/service.js'
import { readSessionSourceSlices } from '../../src/host/source-evidence.js'

const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(context => (context as unknown as { fiber: { dispose(): Promise<void> } }).fiber.dispose()))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function mount(storageRoot: string): Promise<{ ctx: Context; service: CharterService }> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await mountSessionStore(ctx)
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root: join(storageRoot, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(CharterService, {} as never)
  const service = ctx.get('charter') as CharterService
  return { ctx, service }
}

async function waitForReady(service: CharterService, session: ReturnType<Context['sessions']['create']>): Promise<void> {
  const started = Date.now()
  while (service.view(session).status !== 'ready') {
    if (Date.now() - started > 3_000) throw new Error('Charter did not initialize')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

describe('host project memory & chatter integration', () => {
  it('shares promoted project memory across sessions in the same git root and isolates other repos', async () => {
    const base = await mkdtemp(join(tmpdir(), 'charter-pm-'))
    roots.push(base)
    const repoA = join(base, 'repoA')
    const repoASub = join(repoA, 'packages', 'web')
    const repoB = join(base, 'repoB')
    await mkdir(join(repoA, '.git'), { recursive: true })
    await mkdir(repoASub, { recursive: true })
    await mkdir(join(repoB, '.git'), { recursive: true })

    const { ctx, service } = await mount(base)
    const s1 = ctx.sessions.create(SessionId('pm-s1'), { meta: { cwd: repoA } })
    const s2 = ctx.sessions.create(SessionId('pm-s2'), { meta: { cwd: repoASub } })
    const s3 = ctx.sessions.create(SessionId('pm-s3'), { meta: { cwd: repoB } })
    await Promise.all([waitForReady(service, s1), waitForReady(service, s2), waitForReady(service, s3)])

    s1.append('user/message', {
      id: 'u-1',
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: '又校对了一遍，看看能开始实施了吗' }],
    } as never, { surfaceOp: 'append' })
    s1.append('user/message', {
      id: 'u-2',
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: '严禁修改 main 分支' }],
    } as never, { surfaceOp: 'append' })

    const edit = await service.edit({
      sessionId: s1.id,
      mutationId: 'm-pm-1',
      baseRevision: 0,
      ops: [{
        type: 'item.add',
        item: { clientRef: 'd1', kind: 'decision', text: 'Use Node 22 everywhere', order: 0, agentRole: 'architect' },
      }],
    }, { kind: 'owner' })
    expect(edit.ok).toBe(true)

    const view1 = service.view(s1)
    const itemId = view1.items[0]!.id

    // Non-owner cannot promote or remove
    const deniedPromote = await service.projectMemoryPromote(s1.id, itemId, { kind: 'user' })
    expect(deniedPromote.ok).toBe(false)
    if (!deniedPromote.ok) expect(deniedPromote.code).toBe('FORBIDDEN')

    const promoted = await service.projectMemoryPromote(s1.id, itemId, { kind: 'owner' })
    expect(promoted.ok).toBe(true)

    // Session inside subdirectory of same .git repo sees the shared memory
    const listS2 = service.projectMemoryList(s2.id, { kind: 'owner' })
    expect(listS2.ok).toBe(true)
    if (listS2.ok) {
      expect(listS2.available).toBe(true)
      expect(listS2.entries).toHaveLength(1)
      expect(listS2.entries[0]!.text).toBe('Use Node 22 everywhere')
      expect(listS2.entries[0]!.sourceAgentRole).toBe('architect')
    }

    // Separate git repo stays isolated
    const listS3 = service.projectMemoryList(s3.id, { kind: 'owner' })
    expect(listS3.ok).toBe(true)
    if (listS3.ok) expect(listS3.entries).toHaveLength(0)

    // Message candidates annotate chatter accurately
    const messages = service.messageCandidates(s1.id)
    expect(messages.ok).toBe(true)
    if (messages.ok) {
      expect(messages.messages[0]?.chatter).toBe(true)
      expect(messages.messages[0]?.signalHint).toBe('chatter')
      expect(messages.messages[1]?.chatter).toBe(false)
      expect(messages.messages[1]?.signalHint).toBe('constraint')
    }

    // Owner removal works cleanly
    if (promoted.ok) {
      const deniedRemove = await service.projectMemoryRemove(s2.id, promoted.entry.id, { kind: 'user' })
      expect(deniedRemove.ok).toBe(false)
      const removed = await service.projectMemoryRemove(s2.id, promoted.entry.id, { kind: 'owner' })
      expect(removed.ok).toBe(true)
      if (removed.ok) expect(removed.removed).toBe(true)
      const after = service.projectMemoryList(s1.id, { kind: 'owner' })
      if (after.ok) expect(after.entries).toHaveLength(0)
    }
  })

  it('denies host actor writes, preserves entries under concurrent promotes, and preserves source evidence when probes run', async () => {
    const base = await mkdtemp(join(tmpdir(), 'charter-pm-seam-'))
    roots.push(base)
    const repo = join(base, 'repo')
    await mkdir(join(repo, '.git'), { recursive: true })

    const { ctx, service } = await mount(base)
    const s1 = ctx.sessions.create(SessionId('pm-c1'), { meta: { cwd: repo } })
    const s2 = ctx.sessions.create(SessionId('pm-c2'), { meta: { cwd: repo } })
    await Promise.all([waitForReady(service, s1), waitForReady(service, s2)])

    // Add one item in each session
    const add1 = await service.edit({
      sessionId: s1.id,
      mutationId: 'm-c1',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'e1', kind: 'environment', text: 'Env A runtime', order: 0 } }],
    }, { kind: 'owner' })
    const add2 = await service.edit({
      sessionId: s2.id,
      mutationId: 'm-c2',
      baseRevision: 0,
      ops: [{ type: 'item.add', item: { clientRef: 'd2', kind: 'decision', text: 'Decision B rule', order: 0 } }],
    }, { kind: 'owner' })
    expect(add1.ok && add2.ok).toBe(true)

    const id1 = service.view(s1).items[0]!.id
    const id2 = service.view(s2).items[0]!.id

    // Host actor is forbidden (owner-only write)
    const hostPromote = await service.projectMemoryPromote(s1.id, id1, { kind: 'host' })
    expect(hostPromote.ok).toBe(false)
    if (!hostPromote.ok) expect(hostPromote.code).toBe('FORBIDDEN')
    const hostRemove = await service.projectMemoryRemove(s1.id, 'pm-any', { kind: 'host' })
    expect(hostRemove.ok).toBe(false)
    if (!hostRemove.ok) expect(hostRemove.code).toBe('FORBIDDEN')

    // Concurrent promotes from two sessions must not drop either entry
    const [p1, p2] = await Promise.all([
      service.projectMemoryPromote(s1.id, id1, { kind: 'owner' }),
      service.projectMemoryPromote(s2.id, id2, { kind: 'owner' }),
    ])
    expect(p1.ok && p2.ok).toBe(true)
    const listed = service.projectMemoryList(s1.id, { kind: 'owner' })
    expect(listed.ok).toBe(true)
    if (listed.ok) {
      expect(listed.entries.map(e => e.text).sort()).toEqual(['Decision B rule', 'Env A runtime'])
    }

    // Running a workspace probe must preserve existing message source evidence
    s1.append('user/message', {
      id: 'u-env',
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'Runtime environment is Node 22 LTS on arm64' }],
    } as never, { surfaceOp: 'append' })
    const proposed = await service.proposeFromAgent(s1, [{
      kind: 'environment',
      text: 'Node 22 LTS on arm64',
      sourceQuote: 'Runtime environment is Node 22 LTS on arm64',
    }], 'tc-env-probe')
    expect(proposed.ok).toBe(true)
    const pendingEnv = service.view(s1).items.find(item => item.review === 'pending')!
    expect(pendingEnv.evidence?.[0]?.kind).toBe('message')
    const accepted = await service.edit({
      sessionId: s1.id,
      mutationId: 'm-accept-env',
      baseRevision: service.view(s1).revision,
      ops: [{ type: 'item.accept', itemId: pendingEnv.id }],
    }, { kind: 'owner' })
    expect(accepted.ok).toBe(true)

    const validityRes = await service.edit({
      sessionId: s1.id,
      mutationId: 'm-validity-probe',
      baseRevision: service.view(s1).revision,
      ops: [{
        type: 'item.validity.set',
        itemId: pendingEnv.id,
        validity: {
          state: 'valid',
          validator: 'workspace.path-exists',
          inputDigest: `sha256:${'e'.repeat(64)}`,
          checkedAtRevision: service.view(s1).revision + 1,
        },
        evidence: [{
          kind: 'workspace-file',
          path: 'package.json',
          projectionVersion: 1,
          digest: `sha256:${'f'.repeat(64)}`,
        }],
      }],
    }, { kind: 'host' })
    expect(validityRes.ok).toBe(true)
    const updatedEnv = service.view(s1).items.find(item => item.id === pendingEnv.id)!
    expect(updatedEnv.evidence?.some(ev => ev.kind === 'message')).toBe(true)
    expect(updatedEnv.evidence?.some(ev => ev.kind === 'workspace-file')).toBe(true)

    // readSessionSourceSlices must retain the latest `cap` compaction summaries
    const appendSummary = (compactionId: string, text: string): void => {
      ;(s2.append as (...args: unknown[]) => unknown)('compaction/summary', {
        compactionId,
        summary: [{ type: 'text', text }],
        shadowedRange: { start: 0, end: 0 },
        shadowedSeqs: [],
        shadowedTokenCount: 10,
        provider: 'fake',
        model: 'fake',
      })
    }
    appendSummary('cmp-1', 'Old compaction summary one')
    appendSummary('cmp-2', 'Middle compaction summary two')
    appendSummary('cmp-3', 'Newest compaction summary three')
    const latestPool = readSessionSourceSlices(s2, {
      maxMessages: 2,
      maxTotalBytes: 16_384,
      includeAssistantText: false,
      sourceFilter: 'summaries',
    })
    expect(latestPool.truncated).toBe(true)
    expect(latestPool.slices.map(slice => slice.text)).toEqual([
      'Middle compaction summary two',
      'Newest compaction summary three',
    ])
  })
})
