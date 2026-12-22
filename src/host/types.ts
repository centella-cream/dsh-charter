import type {
  CharterActor,
  ProposalBatch,
  CharterEditRequest,
  CharterInitializeRequest,
  CharterItem,
  CharterObjective,
  CharterRecordArchive,
  CharterRestoreRequest,
  CharterSnapshot,
} from '../core/schemas.js'
import type { CharterErrorCode } from '../core/errors.js'
import type { ItemQueryFailure, ItemQueryPage } from '../core/query.js'

export interface CharterViewLimits {
  readonly maxPromptBytes: number
  readonly maxObjectiveBytes: number
  readonly maxItemBytes: number
  readonly maxItems: number
  readonly maxPendingItems: number
  readonly maxOps: number
  /** One Session record including bounded history/mutation receipts. */
  readonly maxRecordBytes: number
  /** Bounded initialize/restore receipts kept in the record. */
  readonly maintenanceLimit?: number | undefined
  /** Complete recovery-archive budget (business admission, not transport). */
  readonly maxRecoveryBytes?: number | undefined
}

/** Host-derived record health. Never persisted in the record. */
export type CharterRecordState =
  | {
      readonly kind: 'healthy'
      readonly recordDigest: `sha256:${string}`
    }
  | {
      readonly kind: 'absent-unconfirmed'
      readonly source: 'resume' | 'clear' | 'compact' | 'reattach' | 'unknown'
    }
  | {
      readonly kind: 'invalid'
      readonly reason: 'schema' | 'consistency'
      readonly recordDigest: `sha256:${string}`
      readonly observedRevision?: number | undefined
      readonly recoverable: boolean
    }
  | {
      readonly kind: 'invalid'
      readonly reason: 'future-schema'
      readonly recordDigest: `sha256:${string}`
      readonly observedRevision?: number | undefined
      readonly recoverable: false
    }
  | {
      readonly kind: 'lifecycle-mismatch'
      readonly recordDigest: `sha256:${string}`
    }
  | {
      readonly kind: 'unknown'
      readonly reason: 'initializing' | 'storage-unavailable' | 'legacy-host'
    }
  | {
      readonly kind: 'write-uncertain'
      readonly operation: 'startup' | 'edit' | 'initialize' | 'restore'
      readonly lastKnownRecordDigest?: `sha256:${string}` | undefined
    }

export interface CharterViewCapabilities {
  /** Record export/initialize/restore are available on this runtime. */
  readonly recordMaintenance: boolean
  readonly recordMaintenanceReason?: 'runtime' | 'record-limit' | 'legacy-host' | undefined
}

export interface CharterChangeRow {
  readonly mutationId: string
  readonly revision: number
  readonly baseRevision: number
  readonly actor: import('../core/schemas.js').CharterActor
  readonly at: number
  readonly changes: import('../core/schemas.js').CharterChange[]
}

export interface CharterChangeQueryRequest {
  readonly limit?: number | undefined
  readonly cursor?: string | undefined
  readonly changeSetId?: string | undefined
  readonly operationKind?: import('../core/schemas.js').CharterChange['type'] | undefined
  readonly itemId?: string | undefined
  readonly proposalId?: string | undefined
}

export type CharterChangeQueryResult =
  | {
      readonly ok: true
      readonly revision: number
      readonly changes: readonly CharterChangeRow[]
      readonly filterDigest: string
      readonly nextCursor?: string
    }
  | {
      readonly ok: false
      readonly code: 'INVALID_CURSOR' | 'LIMIT_EXCEEDED' | 'NOT_FOUND' | 'UNAVAILABLE' | 'STALE_REVISION'
      readonly message: string
    }

