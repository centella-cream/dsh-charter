import { randomUUID } from 'node:crypto'
import type { Session } from '@deepseek-ai/dsh-session'
import {
  CHARTER_PROTOCOL_SECTION_NAME,
  GUIDANCE_MESSAGE_SOURCE_KIND,
  buildGuardText,
  buildReanchorText,
  estimateTokens,
  evaluateCompletionGuard,
  guidanceSummary,
  normalizeCompletionGuardConfig,
  normalizeReanchorConfig,
  progressedSinceNudge,
  shouldReanchor,
  type CompletionGuardConfig,
  type GuidanceQueueEntry,
  type ReanchorConfig,
} from '../core/guidance.js'
import { readSessionEvents } from './session-events.js'

/**
 * 0.5.1 goal guidance host wiring (G3 tail re-anchor + G4 completion guard).
 *
 * Every hook is registered through a loose `ctx.on` by the service so DSH
 * generations without `agent/pre-step` / `agent/turn-stopping` simply never
 * call these handlers. All state is process-local runtime state: nothing is
 * written to the Charter record and a Host restart resets it.
 */

export interface GuidanceConfig {
  readonly protocolEnabled: boolean
  readonly reanchor: { readonly enabled: boolean } & ReanchorConfig
  readonly completionGuard: { readonly enabled: boolean } & CompletionGuardConfig
}

export interface GuidanceSessionSnapshot {
  readonly healthy: boolean
  readonly objective: string | null
  readonly ready: readonly (GuidanceQueueEntry & { readonly id: string })[]
  readonly invariantCount: number
  readonly pinnedFactCount: number
  readonly settledByProposal: ReadonlySet<string>
  readonly revision: number
}

export interface GuidanceFacade {
  /** Current standing prompt text the host would project for this Session ('' when none). */
  promptText(session: Session): string
  snapshot(session: Session): GuidanceSessionSnapshot | undefined
}

export type GuidanceFeatureState = 'active' | 'off' | 'unsupported'

export interface GuidanceStatus {
  readonly protocol: GuidanceFeatureState
  readonly reanchor: {
    readonly state: GuidanceFeatureState
    readonly anchors: number
    readonly stepsSinceAnchor: number
    readonly minSteps: number
    readonly minTokens: number
  }
  readonly completionGuard: {
    readonly state: GuidanceFeatureState | 'paused'
    readonly turnNudges: number
    readonly maxNudgesPerTurn: number
    readonly totalNudges: number
    readonly lastHaltReason?: string
  }
}

interface SessionGuidanceState {
  steps: number
  stepsSinceAnchor: number
  tokensSinceAnchor: number
  admittedInitialized: boolean
  lastAdmittedCharterText: string | undefined
  snapshotPending: boolean
  anchors: number
  paused: boolean
  turn: number | undefined
  turnNudges: number
  noProgressStreak: number
  nudgeMark: { steps: number; revision: number } | undefined
  totalNudges: number
  lastHaltReason: string | undefined
}

/** Minimal shapes of the DSH 0.3 payloads this module reads. */
export interface PreStepPayload {
  readonly agent: { readonly session: Session }
  readonly signal: AbortSignal
}
export type PreStepDecisionLike =
  | { readonly kind: 'reject' }
  | { readonly kind: 'enter'; readonly messages: readonly unknown[]; readonly startsRequestSeries?: true }
export interface TurnStoppingPayload {
  readonly agent: {
    readonly session: Session
    readonly steer?: (message: never) => void
    readonly inbox?: { readonly nextStep?: readonly unknown[] }
  }
  readonly turn: number
  readonly signal: AbortSignal
}
interface SessionEventLike {
  readonly type: string
  readonly data?: unknown
}

const CHARTER_CONTEXT_NAME = 'charter:standing'
/** Per-event cap on counted UTF-8 payload bytes (spec §G3: payload bytes ÷ 4). */
const MAX_EVENT_BYTES = 1_000_000

function charterSectionText(data: unknown): string | undefined | null {
  const source = (data as { source?: { kind?: string; form?: string; sections?: readonly { name?: string; text?: string }[] } } | undefined)?.source
  if (source?.kind !== 'runtime-context') return null
  if (source.form !== 'snapshot' || !Array.isArray(source.sections)) return undefined
  const section = source.sections.find(entry => entry?.name === CHARTER_CONTEXT_NAME)
  return typeof section?.text === 'string' ? section.text : ''
}

