import { mkdtemp, rm } from 'node:fs/promises'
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

async function mount(config: Record<string, unknown>): Promise<{ ctx: Context; service: CharterService }> {
  const root = await mkdtemp(join(tmpdir(), 'charter-guidance-'))
  roots.push(root)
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
  return { ctx, service: ctx.get('charter') as CharterService }
}

async function waitForReady(service: CharterService, session: ReturnType<Context['sessions']['create']>): Promise<void> {
  const started = Date.now()
  while (service.view(session).status !== 'ready') {
    if (Date.now() - started > 3_000) throw new Error('Charter did not initialize')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

describe('0.5.1 guidance service integration', () => {
  it('defaults every model-visible guidance capability to off', async () => {
    const { ctx, service } = await mount({})
    const session = ctx.sessions.create(SessionId('guidance-default'))
    await waitForReady(service, session)
    const diagnostics = service.executionDiagnosticsById(session.id)
    expect(diagnostics.ok).toBe(true)
    if (diagnostics.ok) {
      expect(diagnostics.guidance).toMatchObject({
        protocol: 'off',
        reanchor: { state: 'off' },
        completionGuard: { state: 'off' },
      })
    }
  })

  it('registers the protocol when enabled, reports guidance, and gates pause control by actor', async () => {
    const { ctx, service } = await mount({
      guidance: { protocolEnabled: true, reanchor: { enabled: true, minSteps: 4, minTokens: 8_000 } },
      completionGuard: { enabled: true, maxNudgesPerTurn: 3, maxNoProgressNudges: 1 },
    })
    const session = ctx.sessions.create(SessionId('guidance-on'))
    await waitForReady(service, session)
    const sectionSupported = typeof (ctx.systemPrompt as unknown as { section?: unknown }).section === 'function'
    const status = service.guidanceStatusById(session.id)!
    expect(status.protocol).toBe(sectionSupported ? 'active' : 'unsupported')
    expect(status.reanchor.minSteps).toBe(4)
    expect(status.completionGuard.maxNudgesPerTurn).toBe(3)

    const denied = service.setGuidanceControl(session.id, { paused: true }, { kind: 'host' })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.code).toBe('FORBIDDEN')
    const paused = service.setGuidanceControl(session.id, { paused: true }, { kind: 'user' })
    expect(paused.ok).toBe(true)
    if (paused.ok && paused.guidance.completionGuard.state !== 'unsupported') {
      expect(paused.guidance.completionGuard.state).toBe('paused')
    }
    const resumed = service.setGuidanceControl(session.id, { paused: false }, { kind: 'owner' })
    expect(resumed.ok && resumed.guidance.completionGuard.state).not.toBe('paused')
  })

  it('never offers plugin-injected charter reminders as message proposal candidates', async () => {
    const { ctx, service } = await mount({})
    const session = ctx.sessions.create(SessionId('guidance-scan'))
    await waitForReady(service, session)
    session.append('user/message', {
      id: 'u-real',
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'Never push directly to the main branch' }],
    } as never, { surfaceOp: 'append' })
    session.append('user/message', {
      id: 'u-anchor',
      role: 'user',
      source: { kind: 'charter', form: 'notice', summary: 'Charter re-anchor: 1 ready deliverable(s) in view' },
      content: [{ type: 'text', text: '<charter-anchor>\nObjective: Ship\n</charter-anchor>' }],
    } as never, { surfaceOp: 'append' })
    const candidates = service.messageCandidates(session.id)
    expect(candidates.ok).toBe(true)
    if (candidates.ok) {
      const texts = candidates.messages.map(message => message.text ?? message.excerpt)
      expect(texts.some(text => text.includes('main branch'))).toBe(true)
      expect(texts.some(text => text.includes('charter-anchor'))).toBe(false)
    }
  })
})