export interface CharterSummary {
  readonly sessionId: string
  readonly revision: number
  readonly objective: import('../core/schemas.js').CharterObjective | null
  readonly limits: CharterViewLimits
  readonly promptText: string
  readonly promptDigest: string
  readonly hasObjective: boolean
  readonly activeItems: number
  readonly pendingItems: number
  readonly historyItems: number
  readonly pendingBatches: number
  readonly promptBytes: number
  readonly overBudget: boolean
  readonly lifecycle?: string
  readonly recordState?: CharterRecordState
  readonly message?: string
  readonly status: 'ready' | 'initializing' | 'unavailable'
  readonly recordHealth: 'healthy' | 'invalid' | 'absent' | 'unknown' | 'write-uncertain'
  readonly capabilities: CharterViewCapabilities
}

export type CharterItemQueryRequest = import('../core/query.js').ItemQueryRequest
export type CharterItemQueryResult = ItemQueryPage | ItemQueryFailure

export interface CharterProposalBatchView {
  readonly id: string
  readonly source: import('../core/schemas.js').ProposalSource
  readonly sourceIntegrity: import('../core/source-integrity.js').SourceIntegrity
  readonly capturedAtRevision: number
  readonly candidates: readonly {
    readonly kind: 'item' | 'objective' | 'tombstone'
    readonly id: string
    readonly text?: string
    readonly review?: 'pending' | 'accepted' | 'rejected' | 'purged'
    readonly candidateKind?: 'item' | 'objective'
    readonly disposition?: 'accepted' | 'rejected' | 'purged'
    readonly atRevision?: number
  }[]
}

export interface CharterProposalQueryRequest {
  readonly limit?: number | undefined
  readonly cursor?: string | undefined
  readonly sourceKind?: 'manual' | 'message' | 'compaction-summary' | 'agent-tool' | 'fork' | 'legacy-unknown'
  readonly review?: 'pending' | 'accepted' | 'rejected'
  readonly batchId?: string
  readonly candidateKind?: 'item' | 'objective'
  readonly objectiveCursor?: string | undefined
}

export type CharterProposalQueryResult =
  | {
      readonly ok: true
      readonly revision: number
      readonly batches: readonly CharterProposalBatchView[]
      readonly objectiveProposals: import('../core/schemas.js').ObjectiveProposal[]
      readonly filterDigest: string
      readonly nextCursor?: string
      readonly nextObjectiveCursor?: string
    }
  | {
      readonly ok: false
      readonly code: 'NOT_FOUND' | 'UNAVAILABLE' | 'STALE_REVISION' | 'INVALID_CURSOR' | 'LIMIT_EXCEEDED'
      readonly message: string
    }

export interface CharterView {
  readonly status: 'ready' | 'initializing' | 'unavailable'
  readonly sessionId: string
  readonly revision: number
  readonly objective: CharterObjective | null
  readonly items: CharterItem[]
  readonly promptText: string
  readonly promptDigest: string
  readonly limits: CharterViewLimits
  /** The durable record is valid but exceeds the current budget configuration. */
  readonly overBudget: boolean
  /** Session lifecycle fingerprint; client drafts are bound to it. */
  readonly lifecycle?: string | undefined
  readonly message?: string | undefined
  /** Structured record health (defaults to unknown/legacy-host on old frames). */
  readonly recordState?: CharterRecordState | undefined
  readonly capabilities?: CharterViewCapabilities | undefined
  readonly proposalBatches?: Array<ProposalBatch & {
    /** View-level copy supplied by the client query plane; absent on raw Host frames. */
    readonly sourceIntegrity?: import('../core/source-registry.js').SourceIntegrity
  }> | undefined
  readonly objectiveProposals?: import('../core/schemas.js').ObjectiveProposal[] | undefined
}

/** Export/initialize/restore are maintenance operations, never model tools. */
export type CharterRecordOperationResult =
  | {
      readonly ok: true
      readonly replayed: boolean
      readonly committedRevision: number
      readonly view: CharterView
      readonly changeSet?: {
        readonly summaryDigest: string
        readonly promptChanged: boolean
        readonly metadataOnly: boolean
        readonly before: { readonly revision: number; readonly promptBytes: number; readonly items: number; readonly pendingItems: number }
        readonly after: { readonly revision: number; readonly promptBytes: number; readonly items: number; readonly pendingItems: number }
      }
    }
  | {
      readonly ok: false
      readonly code: CharterErrorCode
      readonly message: string
      readonly view?: CharterView
    }

