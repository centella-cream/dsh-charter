import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import { CharterService } from '../../src/host/service.js'

/**
 * Real AgentLoop probe for 0.5.1 G3/G4 (DSH 0.3+ only). Older DSH generations
 * in the compatibility matrix have no agent-loop testkit or no
 * `agent/turn-stopping`; the probe then skips instead of faking the loop.
 */

type Loaded = {
  readonly testkit: {
    mountAgentLoopTestDependencies(ctx: Context): Promise<void>
    mountAgentLoopTestHarness(ctx: Context): Promise<{ create(id: SessionId, options?: unknown): Promise<unknown> }>
  }
  readonly llm: { LlmAdapter: new () => object }
}

async function load(): Promise<Loaded | undefined> {
  try {
    const testkitSpecifier = '@deepseek-ai/dsh-agent-loop-testkit'
    const llmSpecifier = '@deepseek-ai/dsh-llm'
    const testkit = await import(testkitSpecifier) as Loaded['testkit']
    const llm = await import(llmSpecifier) as Loaded['llm']
    if (typeof testkit.mountAgentLoopTestHarness !== 'function' || typeof llm.LlmAdapter !== 'function') return undefined
    return { testkit, llm }
  } catch {
    return undefined
  }
}

const loaded = await load()
const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(context => (context as unknown as { fiber: { dispose(): Promise<void> } }).fiber.dispose()))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe.skipIf(loaded === undefined)('0.5.1 guidance on a real AgentLoop (DSH 0.3+)', () => {
  it('steers once at turn-stopping with ready deliverables, then halts after a text-only reply', async () => {
    const { testkit, llm } = loaded!
    let calls = 0
    class FakeAdapter extends llm.LlmAdapter {
      providerInfo(provider: string): unknown {
        return { id: provider, name: provider }
      }
      async *stream(): AsyncIterable<unknown> {
        calls += 1
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: `reply ${calls}` }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: `reply ${calls}` } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
    const root = await mkdtemp(join(tmpdir(), 'charter-guidance-loop-'))
    roots.push(root)
    const ctx = new Context()
    contexts.push(ctx)
    await testkit.mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(Storage)
    await ctx.plugin(StorageJson, { root: join(root, 'storage') })
    await ctx.plugin(StorageDomain, { backend: 'json' })
    await ctx.plugin(CharterService, {
      completionGuard: { enabled: true, maxNudgesPerTurn: 2, maxNoProgressNudges: 1 },
    } as never)
    const harness = await testkit.mountAgentLoopTestHarness(ctx)
    const registry = (ctx as unknown as { llm?: { registerAdapter(providers: string[], adapter: object): unknown } }).llm
    if (registry === undefined) return
    registry.registerAdapter(['fake'], new FakeAdapter())
    const service = ctx.get('charter') as CharterService
    const agent = await harness.create(SessionId('guidance-loop'), { provider: 'fake', model: 'fake-model' }) as {
      session: ReturnType<Context['sessions']['create']>
      followup(message: unknown): void
      whenIdle(): Promise<void>
    }
    const started = Date.now()
    while (service.view(agent.session).status !== 'ready') {
      if (Date.now() - started > 3_000) throw new Error('Charter did not initialize')
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    const edit = await service.edit({
      sessionId: agent.session.id,
      mutationId: 'guidance-loop-seed',
      baseRevision: service.view(agent.session).revision,
      ops: [
        { type: 'objective.initialize', text: 'Ship the parser' },
        { type: 'item.add', item: { clientRef: 'd1', kind: 'deliverable', text: 'Implement tokenizer', order: 0, progress: 'not-started' } },
      ],
    } as never, { kind: 'owner' })
    expect(edit.ok).toBe(true)

    const errors: unknown[] = []
    ;(ctx as unknown as { on(n: string, f: (p: { error: unknown }) => void): void }).on('agent/error', payload => { errors.push(payload.error) })
    agent.followup({ id: 'u-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Start.' }] })
    await agent.whenIdle()

    if (calls !== 2) console.log('DEBUG', errors.map(e => String((e as Error)?.stack ?? e)), (agent.session.snapshotEvents() as unknown as { type: string; data?: unknown }[]).map(e => e.type + ' ' + JSON.stringify(e.data).slice(0, 300)))
    expect(calls).toBe(2)
    const events = agent.session.snapshotEvents() as unknown as readonly { type: string; data?: { source?: { kind?: string }; content?: { text?: string }[] } }[]
    const guards = events.filter(event => event.type === 'user/message' && event.data?.source?.kind === 'charter')
    expect(guards).toHaveLength(1)
    expect(guards[0]!.data!.content![0]!.text).toContain('Implement tokenizer')
    const status = service.guidanceStatusById(agent.session.id)!
    expect(status.completionGuard.totalNudges).toBe(1)
    expect(status.completionGuard.lastHaltReason).toBe('no-progress')
  })
})
