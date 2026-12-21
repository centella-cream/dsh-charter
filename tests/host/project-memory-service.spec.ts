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
})