export interface CharterRecordExportResult {
  readonly ok: true
  readonly filename: string
  readonly archive: CharterRecordArchive
}

export interface CharterRecordExportFailure {
  readonly ok: false
  readonly code: CharterErrorCode
  readonly message: string
}

export type CharterRecordExport = CharterRecordExportResult | CharterRecordExportFailure

export interface CharterMaintenanceInputs {
  readonly actor: CharterActor
}

export type { CharterInitializeRequest, CharterRestoreRequest }

export interface CharterBootstrapSource {
  readonly summarySeq: number
  readonly at: number
  readonly shadowedTokens?: number
}

export interface CharterBootstrapProposal {
  /** Host-issued handle binding the reviewed extraction to apply. */
  readonly draftHandle?: string
  readonly objective: string | null
  readonly invariants: string[]
  readonly deliverables: string[]
  readonly source: CharterBootstrapSource
  /** Structured candidates are present only on the additive `bootstrapDraft` method. */
  readonly items?: readonly CharterBootstrapDraftItem[]
  readonly draftLang?: CharterDraftLanguage
  readonly language?: CharterBootstrapLanguage
  readonly extractorVersion?: 2
}

export type CharterBootstrapResult =
  | { readonly available: true; readonly proposal: CharterBootstrapProposal }
  | {
      readonly available: false
      readonly reason: 'not-live' | 'no-summary' | 'unavailable'
      readonly message?: string
    }

export type CharterDraftLanguage = 'zh' | 'en' | 'mixed'

export interface CharterBootstrapDraftMember {
  readonly ref: string
  readonly text: string
}

export interface CharterBootstrapDraftItem {
  readonly ref: string
  readonly kind: 'objective' | 'invariant' | 'deliverable'
  readonly text: string
  readonly lang: CharterDraftLanguage
  readonly oversized: boolean
  readonly truncatedFrom?: number
  readonly kindConfidence?: 'high' | 'low'
  readonly foldCount?: number
  readonly foldMembers?: readonly CharterBootstrapDraftMember[]
}

export type CharterLanguageStatus = 'source' | 'translated' | 'partial' | 'pending' | 'unavailable' | 'failed' | 'disabled'

export interface CharterBootstrapLanguage {
  readonly requested: 'zh' | 'en' | null
  readonly status: CharterLanguageStatus
  readonly reason?: string
  readonly provider?: string
  readonly model?: string
}

export interface CharterBootstrapDraftProposal extends CharterBootstrapProposal {
  readonly items: readonly CharterBootstrapDraftItem[]
  readonly draftLang: CharterDraftLanguage
  readonly language: CharterBootstrapLanguage
  readonly extractorVersion: 2
}

export type CharterBootstrapDraftResult =
  | { readonly available: true; readonly proposal: CharterBootstrapDraftProposal }
  | {
      readonly available: false
      readonly reason: 'not-live' | 'no-summary' | 'unavailable'
      readonly message?: string
    }

