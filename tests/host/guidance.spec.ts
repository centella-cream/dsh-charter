import { describe, expect, it, vi } from 'vitest'
import type { Session } from '@deepseek-ai/dsh-session'
import { CharterGuidance, type GuidanceSessionSnapshot, type PreStepDecisionLike } from '../../src/host/guidance.js'

const STANDING = 'Current user-authored session charter. {"objective":"Ship"}'

function fakeSession(id = 's1', events: unknown[] = []): Session {
  return { id, snapshotEvents: () => events } as unknown as Session
}

function snapshot(overrides: Partial<GuidanceSessionSnapshot> = {}): GuidanceSessionSnapshot {
  return {
    healthy: true,
    objective: 'Ship the tool',
    ready: [{ id: 'a', key: 'D1', text: 'Implement the parser' }, { id: 'b', key: 'D2', text: 'Wire the CLI' }],
    invariantCount: 2,
    pinnedFactCount: 1,
    settledByProposal: new Set(),
    revision: 3,
    ...overrides,
  }
}

function make(options: {
  reanchor?: boolean
  guard?: boolean
  snap?: () => GuidanceSessionSnapshot | undefined
  prompt?: () => string
} = {}): CharterGuidance {
  return new CharterGuidance({
    promptText: () => options.prompt?.() ?? STANDING,
    snapshot: () => options.snap?.() ?? snapshot(),
  }, {
    protocolEnabled: false,
    reanchor: { enabled: options.reanchor ?? true, minSteps: 3, minTokens: 100_000 },
    completionGuard: { enabled: options.guard ?? true, maxNudgesPerTurn: 2, maxNoProgressNudges: 1 },
  })
}

function snapshotEvent(text: string): { type: string; data: unknown } {
  return {
    type: 'user/message',
    data: { source: { kind: 'runtime-context', form: 'snapshot', sections: [{ name: 'charter:standing', text }] } },
  }
}

const signal = new AbortController().signal

async function step(guidance: CharterGuidance, session: Session, messages: unknown[] = []): Promise<PreStepDecisionLike> {
  return guidance.onPreStep({ agent: { session }, signal }, async () => ({ kind: 'enter', messages }))
}

