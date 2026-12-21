import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { RemoteSnapshotStream, type RemoteStream } from '@deepseek-ai/dsh-api-gateway/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TypertRemoteNamespaceMap } from '@deepseek-ai/dsh-typert-protocol'
import type {
  CharterBootstrapApplyRequest,
  CharterEditRequest,
  CharterInitializeRequest,
  CharterRestoreRequest,
} from '../core/schemas.js'
import type {
  CharterBootstrapDraftResult,
  CharterBootstrapResult,
  CharterCalibrationResult,
  CharterCalibrationStatusResult,
  CharterEditResult,
  CharterRecordExport,
  CharterRecordOperationResult,
  CharterView,
  CharterSummary,
  CharterChangeSetPreviewResult,
} from '../host/types.js'
import type { CharterChangedFrame, CharterFrame, CharterSnapshotFrame, CharterSummaryFrame } from '../remote/wire.js'
import { CharterDraft } from './draft-store.js'
import { calibrationCallError, classifyConnectionError, type CharterConnectionErrorKind } from './remote-error.js'

export interface CharterClientState {
  readonly status: 'connecting' | 'ready' | 'error'
  readonly view: CharterView | null
  readonly error: string | null
  /** Stable classification of a connection failure; business record failures are not included. */
  readonly errorKind?: CharterConnectionErrorKind | undefined
}

export interface CharterSource {
  readonly getSnapshot: () => CharterClientState
  readonly subscribe: (listener: () => void) => () => void
  readonly edit: (request: CharterEditRequest) => Promise<CharterEditResult>
  /** Host-canonical preview digest for the reviewed Change Set. */
  readonly previewChangeSet?: (request: CharterEditRequest) => Promise<CharterChangeSetPreviewResult>
  /** Apply a reviewed compaction draft through the Host-only provenance entry. */
  readonly applyBootstrap?: (request: CharterBootstrapApplyRequest) => Promise<CharterEditResult>
  /** Extract a review-only draft from the latest compaction summary. */
  readonly bootstrap: () => Promise<CharterBootstrapResult>
  /** Optional Host calibration capability status; absent on old Hosts. */
  readonly calibrationStatus?: () => Promise<CharterCalibrationStatusResult | undefined>
  readonly calibrateBootstrap?: (request: {
    readonly draftHandle: string
    readonly consentVersion: number
    readonly effort?: string
    readonly awaitCalibration?: boolean
  }) => Promise<CharterCalibrationResult | undefined>
  /** Save the latest real user message as a pending proposal. */
  readonly queryMessages?: () => Promise<import('../host/types.js').CharterMessageListResult>
  /** 0.4.0 E2: pending progress proposals (absent on old Hosts). */
  readonly progressProposals?: () => Promise<import('../core/schemas.js').ProgressProposal[]>
  /** 0.4.0 E1: deterministic execution diagnostics (absent on old Hosts). */
  readonly executionDiagnostics?: () => Promise<import('../host/types.js').CharterExecutionDiagnosticsResult | undefined>
  /** 0.4.0 E4: delta collection status probe (absent on old Hosts). */
  readonly deltaStatus?: () => Promise<import('../host/types.js').CharterDeltaStatusResult | undefined>
  /** 0.4.0 E4: manual delta collection trigger (Host stays authoritative). */
  readonly collectDelta?: (targetLanguage?: 'zh' | 'en') => Promise<import('../host/types.js').CharterDeltaCollectResult | undefined>
  /** Explicit user retry after a degraded collection (clears the attempt cap). */
  readonly retryCollectDelta?: (targetLanguage?: 'zh' | 'en') => Promise<import('../host/types.js').CharterDeltaCollectResult | undefined>
  /** 0.4.0 E5: manual bounded history scan (absent/disabled Hosts return a failure). */
  readonly scanHistory?: (targetLanguage?: 'zh' | 'en') => Promise<import('../host/types.js').CharterHistoryScanResult | undefined>
  readonly applyHistoryScan?: (scanRunId: string, refs: readonly string[]) => Promise<import('../host/types.js').CharterHistoryApplyResult | undefined>
  readonly proposeMessage?: (
    options?: import('../host/types.js').CharterMessageProposalOptions,
  ) => Promise<CharterEditResult>
  /** Owner-only registered validator run. */
  readonly sourceIntegrity?: () => Promise<import('../host/types.js').CharterSourceIntegrityResult>
  readonly runValidators?: (
    requests: readonly import('../host/types.js').CharterValidatorRequest[],
  ) => Promise<import('../host/types.js').CharterValidatorRunResult>
  /** Apply a committed view returned by edit immediately, without waiting for the stream. */
  readonly accept: (view: CharterView) => void
  readonly retry: () => void
  /** Recent internally cached archives; restore does not require a download. */
  readonly listArchives?: () => Promise<import('../host/types.js').CharterArchiveListResult>
  readonly readArchive?: (key: string) => Promise<import('../host/types.js').CharterArchiveReadResult>
  /** Export the complete raw record archive (owner-only maintenance call). */
  readonly exportRecord: () => Promise<CharterRecordExport>
  /** Explicitly initialize an absent-unconfirmed record. */
  readonly initializeRecord: (request: CharterInitializeRequest) => Promise<CharterRecordOperationResult>
  /** Restore a validated archive over an absent/invalid target. */
  readonly restoreRecord: (request: CharterRestoreRequest) => Promise<CharterRecordOperationResult>
  /** 0.5.0 redesign: project-level cross-session shared memory (owner-only write). */
  readonly projectMemoryList?: () => Promise<import('../host/types.js').CharterProjectMemoryListResult>
  readonly projectMemoryPromote?: (itemId: string) => Promise<import('../host/types.js').CharterProjectMemoryPromoteResult>
  readonly projectMemoryRemove?: (entryId: string) => Promise<import('../host/types.js').CharterProjectMemoryRemoveResult>
}