export interface CharterToolItem {
  /**
   * Always present in the bounded `all` debugging view. In the `standing` view
   * it is present on deliverables only: it is the reference space
   * `charter_propose.requires` validates against, and an invariant can never be
   * a prerequisite.
   */
  readonly id?: string
  readonly kind: CharterItem['kind']
  readonly text: string
  /** Present only in the bounded `all` debugging view. */
  readonly review?: CharterItem['review']
  /** Present only in the bounded `all` debugging view. */
  readonly lifecycle?: CharterItem['lifecycle']
  readonly verification: CharterItem['verification']['state']
  /** Present only in the bounded `all` debugging view. */
  readonly verificationBy?: 'user' | 'validator'
  /** Present only in the bounded `all` debugging view. */
  readonly verificationReason?: string
  readonly progress: string | null
  /** Present only in the bounded `all` debugging view. */
  readonly origin?: CharterItem['origin']
  /** Present only in the bounded `all` debugging view. */
  readonly order?: number
  /** Present only in the bounded `all` debugging view. */
  readonly createdRevision?: number
  /** Present only in the bounded `all` debugging view. */
  readonly supersedes?: string
  /** Present only in the bounded `all` debugging view. */
  readonly supersededBy?: string
  /** Dependency key in the bounded `all` debugging view. */
  readonly key?: string | null
  /** Prerequisite dependency keys in the bounded `all` debugging view. */
  readonly requires?: readonly string[]
  /** 0.5.0 v4 read-only fact metadata (present only when set). */
  readonly pinned?: true
  readonly probe?: import('../core/schemas.js').ValidatorSpecSchema
  readonly proposedSupersedes?: string
}

export interface CharterToolView {
  readonly revision: number
  readonly objective: string | null
  readonly items: readonly CharterToolItem[]
  /** Number of historical items omitted from an `all` view (debug cap). */
  readonly truncated: number
  /** `all` only: the objective alone exceeds the tool-response envelope. */
  readonly objectiveTruncated?: boolean
  /** `all` only: opaque cursor for the next page. */
  readonly nextCursor?: string
}

export type CharterEditResult =
  | {
      readonly ok: true
      readonly replayed: boolean
      readonly committedRevision: number
      readonly ids: Readonly<Record<string, string>>
      readonly view: CharterView
      readonly changeSet?: {
        readonly summaryDigest: string
        readonly promptChanged: boolean
        readonly metadataOnly: boolean
        readonly before: { readonly revision: number; readonly promptBytes: number; readonly items: number; readonly pendingItems: number }
        readonly after: { readonly revision: number; readonly promptBytes: number; readonly items: number; readonly pendingItems: number }
      }
    }
  | {
      readonly ok: false
      readonly code: CharterErrorCode
      readonly message: string
      readonly currentRevision?: number
      readonly view?: CharterView
    }

export interface CharterMessageCandidate {
  readonly seq: number
  readonly role: 'user'
  readonly excerpt: string
  /** Full message text when available; bounded by the Host projection cap. */
  readonly text?: string
  /** True when the Host cap clipped the text field. */
  readonly truncated?: boolean
  readonly length: number
  /** Deterministic chatter classification (0.5.0 redesign). */
  readonly chatter?: boolean
  readonly signalHint?: import('../core/chatter-filter.js').SignalHint
}

export interface CharterArchiveEntry {
  readonly key: string
  readonly revision: number
  readonly archivedAt: number
  readonly payloadDigest: string
  readonly recordDigest: string
  readonly lifecycle: string | null
}

export type CharterArchiveListResult =
  | { readonly ok: true; readonly archives: readonly CharterArchiveEntry[]; readonly limit: number }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export type CharterArchiveReadResult =
  | { readonly ok: true; readonly archive: import('../core/schemas.js').CharterRecordArchive }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export type CharterExecutionDiagnosticsResult =
  | {
      readonly ok: true
      readonly stall: {
        readonly revision: number
        readonly lastProgressRevision: number
        readonly signals: readonly { readonly kind: string; readonly sinceRevision: number; readonly detail: string }[]
        readonly pendingBacklog: { readonly count: number; readonly oldestCreatedRevision: number | null; readonly overdue: boolean }
      }
      readonly readyQueueIds: readonly string[]
      readonly unprojectedDecisions: number
      readonly relationCoverage?: { readonly connected: number; readonly isolated: number; readonly ratio: number }
      readonly memorySummary?: {
        readonly decisionsProjected: number
        readonly decisionsCapped: number
        readonly environmentsPinned: number
        readonly environmentsUnpinned: number
        readonly invalidProbes: number
      }
      readonly readinessEnabled: boolean
      readonly historyScan: {
        readonly enabled: boolean
        readonly modelAvailable: boolean
      }
      /** 0.5.1 goal guidance runtime state (optional; absent on older Hosts). */
      readonly guidance?: CharterGuidanceStatus
    }
  | { readonly ok: false; readonly code: string; readonly message: string }