describe('0.5.1 host guidance', () => {
  it('re-anchors after minSteps only when the admitted snapshot matches the current charter', async () => {
    const guidance = make()
    const session = fakeSession()
    guidance.onSessionEvent(session, snapshotEvent(STANDING))
    for (let index = 0; index < 2; index += 1) {
      const decision = await step(guidance, session)
      expect(decision.kind === 'enter' && decision.messages).toHaveLength(0)
    }
    const third = await step(guidance, session, ['user-input'])
    if (third.kind !== 'enter') throw new Error('expected enter')
    expect(third.messages).toHaveLength(2)
    const anchor = third.messages[1] as { role: string; source: { kind: string; form: string; summary: string }; content: { text: string }[] }
    expect(anchor.role).toBe('user')
    expect(anchor.source.kind).toBe('charter')
    expect(anchor.source.form).toBe('notice')
    expect(anchor.source.summary.length).toBeLessThanOrEqual(120)
    expect(anchor.content[0]!.text).toContain('<charter-anchor>')
    expect(guidance.status(session.id).reanchor.anchors).toBe(1)
    expect(guidance.status(session.id).reanchor.stepsSinceAnchor).toBe(0)
  })

  it('never duplicates a snapshot the host is about to re-send or just lost to compaction', async () => {
    let prompt = STANDING
    const guidance = make({ prompt: () => prompt })
    const session = fakeSession()
    guidance.onSessionEvent(session, snapshotEvent(STANDING))
    prompt = `${STANDING} changed`
    for (let index = 0; index < 5; index += 1) {
      const decision = await step(guidance, session)
      expect(decision.kind === 'enter' && decision.messages).toHaveLength(0)
    }
    guidance.onSessionEvent(session, snapshotEvent(prompt))
    guidance.onSessionEvent(session, { type: 'compaction/summary', data: {} })
    for (let index = 0; index < 5; index += 1) {
      const decision = await step(guidance, session)
      expect(decision.kind === 'enter' && decision.messages).toHaveLength(0)
    }
    expect(guidance.status(session.id).reanchor.anchors).toBe(0)
  })

  it('restores the admitted snapshot from the durable log after a restart', async () => {
    const guidance = make()
    const session = fakeSession('s-restored', [snapshotEvent(STANDING)])
    await step(guidance, session)
    await step(guidance, session)
    const third = await step(guidance, session)
    expect(third.kind === 'enter' && third.messages).toHaveLength(1)
  })

  it('stays inert when re-anchor is disabled or the charter is empty', async () => {
    const off = make({ reanchor: false })
    const session = fakeSession()
    off.onSessionEvent(session, snapshotEvent(STANDING))
    for (let index = 0; index < 6; index += 1) await step(off, session)
    expect(off.status(session.id).reanchor.state).toBe('off')
    expect(off.status(session.id).reanchor.anchors).toBe(0)
    const empty = make({ prompt: () => '' })
    for (let index = 0; index < 6; index += 1) {
      const decision = await step(empty, session)
      expect(decision.kind === 'enter' && decision.messages).toHaveLength(0)
    }
  })

  it('nudges at turn-stopping, caps per turn, and halts after a no-progress reply', async () => {
    const guidance = make()
    const session = fakeSession()
    const steer = vi.fn()
    const agent = { session, steer, inbox: { nextStep: [] as unknown[] } }
    guidance.onTurnStopping({ agent, turn: 1, signal })
    expect(steer).toHaveBeenCalledTimes(1)
    const nudge = steer.mock.calls[0]![0] as { source: { kind: string }; content: { text: string }[] }
    expect(nudge.source.kind).toBe('charter')
    expect(nudge.content[0]!.text).toContain('D1: Implement the parser')
    // Model replied with text only (one steered step, no tool calls): halt.
    await step(guidance, session)
    guidance.onTurnStopping({ agent, turn: 1, signal })
    expect(steer).toHaveBeenCalledTimes(1)
    expect(guidance.status(session.id).completionGuard.lastHaltReason).toBe('no-progress')

    // A new turn with progress after each nudge reaches the per-turn cap instead.
    guidance.onTurnStopping({ agent, turn: 2, signal })
    await step(guidance, session)
    await step(guidance, session)
    guidance.onTurnStopping({ agent, turn: 2, signal })
    await step(guidance, session)
    await step(guidance, session)
    guidance.onTurnStopping({ agent, turn: 2, signal })
    expect(steer).toHaveBeenCalledTimes(3)
    expect(guidance.status(session.id).completionGuard.lastHaltReason).toBe('cap-reached')
    expect(guidance.status(session.id).completionGuard.totalNudges).toBe(3)
  })

  it('counts UTF-8 payload bytes (not UTF-16 chars) toward the token threshold', async () => {
    const guidance = new CharterGuidance({ promptText: () => STANDING, snapshot: () => snapshot() }, {
      protocolEnabled: false,
      reanchor: { enabled: true, minSteps: 1_000, minTokens: 4_000 },
      completionGuard: { enabled: false, maxNudgesPerTurn: 2, maxNoProgressNudges: 1 },
    })
    const session = fakeSession()
    guidance.onSessionEvent(session, snapshotEvent(STANDING))
    // 6000 CJK chars: JSON is 6002 UTF-16 chars (≈1501 tokens) but 18002 UTF-8 bytes (≈4501 tokens).
    guidance.onSessionEvent(session, { type: 'assistant/message', data: '中'.repeat(6_000) })
    const decision = await step(guidance, session)
    expect(decision.kind === 'enter' && decision.messages).toHaveLength(1)
  })

  it('clears a previous halt reason when a new turn ends cleanly', async () => {
    let snap = snapshot()
    const guidance = make({ snap: () => snap })
    const session = fakeSession()
    const steer = vi.fn()
    const agent = { session, steer, inbox: { nextStep: [] as unknown[] } }
    guidance.onTurnStopping({ agent, turn: 1, signal })
    await step(guidance, session)
    guidance.onTurnStopping({ agent, turn: 1, signal })
    expect(guidance.status(session.id).completionGuard.lastHaltReason).toBe('no-progress')
    snap = snapshot({ ready: [] })
    guidance.onTurnStopping({ agent, turn: 2, signal })
    expect(steer).toHaveBeenCalledTimes(1)
    expect(guidance.status(session.id).completionGuard.lastHaltReason).toBeUndefined()
  })

  it('yields to cancellation, pausing, external steering, settled proposals, and missing steer', () => {
    const session = fakeSession()
    const steer = vi.fn()
    const guidance = make()
    const aborted = new AbortController()
    aborted.abort()
    guidance.onTurnStopping({ agent: { session, steer }, turn: 1, signal: aborted.signal })
    guidance.onTurnStopping({ agent: { session, steer, inbox: { nextStep: ['other'] } }, turn: 2, signal })
    guidance.setPaused(session.id, true)
    expect(guidance.status(session.id).completionGuard.state).toBe('paused')
    guidance.onTurnStopping({ agent: { session, steer }, turn: 3, signal })
    guidance.setPaused(session.id, false)
    const settled = make({ snap: () => snapshot({ settledByProposal: new Set(['a', 'b']) }) })
    settled.onTurnStopping({ agent: { session, steer }, turn: 4, signal })
    guidance.onTurnStopping({ agent: { session }, turn: 5, signal })
    expect(steer).not.toHaveBeenCalled()
  })

  it('reports off/unsupported states honestly', () => {
    const off = make({ reanchor: false, guard: false })
    expect(off.status('x')).toMatchObject({ protocol: 'off', reanchor: { state: 'off' }, completionGuard: { state: 'off' } })
    const unsupported = make()
    unsupported.hooksAvailable = () => false
    expect(unsupported.status('x')).toMatchObject({ reanchor: { state: 'unsupported' }, completionGuard: { state: 'unsupported' } })
    unsupported.hooksAvailable = () => true
    expect(unsupported.status('x')).toMatchObject({ reanchor: { state: 'active' }, completionGuard: { state: 'active' } })
  })
})