type CharterRemote = TypertRemoteNamespaceMap['charter']

const INITIAL_STATE: CharterClientState = {
  status: 'connecting',
  view: null,
  error: null,
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const ATTACH_TIMEOUT_MS = 15_000

function batchIntegrityOf(view: CharterView): string {
  return JSON.stringify((view.proposalBatches ?? []).map(batch => [batch.id, batch.sourceIntegrity ?? null]))
}

/**
 * `accept()` may publish the Host frame before the query plane has enriched
 * proposal batches with source integrity. Carry the richer same-revision
 * batches forward; a later query frame can then refresh them.
 */
function carryBatchIntegrity(next: CharterView, current: CharterView): CharterView {
  if (next.proposalBatches === undefined || current.proposalBatches === undefined) return next
  const previous = new Map(current.proposalBatches.map(batch => [batch.id, batch]))
  let changed = false
  const proposalBatches = next.proposalBatches.map(batch => {
    if (batch.sourceIntegrity !== undefined) return batch
    const earlier = previous.get(batch.id)
    if (earlier?.sourceIntegrity === undefined) return batch
    changed = true
    return { ...batch, sourceIntegrity: earlier.sourceIntegrity }
  })
  return changed ? { ...next, proposalBatches } : next
}

export class CharterSessionSource implements CharterSource {
  private state = INITIAL_STATE
  private readonly listeners = new Set<() => void>()
  private summaryStream: RemoteStream<CharterSummaryFrame> | undefined
  private stream: RemoteStream<CharterFrame> | undefined
  private snapshotStream: RemoteSnapshotStream<CharterSnapshotFrame, CharterChangedFrame> | undefined
  private viewRefresh = 0
  private remote: CharterRemote | undefined
  /** Attach that has been requested but does not own the stream yet (an earlier dispose is pending). */
  private pendingRemote: CharterRemote | undefined
  private attachGeneration = 0
  /** A Host without bootstrapDraft (or one that failed method-level) stays on the legacy path for this source. */
  private structuredBootstrapUnavailable = false
  private draftTargetLanguage: 'zh' | 'en' | undefined
  /** Delta-collection poll throttle state (0.4.0; Host stays authoritative). */
  private deltaPollAt = 0
  private deltaPolling = false
  private deltaTimer: ReturnType<typeof setInterval> | undefined
  private connection = 0
  private readonly connectionListeners = new Set<() => void>()
  private watchdog: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly ctx: ClientContext,
    readonly sessionId: SessionId,
    options: { readonly attachTimeoutMs?: number } = {},
  ) {
    this.attachTimeoutMs = options.attachTimeoutMs ?? ATTACH_TIMEOUT_MS
  }

  private readonly attachTimeoutMs: number

  /** Monotonic connection epoch: attach/detach/retry each start a new one. */
  get connectionGeneration(): number {
    return this.connection
  }

  /**
   * Observe connection-epoch changes so in-flight draft requests sent through
   * a previous connection cannot mutate the current draft.
   */
  onConnectionChange(listener: () => void): () => void {
    this.connectionListeners.add(listener)
    return () => { this.connectionListeners.delete(listener) }
  }

  readonly getSnapshot = (): CharterClientState => this.state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  readonly bootstrap = async (): Promise<CharterBootstrapResult> => {
    const remote = this.remote
    if (remote === undefined) return { available: false, reason: 'unavailable' }
    const active = (() => {
      try {
        return (this.ctx.locale as unknown as { getLocale?: () => { active?: string } }).getLocale?.().active
      } catch {
        return undefined
      }
    })()
    const base = active?.toLowerCase().split(/[-_]/u)[0]
    const targetLanguage = base === 'zh' || base === 'en' ? base : undefined
    this.draftTargetLanguage = targetLanguage
    const draft = (remote as unknown as {
      bootstrapDraft?: (request: {
        readonly sessionId: SessionId
        readonly targetLanguage?: 'zh' | 'en'
        readonly awaitTranslation?: boolean
      }) => Promise<{ ok: true; value: CharterBootstrapDraftResult } | { ok: false; error: unknown }>
    }).bootstrapDraft
    if (!this.structuredBootstrapUnavailable && typeof draft === 'function') {
      let response: { ok: true; value: CharterBootstrapDraftResult } | { ok: false; error: unknown }
      try {
        response = await draft({
          sessionId: this.sessionId,
          ...(targetLanguage === undefined ? {} : { targetLanguage }),
          awaitTranslation: false,
        })
      } catch {
        // Method-level transport/shape failure: permanently fall back for this source.
        this.structuredBootstrapUnavailable = true
        response = { ok: false, error: undefined }
      }
      if (response.ok) {
        if (!response.value.available) return response.value
        return { available: true, proposal: response.value.proposal }
      }
      if (response.error !== undefined) throw response.error
      this.structuredBootstrapUnavailable = true
    }
    const result = await remote.bootstrap(this.sessionId)
    if (!result.ok) throw result.error
    return result.value
  }

  /**
   * Resolve the deferred language normalization for the current draft.
   *
   * The initial `bootstrap` returns the source draft immediately; the Pane
   * calls this in the background and replaces the draft only while it is still
   * pristine. Old Hosts without this method return undefined.
   */
  readonly localizeBootstrap = async (): Promise<CharterBootstrapDraftResult | undefined> => {
    const remote = this.remote
    if (remote === undefined) return undefined
    const draft = (remote as unknown as {
      bootstrapDraft?: (request: {
        readonly sessionId: SessionId
        readonly targetLanguage?: 'zh' | 'en'
        readonly awaitTranslation?: boolean
      }) => Promise<{ ok: true; value: CharterBootstrapDraftResult } | { ok: false; error: unknown }>
    }).bootstrapDraft
    if (typeof draft !== 'function' || this.structuredBootstrapUnavailable) return undefined
    try {
      const response = await draft({
        sessionId: this.sessionId,
        ...(this.draftTargetLanguage === undefined ? {} : { targetLanguage: this.draftTargetLanguage }),
        awaitTranslation: true,
      })
      return response.ok ? response.value : undefined
    } catch {
      return undefined
    }
  }

  /** Calibration only supports the same zh/en target whitelist as extraction. */
  private calibrationLocale(): 'zh' | 'en' | undefined {
    const active = (() => {
      try {
        return (this.ctx.locale as unknown as { getLocale?: () => { active?: string } }).getLocale?.().active
      } catch {
        return undefined
      }
    })()
    const base = active?.toLowerCase().split(/[-_]/u)[0]
    return base === 'en' ? 'en' : base === 'zh' ? 'zh' : undefined
  }

  /** Read the optional calibration capability without affecting the draft. */
  readonly calibrationStatus = async (): Promise<CharterCalibrationStatusResult | undefined> => {
    const remote = this.remote
    if (remote === undefined) return undefined
    // Do not advertise calibration when the active UI locale is outside the
    // zh/en target whitelist; source text is passed through unchanged.
    if (this.calibrationLocale() === undefined) return undefined
    const method = (remote as unknown as {
      calibrationStatus?: (request: { readonly sessionId: SessionId }) => Promise<{ ok: true; value: CharterCalibrationStatusResult } | { ok: false; error: unknown }>
    }).calibrationStatus
    if (typeof method !== 'function') return undefined
    try {
      const result = await method({ sessionId: this.sessionId })
      return result.ok ? result.value : undefined
    } catch {
      return undefined
    }
  }

  /** Run the optional one-shot calibration against the current structured draft handle. */
  readonly calibrateBootstrap = async (request: {
    readonly draftHandle: string
    readonly consentVersion: number
    readonly effort?: string
    readonly awaitCalibration?: boolean
  }): Promise<CharterCalibrationResult | undefined> => {
    const remote = this.remote
    if (remote === undefined) return undefined
    const locale = this.calibrationLocale()
    if (locale === undefined) return undefined
    const method = (remote as unknown as {
      calibrateBootstrap?: (request: {
        readonly sessionId: SessionId
        readonly draftHandle: string
        readonly locale: 'zh' | 'en'
        readonly effort?: string
        readonly consentVersion: number
        readonly awaitCalibration?: boolean
      }) => Promise<{ ok: true; value: CharterCalibrationResult | import('../host/types.js').CharterCalibrationFailure } | { ok: false; error: unknown }>
    }).calibrateBootstrap
    if (typeof method !== 'function') return undefined
    const result = await method({
      sessionId: this.sessionId,
      locale,
      ...request,
    }).catch((error: unknown) => { throw calibrationCallError(error) })
    if (!result.ok) throw calibrationCallError(result.error)
    if ('ok' in result.value && result.value.ok === false) {
      throw calibrationCallError(result.value)
    }
    return result.value as CharterCalibrationResult
  }

  readonly edit = async (request: CharterEditRequest): Promise<CharterEditResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.edit(request)
    if (!result.ok) throw result.error
    return result.value
  }

  readonly applyBootstrap = async (request: CharterBootstrapApplyRequest): Promise<CharterEditResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.applyBootstrap(request)
    if (!result.ok) throw result.error
    return result.value
  }

  /** 0.4.0 E2/E3: pending progress proposals (bounded, newest last). */
  readonly deltaStatus = async (): Promise<import('../host/types.js').CharterDeltaStatusResult | undefined> => {
    const remote = this.remote
    if (remote === undefined || typeof (remote as unknown as { deltaStatus?: unknown }).deltaStatus !== 'function') return undefined
    const result = await (remote as unknown as {
      deltaStatus: (request: { readonly sessionId: SessionId }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterDeltaStatusResult }
        | { readonly ok: false; readonly error: unknown }
      >
    }).deltaStatus({ sessionId: this.sessionId }).catch(() => undefined)
    if (result === undefined || !result.ok) return undefined
    return result.value
  }

  readonly collectDelta = async (targetLanguage?: 'zh' | 'en'): Promise<import('../host/types.js').CharterDeltaCollectResult | undefined> => {
    return this.invokeCollectDelta(targetLanguage, false)
  }

  /** Explicit user retry: overrides the backoff window and the attempt cap. */
  readonly retryCollectDelta = async (targetLanguage?: 'zh' | 'en'): Promise<import('../host/types.js').CharterDeltaCollectResult | undefined> => {
    return this.invokeCollectDelta(targetLanguage, true)
  }

  private invokeCollectDelta = async (targetLanguage: 'zh' | 'en' | undefined, retry: boolean): Promise<import('../host/types.js').CharterDeltaCollectResult | undefined> => {
    const remote = this.remote
    if (remote === undefined || typeof (remote as unknown as { collectDelta?: unknown }).collectDelta !== 'function') return undefined
    const resolvedTarget = (() => {
      if (targetLanguage !== undefined) return targetLanguage
      const active = (() => {
        try {
          return (this.ctx.locale as unknown as { getLocale?: () => { active?: string } }).getLocale?.().active
        } catch {
          return undefined
        }
      })()
      const base = active?.toLowerCase().split(/[-_]/u)[0]
      return base === 'zh' || base === 'en' ? base : undefined
    })()
    const result = await (remote as unknown as {
      collectDelta: (request: { readonly sessionId: SessionId; readonly targetLanguage?: 'zh' | 'en' }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterDeltaCollectResult }
        | { readonly ok: false; readonly error: unknown }
      >
    }).collectDelta({ sessionId: this.sessionId, ...(resolvedTarget === undefined ? {} : { targetLanguage: resolvedTarget }), ...(retry ? { retry: true } : {}) }).catch(() => undefined)
    if (result === undefined || !result.ok) return undefined
    return result.value
  }

  readonly progressProposals = async (): Promise<import('../core/schemas.js').ProgressProposal[]> => {
    const remote = this.remote
    if (remote === undefined || typeof (remote as unknown as { progressProposals?: unknown }).progressProposals !== 'function') return []
    const result = await (remote as unknown as {
      progressProposals: (request: { readonly sessionId: SessionId }) => Promise<
        | { readonly ok: true; readonly value: { readonly proposals: import('../core/schemas.js').ProgressProposal[] } }
        | { readonly ok: false; readonly error: unknown }
      >
    }).progressProposals({ sessionId: this.sessionId }).catch(() => undefined)
    if (result === undefined || !result.ok) return []
    return result.value.proposals
  }

  /** 0.4.0 E1: deterministic execution diagnostics (stall + ready queue). */
  readonly executionDiagnostics = async (): Promise<import('../host/types.js').CharterExecutionDiagnosticsResult | undefined> => {
    const remote = this.remote
    if (remote === undefined || typeof (remote as unknown as { executionDiagnostics?: unknown }).executionDiagnostics !== 'function') return undefined
    const result = await (remote as unknown as {
      executionDiagnostics: (request: { readonly sessionId: SessionId }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterExecutionDiagnosticsResult }
        | { readonly ok: false; readonly error: unknown }
      >
    }).executionDiagnostics({ sessionId: this.sessionId }).catch(() => undefined)
    if (result === undefined || !result.ok) return undefined
    return result.value
  }

  /** 0.4.0 E5: manual bounded history scan (opt-in on the Host). */
  readonly scanHistory = async (targetLanguage?: 'zh' | 'en'): Promise<import('../host/types.js').CharterHistoryScanResult | undefined> => {
    const remote = this.remote
    if (remote === undefined || typeof (remote as unknown as { scanHistory?: unknown }).scanHistory !== 'function') return undefined
    const resolvedTarget = (() => {
      if (targetLanguage !== undefined) return targetLanguage
      const active = (() => {
        try {
          return (this.ctx.locale as unknown as { getLocale?: () => { active?: string } }).getLocale?.().active
        } catch {
          return undefined
        }
      })()
      const base = active?.toLowerCase().split(/[-_]/u)[0]
      return base === 'zh' || base === 'en' ? base : undefined
    })()
    const result = await (remote as unknown as {
      scanHistory: (request: { readonly sessionId: SessionId; readonly targetLanguage?: 'zh' | 'en' }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterHistoryScanResult }
        | { readonly ok: false; readonly error: unknown }
      >
    }).scanHistory({ sessionId: this.sessionId, ...(resolvedTarget === undefined ? {} : { targetLanguage: resolvedTarget }) }).catch(() => undefined)
    if (result === undefined || !result.ok) return undefined
    return result.value
  }

  /** 0.4.0 E5: apply reviewed scan candidates (never self-applying). */
  readonly applyHistoryScan = async (scanRunId: string, refs: readonly string[]): Promise<import('../host/types.js').CharterHistoryApplyResult | undefined> => {
    const remote = this.remote
    if (remote === undefined || typeof (remote as unknown as { applyHistoryScan?: unknown }).applyHistoryScan !== 'function') return undefined
    const result = await (remote as unknown as {
      applyHistoryScan: (request: { readonly sessionId: SessionId; readonly scanRunId: string; readonly refs: readonly string[] }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterHistoryApplyResult }
        | { readonly ok: false; readonly error: unknown }
      >
    }).applyHistoryScan({ sessionId: this.sessionId, scanRunId, refs }).catch(() => undefined)
    if (result === undefined || !result.ok) return undefined
    return result.value
  }

  readonly previewChangeSet = async (
    request: CharterEditRequest,
  ): Promise<CharterChangeSetPreviewResult> => {
    const remote = this.remote
    if (remote === undefined || typeof remote.previewChangeSet !== 'function') {
      return { ok: false, code: 'UNAVAILABLE', message: 'Change Set preview is unavailable.' }
    }
    const result = await remote.previewChangeSet(request)
    if (!result.ok) throw result.error
    return result.value
  }

  readonly sourceIntegrity = async (): Promise<import('../host/types.js').CharterSourceIntegrityResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.sourceIntegrity(this.sessionId)
    if (!result.ok) throw result.error
    return result.value
  }

  readonly runValidators = async (
    requests: readonly import('../host/types.js').CharterValidatorRequest[],
  ): Promise<import('../host/types.js').CharterValidatorRunResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.runValidators({ sessionId: this.sessionId, requests })
    if (!result.ok) throw result.error
    return result.value
  }

  readonly queryMessages = async (): Promise<import('../host/types.js').CharterMessageListResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.queryMessages(this.sessionId)
    if (!result.ok) throw result.error
    return result.value
  }

  readonly proposeMessage = async (
    options: import('../host/types.js').CharterMessageProposalOptions = {},
  ): Promise<CharterEditResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.proposeMessage({ sessionId: this.sessionId, ...options })
    if (!result.ok) throw result.error
    return result.value
  }

  readonly listArchives = async (): Promise<import('../host/types.js').CharterArchiveListResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.listArchives({ sessionId: this.sessionId })
    if (!result.ok) throw result.error
    return result.value
  }

  readonly readArchive = async (key: string): Promise<import('../host/types.js').CharterArchiveReadResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.readArchive({ sessionId: this.sessionId, key })
    if (!result.ok) throw result.error
    return result.value
  }

  readonly exportRecord = async (): Promise<CharterRecordExport> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.exportRecord(this.sessionId)
    if (!result.ok) throw result.error
    return result.value
  }

  readonly initializeRecord = async (
    request: CharterInitializeRequest,
  ): Promise<CharterRecordOperationResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.initializeRecord(request)
    if (!result.ok) throw result.error
    return result.value
  }

  readonly restoreRecord = async (
    request: CharterRestoreRequest,
  ): Promise<CharterRecordOperationResult> => {
    const remote = this.remote
    if (remote === undefined) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Charter connection is unavailable.' }
    }
    const result = await remote.restoreRecord(request)
    if (!result.ok) throw result.error
    return result.value
  }

  readonly projectMemoryList = async (): Promise<import('../host/types.js').CharterProjectMemoryListResult> => {
    const remote = this.remote as unknown as {
      projectMemoryList?: (request: { readonly sessionId: SessionId }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterProjectMemoryListResult }
        | { readonly ok: false; readonly error: unknown }
      >
    } | undefined
    if (remote === undefined || typeof remote.projectMemoryList !== 'function') {
      return { ok: true, available: false, entries: [], limit: 128 }
    }
    const result = await remote.projectMemoryList({ sessionId: this.sessionId })
    if (!result.ok) throw result.error
    return result.value
  }

  readonly projectMemoryPromote = async (itemId: string): Promise<import('../host/types.js').CharterProjectMemoryPromoteResult> => {
    const remote = this.remote as unknown as {
      projectMemoryPromote?: (request: { readonly sessionId: SessionId; readonly itemId: string }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterProjectMemoryPromoteResult }
        | { readonly ok: false; readonly error: unknown }
      >
    } | undefined
    if (remote === undefined || typeof remote.projectMemoryPromote !== 'function') {
      return { ok: false, code: 'UNAVAILABLE', message: 'Project memory is unavailable on this Host.' }
    }
    const result = await remote.projectMemoryPromote({ sessionId: this.sessionId, itemId })
    if (!result.ok) throw result.error
    return result.value
  }

  readonly projectMemoryRemove = async (entryId: string): Promise<import('../host/types.js').CharterProjectMemoryRemoveResult> => {
    const remote = this.remote as unknown as {
      projectMemoryRemove?: (request: { readonly sessionId: SessionId; readonly entryId: string }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterProjectMemoryRemoveResult }
        | { readonly ok: false; readonly error: unknown }
      >
    } | undefined
    if (remote === undefined || typeof remote.projectMemoryRemove !== 'function') {
      return { ok: false, code: 'UNAVAILABLE', message: 'Project memory is unavailable on this Host.' }
    }
    const result = await remote.projectMemoryRemove({ sessionId: this.sessionId, entryId })
    if (!result.ok) throw result.error
    return result.value
  }

  readonly accept = (view: CharterView): void => {
    if (view.sessionId !== this.sessionId) return
    this.publishIfNewer(view)
  }

  readonly retry = (): void => {
    // A stream that ended/failed is terminal: it was disposed and cleared so
    // this path recreates the Remote watch instead of restarting an aborted
    // lifetime. A genuinely live stream may restart in place.
    if (this.summaryStream !== undefined) {
      this.bumpConnection()
      this.publish({ ...this.state, status: 'connecting', error: null })
      this.armWatchdog(this.attachGeneration)
      this.summaryStream.restart()
      return
    }
    if (this.snapshotStream !== undefined) {
      this.bumpConnection()
      this.publish({ ...this.state, status: 'connecting', error: null })
      this.armWatchdog(this.attachGeneration)
      this.snapshotStream.restart()
      return
    }
    if (this.remote !== undefined) {
      this.attach(this.remote)
    }
  }

  attach(remote: CharterRemote): void {
    // A duplicate attach while the same stream is live is a no-op; bumping the
    // generation first would make that healthy stream's callbacks look stale.
    if (this.remote === remote && (this.summaryStream !== undefined || this.snapshotStream !== undefined)) return
    const generation = ++this.attachGeneration
    // Record the requested remote before the dispose resolves: a detach that
    // arrives while this attach is pending must be able to cancel it.
    this.pendingRemote = remote
    this.bumpConnection()
    void this.stop().then(() => {
      if (generation !== this.attachGeneration) return
      this.pendingRemote = undefined
      this.remote = remote
      this.publish({ ...this.state, status: 'connecting', error: null })
      if (typeof remote.watchSummary === 'function') {
        const stream = this.ctx.remote.$stream<CharterSummaryFrame>({
          name: `dsh-charter:${this.sessionId}`,
          open: signal => remote.watchSummary(this.sessionId, signal),
          ended: accepted => new Error(
            accepted
              ? 'Charter summary stream ended after its snapshot.'
              : 'Charter summary stream ended before its snapshot.',
          ),
        })
        this.summaryStream = stream
        this.armWatchdog(generation)
        void this.consumeSummaryStream(stream, remote, generation)
        // P0-2: the summary stream only ticks on charter writes — compaction
        // alone produces no frame. Poll the Host deltaStatus on a timer so a
        // mounted Pane still triggers collection while attached (E0 Q10
        // documented boundary).
        this.deltaTimer = setInterval(() => {
          if (generation !== this.attachGeneration) return
          void this.pollDelta(remote)
        }, 30_000)
        void this.pollDelta(remote)
        return
      }
      // Compatibility with an older Host that only exposes the full view stream.
      const stream = this.ctx.remote.$stream<CharterFrame>({
        name: `dsh-charter:${this.sessionId}`,
        open: signal => remote.watch(this.sessionId, signal),
        ended: accepted => new Error(
          accepted
            ? 'Charter stream ended after its snapshot.'
            : 'Charter stream ended before its snapshot.',
        ),
      })
      const snapshots = new RemoteSnapshotStream<CharterSnapshotFrame, CharterChangedFrame>(stream, {
        name: `dsh-charter:${this.sessionId}`,
        isSnapshot: (frame): frame is CharterSnapshotFrame => frame.type === 'snapshot',
        replace: frame => {
          if (generation !== this.attachGeneration) return
          this.publishIfNewer(frame.value)
        },
        update: frame => {
          if (generation !== this.attachGeneration) return
          this.publishIfNewer(frame.value)
        },
        failed: error => {
          if (generation !== this.attachGeneration) return
          this.terminateStream(generation, error)
        },
      })
      this.stream = stream
      this.snapshotStream = snapshots
      this.armWatchdog(generation)
      snapshots.start()
    }).catch(error => {
      if (generation !== this.attachGeneration) return
      this.pendingRemote = undefined
      this.publish({ ...this.state, status: 'error', error: messageOf(error), errorKind: classifyConnectionError(error) })
    })
  }

  detach(remote: CharterRemote): void {
    // A detach can cancel an attach that is still waiting for the previous
    // stream to dispose, before that attach owns `this.remote`.
    const cancelsPending = this.pendingRemote === remote
    if (this.remote !== remote && !cancelsPending) return
    const generation = ++this.attachGeneration
    this.bumpConnection()
    this.pendingRemote = undefined
    // The cancelled pending attach would have owned this remote after dispose;
    // without it the source is detached, so no older remote may leak through.
    this.remote = undefined
    void this.stop().finally(() => {
      // A later attach owns the state after this detach.
      if (generation !== this.attachGeneration) return
      this.publish({ ...this.state, status: 'error', error: 'Charter connection is unavailable.', errorKind: 'disconnected' })
    })
  }

  async dispose(): Promise<void> {
    this.attachGeneration += 1
    this.bumpConnection()
    this.remote = undefined
    this.pendingRemote = undefined
    await this.stop()
    this.listeners.clear()
    this.connectionListeners.clear()
  }

  private bumpConnection(): void {
    this.connection += 1
    for (const listener of [...this.connectionListeners]) listener()
  }

  private async consumeSummaryStream(
    stream: RemoteStream<CharterSummaryFrame>,
    remote: CharterRemote,
    generation: number,
  ): Promise<void> {
    try {
      for await (const item of stream) {
        if (generation !== this.attachGeneration) return
        item.accept()
        await this.refreshViewFromSummary(remote, item.value.value, generation)
        if (generation !== this.attachGeneration) return
        void this.pollDelta(remote)
      }
    } catch (error) {
      if (generation !== this.attachGeneration) return
      this.terminateStream(generation, error)
    } finally {
      if (generation === this.attachGeneration) {
        this.deltaPollAt = 0
        if (this.deltaTimer !== undefined) {
          clearInterval(this.deltaTimer)
          this.deltaTimer = undefined
        }
      }
    }
  }

  /**
   * 0.4.0 compaction-delta trigger (E0 Q10): the client only probes and calls;
   * the Host is authoritative for the watermark, single-flight, budgets and
   * backoff. Deposits publish a new summary frame, which re-renders Review
   * Center and re-runs this probe for the next unseen summary.
   */
  private readonly pollDelta = async (remote: CharterRemote): Promise<void> => {
    const now = Date.now()
    if (this.deltaPolling || now - this.deltaPollAt < 5_000) return
    this.deltaPollAt = now
    const probes = remote as unknown as {
      deltaStatus?: (request: { readonly sessionId: SessionId }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterDeltaStatusResult }
        | { readonly ok: false; readonly error: unknown }
      >
      collectDelta?: (request: { readonly sessionId: SessionId; readonly targetLanguage?: 'zh' | 'en' }) => Promise<
        | { readonly ok: true; readonly value: import('../host/types.js').CharterDeltaCollectResult }
        | { readonly ok: false; readonly error: unknown }
      >
    }
    const status = probes.deltaStatus
    const collect = probes.collectDelta
    if (typeof status !== 'function' || typeof collect !== 'function') return
    let probe: import('../host/types.js').CharterDeltaStatusResult | undefined
    try {
      const result = await status.call(remote, { sessionId: this.sessionId })
      if (result.ok) probe = result.value
    } catch {
      return
    }
    if (probe === undefined || probe.ok === false) return
    const delta = probe.delta
    if (delta.pending || delta.degraded !== undefined) return
    // watermark is the next seq to collect; caught up means latest < watermark.
    if (delta.latestSummarySeq < delta.watermarkSeq) return
    this.deltaPolling = true
    try {
      const active = (() => {
        try {
          return (this.ctx.locale as unknown as { getLocale?: () => { active?: string } }).getLocale?.().active
        } catch {
          return undefined
        }
      })()
      const base = active?.toLowerCase().split(/[-_]/u)[0]
      const targetLanguage = base === 'zh' || base === 'en' ? base : undefined
      await collect.call(remote, { sessionId: this.sessionId, ...(targetLanguage === undefined ? {} : { targetLanguage }) })
    } catch {
      // Deposit failures are surfaced by the Host (degraded status + notices).
    } finally {
      this.deltaPolling = false
    }
  }

  private async refreshViewFromSummary(
    remote: CharterRemote,
    summary: CharterSummary,
    generation: number,
  ): Promise<void> {
    const refresh = ++this.viewRefresh
    const items: import('../core/schemas.js').CharterItem[] = []
    let itemCursor: string | undefined
    do {
      const page = await remote.queryItems({
        sessionId: this.sessionId,
        limit: 100,
        ...(itemCursor === undefined ? {} : { cursor: itemCursor }),
      })
      if (!page.ok) throw page.error
      const value = page.value
      if (!value.ok) throw new Error(value.message)
      items.push(...value.items)
      itemCursor = value.nextCursor
    } while (itemCursor !== undefined)
    const batchById = new Map<string, NonNullable<CharterView['proposalBatches']>[number]>()
    let proposalCursor: string | undefined
    do {
      const page = await remote.queryProposals(this.sessionId, {
        limit: 64,
        ...(proposalCursor === undefined ? {} : { cursor: proposalCursor }),
      })
      if (!page.ok) throw page.error
      const value = page.value
      if (!value.ok) throw new Error(value.message)
      for (const batch of value.batches as unknown as NonNullable<CharterView['proposalBatches']>) {
        batchById.set(batch.id, batch)
      }
      proposalCursor = value.nextCursor
    } while (proposalCursor !== undefined)
    const objectiveBysId = new Map<string, import('../core/schemas.js').ObjectiveProposal>()
    let objectiveCursor: string | undefined
    do {
      const page = await remote.queryProposals(this.sessionId, {
        limit: 64,
        ...(objectiveCursor === undefined ? {} : { objectiveCursor }),
      })
      if (!page.ok) throw page.error
      const value = page.value
      if (!value.ok) throw new Error(value.message)
      for (const proposal of value.objectiveProposals) objectiveBysId.set(proposal.id, proposal)
      objectiveCursor = value.nextObjectiveCursor
    } while (objectiveCursor !== undefined)
    const batches = [...batchById.values()]
    const objectiveProposals = [...objectiveBysId.values()]
    if (generation !== this.attachGeneration || refresh !== this.viewRefresh) return
    const view: CharterView = {
      status: summary.status,
      sessionId: this.sessionId,
      revision: summary.revision,
      objective: summary.objective,
      items,
      promptText: summary.promptText,
      promptDigest: summary.promptDigest,
      limits: summary.limits,
      overBudget: summary.overBudget,
      ...(summary.lifecycle === undefined ? {} : { lifecycle: summary.lifecycle }),
      ...(summary.recordState === undefined ? {} : { recordState: summary.recordState }),
      ...(summary.capabilities === undefined ? {} : { capabilities: summary.capabilities }),
      ...(summary.message === undefined ? {} : { message: summary.message }),
      ...(batches.length === 0 ? {} : { proposalBatches: batches }),
      ...(objectiveProposals.length === 0 ? {} : { objectiveProposals }),
    }
    this.publishIfNewer(view)
  }

  private publishIfNewer(view: CharterView): void {
    if (view.sessionId !== this.sessionId) return
    const current = this.state.view
    const merged = current !== null && current.revision === view.revision
      && current.lifecycle === view.lifecycle
      ? carryBatchIntegrity(view, current)
      : view
    // First introduction of a lifecycle (old Host view without a fingerprint,
    // then a reconnected new Host view) is authoritative too.
    const lifecycleChanged = current !== null
      && view.lifecycle !== undefined
      && current.lifecycle !== view.lifecycle
    // A new lifecycle is authoritative regardless of revision: its revision
    // counter restarts at 0, so revision-only monotonic filtering would drop it.
    if (current !== null && !lifecycleChanged && view.revision < current.revision) {
      // A `ready` snapshot must never roll back an accepted revision. An
      // authoritative availability demotion (for example the record becoming
      // unreadable) must still reach the Pane; `initializing` frames from a
      // new generation are not authoritative and are ignored here.
      if (view.status !== 'unavailable') return
    }
    const sameView = current !== null
      && !lifecycleChanged
      && merged.revision === current.revision
      && merged.status === current.status
      && merged.promptDigest === current.promptDigest
      && merged.message === current.message
      && merged.overBudget === current.overBudget
      && JSON.stringify(merged.limits) === JSON.stringify(current.limits)
      && JSON.stringify(merged.recordState ?? null) === JSON.stringify(current.recordState ?? null)
      && JSON.stringify(merged.capabilities ?? null) === JSON.stringify(current.capabilities ?? null)
      && batchIntegrityOf(merged) === batchIntegrityOf(current)
    // Connection readiness is separate from business-data dedupe. A retry or
    // reattach that delivers the same view must still recover `ready` (and
    // clear the first-frame watchdog); an already-ready pane with the identical
    // view is the only case that needs no publish.
    if (sameView && this.state.status === 'ready' && this.state.error === null) return
    this.clearWatchdog()
    this.publish({ status: 'ready', view: merged, error: null })
  }

  private publish(state: CharterClientState): void {
    this.state = state
    for (const listener of [...this.listeners]) listener()
  }

  private armWatchdog(generation: number): void {
    this.clearWatchdog()
    this.watchdog = setTimeout(() => {
      if (generation !== this.attachGeneration || this.state.status === 'ready') return
      this.publish({
        ...this.state,
        status: 'error',
        error: 'Charter connection timed out before the first snapshot.',
        errorKind: 'timeout',
      })
    }, this.attachTimeoutMs)
    this.watchdog.unref?.()
  }

  private clearWatchdog(): void {
    if (this.watchdog === undefined) return
    clearTimeout(this.watchdog)
    this.watchdog = undefined
  }

  /** A snapshot stream ended or failed: it is terminal and must be recreated. */
  private terminateStream(generation: number, error: unknown): void {
    if (generation !== this.attachGeneration) return
    const summaryStream = this.summaryStream
    const snapshots = this.snapshotStream
    const stream = this.stream
    this.summaryStream = undefined
    this.snapshotStream = undefined
    this.stream = undefined
    this.clearWatchdog()
    // Advance the connection epoch *before* publishing the error: controller
    // listeners invalidate in-flight draft requests and keep the mutation id
    // for a retry, while a late result from the dead stream must fail the
    // source-generation guards and can never publish ready/clear the draft.
    this.bumpConnection()
    this.publish({ ...this.state, status: 'error', error: messageOf(error), errorKind: classifyConnectionError(error, 'disconnected') })
    if (snapshots !== undefined) void snapshots.dispose().catch(() => undefined)
    else void (summaryStream ?? stream)?.dispose().catch(() => undefined)
  }

  private async stop(): Promise<void> {
    this.clearWatchdog()
    // The delta poll timer must not outlive the attach: an orphaned interval
    // would keep calling a stale remote after detach/reattach cycles.
    if (this.deltaTimer !== undefined) {
      clearInterval(this.deltaTimer)
      this.deltaTimer = undefined
    }
    this.deltaPollAt = 0
    this.deltaPolling = false
    const summaryStream = this.summaryStream
    const snapshots = this.snapshotStream
    const stream = this.stream
    this.summaryStream = undefined
    this.snapshotStream = undefined
    this.stream = undefined
    this.viewRefresh += 1
    if (snapshots !== undefined) await snapshots.dispose()
    else if (summaryStream !== undefined) await summaryStream.dispose()
    else if (stream !== undefined) await stream.dispose()
  }
}