/** 0.5.1 goal guidance runtime state reported by the Host. */
export type CharterGuidanceStatus = import('./guidance.js').GuidanceStatus

export type CharterGuidanceControlResult =
  | { readonly ok: true; readonly guidance: CharterGuidanceStatus }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export interface CharterHistoryCandidate {
  readonly ref: string
  readonly kind: 'invariant' | 'deliverable' | 'decision' | 'environment'
  readonly text: string
  readonly inferred: boolean
  readonly uncertain: boolean
  readonly proposedSupersedes?: string
  readonly source: {
    readonly kind: 'message' | 'summary'
    readonly seq: number
    readonly excerpt: string
  }
}

export type CharterHistoryScanResult =
  | {
      readonly ok: true
      readonly scanRunId: string
      readonly candidates: readonly CharterHistoryCandidate[]
      readonly coverage: {
        readonly scannedMessages: number
        readonly scannedAssistantMessages?: number
        readonly scannedSummaries: number
        readonly filteredChatter?: number
        readonly truncated: boolean
        readonly deduped: number
      }
      readonly degraded?: string
      readonly expiresAt: number
    }
  | { readonly ok: false; readonly code: string; readonly message: string }

export type CharterHistoryApplyResult =
  | { readonly ok: true; readonly applied: number; readonly revision: number }
  | { readonly ok: false; readonly code: string; readonly message: string }

export interface CharterDeltaStatus {
  readonly latestSummarySeq: number
  readonly watermarkSeq: number
  readonly pending: boolean
  /** A compaction summary exists at or after the current watermark. */
  readonly hasSummary: boolean
  /** The record is v3, initialized, and non-empty; manual collection can deposit. */
  readonly collectable: boolean
  readonly degraded?: string
}

export type CharterDeltaStatusResult =
  | { readonly ok: true; readonly delta: CharterDeltaStatus }
  | { readonly ok: false; readonly code: string; readonly message: string }

export type CharterDeltaCollectResult =
  | {
      readonly ok: true
      readonly deposited: number
      readonly deduped: number
      readonly throughSeq: number
      readonly revision: number
    }
  | { readonly ok: false; readonly code: string; readonly message: string }

export type CharterMessageListResult =
  | { readonly ok: true; readonly messages: readonly CharterMessageCandidate[] }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export interface CharterMessageProposalOptions {
  readonly seq?: number
  readonly kind?: 'invariant' | 'deliverable' | 'decision' | 'environment'
  /** Optional edited proposal text; overrides the selected message slice. */
  readonly text?: string
  readonly start?: number
  readonly end?: number
}

export type CharterProjectMemoryListResult =
  | {
      readonly ok: true
      readonly available: boolean
      readonly projectKey?: string
      readonly entries: readonly import('../core/project-memory.js').CharterProjectMemoryEntry[]
      readonly limit: number
    }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export type CharterProjectMemoryPromoteResult =
  | {
      readonly ok: true
      readonly projectKey: string
      readonly entry: import('../core/project-memory.js').CharterProjectMemoryEntry
      readonly deduplicated: boolean
    }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export type CharterProjectMemoryRemoveResult =
  | {
      readonly ok: true
      readonly projectKey: string
      readonly removed: boolean
    }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export type CharterSourceIntegrityResult =
  | {
      readonly ok: true
      readonly revision: number
      readonly items: readonly {
        readonly itemId: string
        readonly integrity: import('./validators.js').EvidenceIntegrity
      }[]
      readonly batches: readonly {
        readonly batchId: string
        readonly integrity: import('../core/source-registry.js').SourceIntegrity
      }[]
      readonly truncated?: boolean
    }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export interface CharterValidatorRequest {
  readonly itemId: string
  readonly validator: {
    readonly kind: 'workspace.path-exists' | 'workspace.file-digest' | 'workspace.file-contains'
    readonly path: string
    readonly expectedDigest?: string
    readonly contains?: string
  }
}