export function createGuidanceMessage(text: string, summary: string): unknown {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ kind: GUIDANCE_MESSAGE_SOURCE_KIND, form: 'notice', summary }),
  })
}

export class CharterGuidance {
  private readonly states = new Map<string, SessionGuidanceState>()
  private readonly config: GuidanceConfig
  private observedPreStep = false
  private observedTurnStopping = false
  protocolRegistered = false
  hooksAvailable: (() => boolean) | undefined

  constructor(private readonly facade: GuidanceFacade, config: GuidanceConfig) {
    this.config = {
      protocolEnabled: config.protocolEnabled,
      reanchor: { enabled: config.reanchor.enabled, ...normalizeReanchorConfig(config.reanchor) },
      completionGuard: { enabled: config.completionGuard.enabled, ...normalizeCompletionGuardConfig(config.completionGuard) },
    }
  }

  get resolvedConfig(): GuidanceConfig {
    return this.config
  }

  private state(sessionId: string): SessionGuidanceState {
    let state = this.states.get(sessionId)
    if (state === undefined) {
      state = {
        steps: 0,
        stepsSinceAnchor: 0,
        tokensSinceAnchor: 0,
        admittedInitialized: false,
        lastAdmittedCharterText: undefined,
        snapshotPending: false,
        anchors: 0,
        paused: false,
        turn: undefined,
        turnNudges: 0,
        noProgressStreak: 0,
        nudgeMark: undefined,
        totalNudges: 0,
        lastHaltReason: undefined,
      }
      this.states.set(sessionId, state)
    }
    return state
  }

  forget(sessionId: string): void {
    this.states.delete(sessionId)
  }

  private resetAnchorCounters(state: SessionGuidanceState): void {
    state.stepsSinceAnchor = 0
    state.tokensSinceAnchor = 0
  }

  /** Restore the last admitted charter snapshot text from the durable log once. */
  private initializeAdmitted(session: Session, state: SessionGuidanceState): void {
    if (state.admittedInitialized) return
    state.admittedInitialized = true
    try {
      const events = readSessionEvents(session) as readonly SessionEventLike[]
      for (let index = events.length - 1; index >= 0; index -= 1) {
        const event = events[index]!
        if (event.type === 'compaction/summary') {
          state.snapshotPending = true
          return
        }
        if (event.type !== 'user/message') continue
        const text = charterSectionText(event.data)
        if (text === null) continue
        state.lastAdmittedCharterText = text ?? undefined
        return
      }
    } catch {
      // Unreadable history: stay conservative (no anchor until a snapshot is observed).
    }
  }

  onSessionEvent(session: Session, event: SessionEventLike): void {
    if (event === null || typeof event !== 'object' || typeof event.type !== 'string') return
    const state = this.state(session.id)
    if (event.type === 'user/message') {
      const text = charterSectionText(event.data)
      if (text === null) return
      state.admittedInitialized = true
      state.snapshotPending = false
      state.lastAdmittedCharterText = text ?? undefined
      if (text !== '') this.resetAnchorCounters(state)
      return
    }
    if (event.type === 'compaction/summary') {
      state.admittedInitialized = true
      state.snapshotPending = true
      this.resetAnchorCounters(state)
      return
    }
    if (event.type.startsWith('assistant/') || event.type.startsWith('tool/')) {
      let bytes = 0
      try {
        bytes = Math.min(MAX_EVENT_BYTES, Buffer.byteLength(JSON.stringify(event.data ?? ''), 'utf8'))
      } catch {
        bytes = 0
      }
      state.tokensSinceAnchor += estimateTokens(bytes)
    }
  }

  async onPreStep(payload: PreStepPayload, next: () => Promise<PreStepDecisionLike>): Promise<PreStepDecisionLike> {
    const decision = await next()
    this.observedPreStep = true
    const session = payload.agent?.session
    if (session === undefined || decision.kind !== 'enter') return decision
    const state = this.state(session.id)
    state.steps += 1
    state.stepsSinceAnchor += 1
    if (!this.config.reanchor.enabled || payload.signal?.aborted === true) return decision
    const current = this.facade.promptText(session)
    if (current === '') return decision
    this.initializeAdmitted(session, state)
    if (state.snapshotPending || state.lastAdmittedCharterText !== current) {
      // The host projects a fresh charter snapshot in this step; never duplicate it.
      this.resetAnchorCounters(state)
      return decision
    }
    if (!shouldReanchor({ steps: state.stepsSinceAnchor, tokens: state.tokensSinceAnchor }, this.config.reanchor)) return decision
    const snapshot = this.facade.snapshot(session)
    if (snapshot === undefined || !snapshot.healthy) return decision
    if (snapshot.objective === null && snapshot.ready.length === 0) return decision
    const text = buildReanchorText({
      objective: snapshot.objective,
      queue: snapshot.ready.map(({ key, text: body }) => ({ key, text: body })),
      invariantCount: snapshot.invariantCount,
      pinnedFactCount: snapshot.pinnedFactCount,
    })
    this.resetAnchorCounters(state)
    state.anchors += 1
    return {
      ...decision,
      messages: [...decision.messages, createGuidanceMessage(text, guidanceSummary('reanchor', snapshot.ready.length))],
    }
  }