/** One view binding's claim on a shared per-Session source. */
export interface CharterSourceLease {
  readonly source: CharterSessionSource
  /** Idempotent: only this lease counts, and only the last lease disposes the source. */
  readonly release: () => void
}

interface SourceEntry {
  readonly source: CharterSessionSource
  refs: number
}

export interface CharterViewLease {
  readonly source: CharterSessionSource
  readonly draft: CharterDraft
  readonly release: () => void
}

export class CharterClientController {
  private remote: CharterRemote | undefined
  private readonly sources = new Map<SessionId, SourceEntry>()
  private readonly drafts = new Map<SessionId, CharterDraft>()
  private readonly draftTouched = new Map<SessionId, number>()
  private static readonly MAX_DRAFTS = 16
  private static readonly DRAFT_IDLE_MS = 30 * 60 * 1000

  constructor(private readonly ctx: ClientContext) {}

  /**
   * Reclaim only empty drafts. Staged ops, editor text, and reviewed history
   * drafts are user work and are never silently evicted by idle time or LRU;
   * the map may therefore exceed MAX_DRAFTS while those drafts exist.
   */
  private collectIdleDrafts(): void {
    const now = Date.now()
    for (const [id, draft] of [...this.drafts.entries()]) {
      if ((this.sources.get(id)?.refs ?? 0) > 0 || !draft.isEmpty) continue
      const touched = this.draftTouched.get(id) ?? 0
      if (now - touched < CharterClientController.DRAFT_IDLE_MS) continue
      this.drafts.delete(id)
      this.draftTouched.delete(id)
      draft.dispose()
    }
  }