export type CharterValidatorRunResult =
  | { readonly ok: true; readonly revision: number; readonly results: readonly import('../core/schemas.js').CharterValidity[] }
  | { readonly ok: false; readonly code: CharterErrorCode; readonly message: string }

export type CharterChangeSetPreviewResult =
  | {
      readonly ok: true
      readonly previewDigest: string
      readonly before: { readonly revision: number; readonly promptBytes: number; readonly items: number; readonly pendingItems: number }
      readonly after: { readonly revision: number; readonly promptBytes: number; readonly items: number; readonly pendingItems: number }
      readonly changes: readonly import('../core/schemas.js').CharterChange[]
      readonly promptChanged: boolean
      readonly metadataOnly: boolean
      /** Optional so a Host predating §6.5 still decodes; absent means "not reported". */
      readonly dependencyConflicts?: import('../core/dependencies.js').DependencyConflictDiff
    }
  | {
      readonly ok: false
      readonly code: CharterErrorCode
      readonly message: string
    }

export interface CharterEditInput {
  readonly request: CharterEditRequest
  readonly actor: CharterActor
}

export type CharterListener = (view: CharterView | null) => void

export interface CharterReadOptions {
  readonly view: 'standing' | 'all'
}

export type CharterCommittedSnapshot = CharterSnapshot

/** UI/configuration state for the optional 0.3.4 draft calibration service. */
export type CharterCalibrationStatusKind =
  | 'available'
  | 'unavailable-host'
  | 'unconfigured'
  | 'disabled'
  | 'consent-required'

export interface CharterCalibrationStatusResult {
  readonly status: CharterCalibrationStatusKind
  readonly resolved?: { readonly provider: string; readonly model: string }
  readonly efforts?: readonly string[]
  readonly consent: { readonly required: number; readonly acknowledged: number }
  readonly reason?: string
}

export interface CharterCalibrationCandidate {
  readonly ref: string
  readonly kind: 'objective' | 'invariant' | 'deliverable'
  readonly text: string
  readonly uncertain: boolean
  readonly mergedFrom?: readonly { readonly ref: string; readonly excerpt: string }[]
}

export interface CharterCalibrationFailure {
  readonly ok: false
  readonly code: string
  readonly message: string
}

export interface CharterCalibrationResult {
  readonly runId: string
  readonly pending: boolean
  readonly cached: boolean
  readonly joined: boolean
  readonly promptVersion: number
  readonly resolved: { readonly provider: string; readonly model: string; readonly effort?: string }
  readonly candidates: readonly CharterCalibrationCandidate[]
  /** v8 additive: bounded batch execution diagnostics. */
  readonly batchCount?: number
  readonly completedBatches?: number
  readonly failedBatches?: number
  readonly partial?: boolean
  readonly excludedRefs?: readonly { readonly ref: string; readonly reason: 'duplicate' | 'global-cap' | 'input-budget' | 'batch-failed' | 'non-contract' | 'model-omitted' }[]
  readonly conflicts?: readonly { readonly refs: readonly string[]; readonly reason: 'near-duplicate' | 'objective' }[]
  readonly truncated: boolean
  readonly inputTruncated: boolean
  readonly degraded?: readonly { readonly ref: string; readonly parts: readonly string[]; readonly reason: 'split' }[]
  readonly usage?: {
    readonly inputBytes: number
    readonly outputTokens?: number
    readonly reasoningTokens?: number
    readonly durationMs: number
    /** v8: number of model calls made by this calibration run. */
    readonly calls?: number
  }
}