  onTurnStopping(payload: TurnStoppingPayload): void {
    this.observedTurnStopping = true
    const agent = payload.agent
    const session = agent?.session
    if (session === undefined) return
    const state = this.state(session.id)
    if (state.turn !== payload.turn) {
      state.turn = payload.turn
      state.turnNudges = 0
      state.noProgressStreak = 0
      state.nudgeMark = undefined
      // A new turn starts clean: a halt reason belongs only to the turn that produced it.
      state.lastHaltReason = undefined
    }
    const snapshot = this.facade.snapshot(session)
    if (state.nudgeMark !== undefined) {
      const progressed = progressedSinceNudge({
        stepsAtNudge: state.nudgeMark.steps,
        stepsNow: state.steps,
        revisionAtNudge: state.nudgeMark.revision,
        revisionNow: snapshot?.revision ?? state.nudgeMark.revision,
      })
      state.noProgressStreak = progressed ? 0 : state.noProgressStreak + 1
      state.nudgeMark = undefined
    }
    const decision = evaluateCompletionGuard({
      enabled: this.config.completionGuard.enabled && typeof agent.steer === 'function',
      paused: state.paused,
      aborted: payload.signal?.aborted === true,
      healthy: snapshot?.healthy === true,
      objective: snapshot?.objective ?? null,
      ready: snapshot?.ready ?? [],
      settledByProposal: snapshot?.settledByProposal ?? new Set(),
      nudgesThisTurn: state.turnNudges,
      noProgressStreak: state.noProgressStreak,
      externalSteeringPending: (agent.inbox?.nextStep?.length ?? 0) > 0,
      config: this.config.completionGuard,
    })
    if (decision.action === 'allow') {
      if (decision.halted === true) state.lastHaltReason = decision.reason
      return
    }
    const text = buildGuardText({ objective: snapshot?.objective ?? null, remaining: decision.remaining })
    agent.steer!(createGuidanceMessage(text, guidanceSummary('guard', decision.remaining.length)) as never)
    state.turnNudges += 1
    state.totalNudges += 1
    state.lastHaltReason = undefined
    state.nudgeMark = { steps: state.steps, revision: snapshot?.revision ?? 0 }
  }

  setPaused(sessionId: string, paused: boolean): void {
    this.state(sessionId).paused = paused
  }

  private hooksSupported(observed: boolean): boolean {
    return observed || this.hooksAvailable?.() === true
  }

  status(sessionId: string): GuidanceStatus {
    const state = this.states.get(sessionId)
    const preStep = this.hooksSupported(this.observedPreStep)
    const turnStopping = this.hooksSupported(this.observedTurnStopping)
    const guardEnabled = this.config.completionGuard.enabled
    return {
      protocol: !this.config.protocolEnabled ? 'off' : this.protocolRegistered ? 'active' : 'unsupported',
      reanchor: {
        state: !this.config.reanchor.enabled ? 'off' : preStep ? 'active' : 'unsupported',
        anchors: state?.anchors ?? 0,
        stepsSinceAnchor: state?.stepsSinceAnchor ?? 0,
        minSteps: this.config.reanchor.minSteps,
        minTokens: this.config.reanchor.minTokens,
      },
      completionGuard: {
        state: !guardEnabled ? 'off' : !turnStopping ? 'unsupported' : state?.paused === true ? 'paused' : 'active',
        turnNudges: state?.turnNudges ?? 0,
        maxNudgesPerTurn: this.config.completionGuard.maxNudgesPerTurn,
        totalNudges: state?.totalNudges ?? 0,
        ...(state?.lastHaltReason === undefined ? {} : { lastHaltReason: state.lastHaltReason }),
      },
    }
  }
}

export { CHARTER_PROTOCOL_SECTION_NAME }
