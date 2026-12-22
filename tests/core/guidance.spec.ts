import { describe, expect, it } from 'vitest'
import {
  CHARTER_PROTOCOL_TEXT,
  GUIDANCE_MAX_MESSAGE_BYTES,
  buildGuardText,
  buildReanchorText,
  evaluateCompletionGuard,
  normalizeCompletionGuardConfig,
  normalizeReanchorConfig,
  progressedSinceNudge,
  shouldReanchor,
  type CompletionGuardInput,
} from '../../src/core/guidance.js'
import { utf8Bytes } from '../../src/core/limits.js'

const ready = [
  { id: 'a', key: 'D1', text: 'Implement the parser' },
  { id: 'b', key: 'D2', text: 'Wire the CLI' },
]

function guardInput(overrides: Partial<CompletionGuardInput> = {}): CompletionGuardInput {
  return {
    enabled: true,
    paused: false,
    aborted: false,
    healthy: true,
    objective: 'Ship the tool',
    ready,
    settledByProposal: new Set(),
    nudgesThisTurn: 0,
    noProgressStreak: 0,
    externalSteeringPending: false,
    config: normalizeCompletionGuardConfig(undefined),
    ...overrides,
  }
}

describe('0.5.1 guidance core', () => {
  it('keeps the static protocol free of interpolation markers and user content', () => {
    expect(CHARTER_PROTOCOL_TEXT).not.toMatch(/\{\{|\}\}/u)
    expect(CHARTER_PROTOCOL_TEXT).toContain('charter:standing')
    expect(CHARTER_PROTOCOL_TEXT).toContain('charter_propose')
    expect(utf8Bytes(CHARTER_PROTOCOL_TEXT)).toBeLessThan(2_048)
  })

  it('bounds re-anchor and guard messages to 1 KiB while keeping closing tags', () => {
    const long = 'x'.repeat(5_000)
    const queue = Array.from({ length: 20 }, (_, index) => ({ key: `D${index + 1}`, text: long }))
    const anchor = buildReanchorText({ objective: long, queue, invariantCount: 3, pinnedFactCount: 2 })
    const guard = buildGuardText({ objective: long, remaining: queue })
    expect(utf8Bytes(anchor)).toBeLessThanOrEqual(GUIDANCE_MAX_MESSAGE_BYTES)
    expect(utf8Bytes(guard)).toBeLessThanOrEqual(GUIDANCE_MAX_MESSAGE_BYTES)
    expect(anchor.startsWith('<charter-anchor>')).toBe(true)
    expect(anchor.endsWith('</charter-anchor>')).toBe(true)
    expect(guard.endsWith('</charter-guard>')).toBe(true)
    const short = buildReanchorText({ objective: 'Goal', queue: ready, invariantCount: 1, pinnedFactCount: 0 })
    expect(short).toContain('D1: Implement the parser')
    expect(short).toContain('1 invariant(s)')
  })

  it('clamps re-anchor and guard configuration to documented bounds', () => {
    expect(normalizeReanchorConfig({ minSteps: 1, minTokens: 10 })).toEqual({ minSteps: 3, minTokens: 4_000 })
    expect(normalizeCompletionGuardConfig({ maxNudgesPerTurn: 99, maxNoProgressNudges: 0 })).toEqual({ maxNudgesPerTurn: 5, maxNoProgressNudges: 1 })
    expect(shouldReanchor({ steps: 8, tokens: 0 }, { minSteps: 8, minTokens: 16_000 })).toBe(true)
    expect(shouldReanchor({ steps: 2, tokens: 16_000 }, { minSteps: 8, minTokens: 16_000 })).toBe(true)
    expect(shouldReanchor({ steps: 7, tokens: 15_999 }, { minSteps: 8, minTokens: 16_000 })).toBe(false)
  })

  it('nudges only when every completion-guard gate passes', () => {
    expect(evaluateCompletionGuard(guardInput())).toMatchObject({ action: 'nudge', remaining: [{ key: 'D1' }, { key: 'D2' }] })
    expect(evaluateCompletionGuard(guardInput({ enabled: false }))).toMatchObject({ reason: 'disabled' })
    expect(evaluateCompletionGuard(guardInput({ paused: true }))).toMatchObject({ reason: 'paused' })
    expect(evaluateCompletionGuard(guardInput({ aborted: true }))).toMatchObject({ reason: 'aborted' })
    expect(evaluateCompletionGuard(guardInput({ healthy: false }))).toMatchObject({ reason: 'unhealthy' })
    expect(evaluateCompletionGuard(guardInput({ objective: null }))).toMatchObject({ reason: 'no-objective' })
    expect(evaluateCompletionGuard(guardInput({ ready: [] }))).toMatchObject({ reason: 'queue-empty' })
    expect(evaluateCompletionGuard(guardInput({ settledByProposal: new Set(['a', 'b']) }))).toMatchObject({ reason: 'proposals-pending' })
    expect(evaluateCompletionGuard(guardInput({ settledByProposal: new Set(['a']) }))).toMatchObject({ action: 'nudge', remaining: [{ key: 'D2' }] })
    expect(evaluateCompletionGuard(guardInput({ nudgesThisTurn: 2 }))).toMatchObject({ reason: 'cap-reached', halted: true })
    expect(evaluateCompletionGuard(guardInput({ noProgressStreak: 1 }))).toMatchObject({ reason: 'no-progress', halted: true })
    expect(evaluateCompletionGuard(guardInput({ externalSteeringPending: true }))).toMatchObject({ reason: 'external-steering' })
  })

  it('treats two or more steps or a charter revision change as progress', () => {
    expect(progressedSinceNudge({ stepsAtNudge: 4, stepsNow: 5, revisionAtNudge: 3, revisionNow: 3 })).toBe(false)
    expect(progressedSinceNudge({ stepsAtNudge: 4, stepsNow: 6, revisionAtNudge: 3, revisionNow: 3 })).toBe(true)
    expect(progressedSinceNudge({ stepsAtNudge: 4, stepsNow: 5, revisionAtNudge: 3, revisionNow: 4 })).toBe(true)
  })
})