  draftFor(sessionId: SessionId): CharterDraft {
    this.collectIdleDrafts()
    this.draftTouched.set(sessionId, Date.now())
    const existing = this.drafts.get(sessionId)
    if (existing !== undefined) {
      this.drafts.delete(sessionId)
      this.drafts.set(sessionId, existing)
      return existing
    }
    const draft = new CharterDraft(sessionId, () => this.sources.get(sessionId)?.source)
    this.drafts.set(sessionId, draft)
    while (this.drafts.size > CharterClientController.MAX_DRAFTS) {
      const victim = [...this.drafts.entries()].find(([id, draft]) =>
        (this.sources.get(id)?.refs ?? 0) === 0 && draft.isEmpty)
      if (victim === undefined) break
      this.drafts.delete(victim[0])
      this.draftTouched.delete(victim[0])
      victim[1].dispose()
    }
    return draft
  }

  /**
   * Acquire the source for one view binding.
   *
   * Several bindings (two panes, a re-created slot, a session switch) may
   * share one Session. A bare session id is not a safe release credential:
   * only the owning lease may release, and disposal happens when the last lease
   * is gone.
   */
  acquire(sessionId: SessionId): CharterViewLease {
    let entry = this.sources.get(sessionId)
    if (entry === undefined) {
      // A new source instance invalidates in-flight results from the previous
      // one, while preserving staged content for an idempotent retry.
      this.drafts.get(sessionId)?.invalidateSource()
      const source = new CharterSessionSource(this.ctx, sessionId)
      source.onConnectionChange(() => { this.drafts.get(sessionId)?.invalidateSource() })
      entry = { source, refs: 0 }
      this.sources.set(sessionId, entry)
      if (this.remote !== undefined) entry.source.attach(this.remote)
    }
    entry.refs += 1
    const held = entry
    const draft = this.draftFor(sessionId)
    let released = false
    return {
      source: held.source,
      draft,
      release: () => {
        if (released) return
        released = true
        const current = this.sources.get(sessionId)
        // A later acquire cycle owns a different entry; this lease is no-op.
        if (current !== held) return
        current.refs -= 1
        if (current.refs > 0) return
        this.sources.delete(sessionId)
        const draft = this.drafts.get(sessionId)
        if (draft !== undefined) {
          draft.invalidateSource()
          if (draft.isEmpty) {
            this.drafts.delete(sessionId)
            this.draftTouched.delete(sessionId)
            draft.dispose()
          }
        }
        void current.source.dispose()
      },
    }
  }

  attach(remote: CharterRemote): void {
    this.remote = remote
    for (const entry of this.sources.values()) entry.source.attach(remote)
  }

  detach(remote: CharterRemote): void {
    if (this.remote !== remote) return
    this.remote = undefined
    for (const entry of this.sources.values()) entry.source.detach(remote)
  }

  async dispose(): Promise<void> {
    this.remote = undefined
    for (const draft of this.drafts.values()) draft.dispose()
    this.drafts.clear()
    await Promise.all([...this.sources.values()].map(entry => entry.source.dispose()))
    this.sources.clear()
  }
}
