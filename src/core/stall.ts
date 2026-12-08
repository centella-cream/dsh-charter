import { executionDisplay, readyQueue } from './dependencies.js'
import { isStandingItem } from './items.js'
import { charterError } from './errors.js'
import type { CharterItem, CharterRecord } from './schemas.js'

/**
 * 0.4.0 stall detection (E1): deterministic signals over record-internal data
 * only. Metadata-only writes and automatic delta-draft deposits never count as
 * progress (E0 Q5): a session that keeps compacting without execution movement
 * cannot hide behind its own draft backlog.
 */

export const DEFAULT_STALL_REVISION_THRESHOLD = 8

export interface StallOptions {
  /** Consecutive revisions without progress before a signal fires (default 8). */
  readonly revisionThreshold?: number
}

export type StallKind =
  | 'no-progress'
  | 'ready-queue-stuck'
  | 'evidence-stale'

export interface StallSignal {
  readonly kind: StallKind
  readonly sinceRevision: number
  readonly detail: string
}

export interface StallReport {
  readonly revision: number
  readonly lastProgressRevision: number
  readonly signals: readonly StallSignal[]
  /** Informational: pending candidates awaiting review (never a stall signal). */
  readonly pendingBacklog: {
    readonly count: number
    readonly oldestCreatedRevision: number | undefined
  }
}

const PROGRESS_CHANGE_TYPES = new Set<string>([
  'objective.initialized',
  'objective.redirected',
  'objective.proposed',
  'objective.accepted',
  'objective.rejected',
  'objective.purged',
  'item.added',
  'item.edited',
  'item.accepted',
  'item.rejected',
  'item.archived',
  'item.restored',
  'item.superseded',
  'item.purged',
  'deliverable.progressed',
  'deliverable.requires.changed',
  'item.verification.changed',
  'item.validity.changed',
  'item.attested',
  // 0.4.0 pending proposals (progress/relation) are agent-inspirable and must
  // not reset the stall clock; the user-accepted forms emit their own
  // deliverable.progressed / requires.changed entries above (P2 fix).
])

/** Change types an automatic delta deposit produces (never progress, Q5). */
const DEPOSIT_CHANGE_TYPES = new Set<string>(['item.added', 'objective.proposed'])

function depositEntityIds(record: CharterRecord): { items: Set<string>; objectives: Set<string> } {
  const depositBatchIds = new Set(
    (record.proposalBatches ?? [])
      .filter(batch => batch.source.kind === 'compaction-summary')
      .map(batch => batch.id),
  )
  const items = new Set<string>()
  const objectives = new Set<string>()
  for (const item of record.current.items) {
    if (item.proposalBatchId !== undefined && depositBatchIds.has(item.proposalBatchId)) {
      items.add(item.id)
    }
  }
  for (const batch of record.proposalBatches ?? []) {
    if (batch.source.kind !== 'compaction-summary') continue
    for (const candidate of batch.candidates) {
      if (candidate.kind === 'objective') objectives.add(candidate.id)
    }
  }
  return { items, objectives }
}

function isProgressReceipt(
  receipt: CharterRecord['history'][number],
  deposits: { items: Set<string>; objectives: Set<string> },
): boolean {
  const relevant = receipt.changes.filter(change =>
    change.type === 'forked' ? false : PROGRESS_CHANGE_TYPES.has(change.type))
  if (relevant.length === 0) return false
  // A deposit-only revision (auto delta drafts / history applies) is not
  // progress: every change must be a pending deposit addition.
  const depositOnly = receipt.changes.every(change => {
    if (!DEPOSIT_CHANGE_TYPES.has(change.type)) return false
    if (change.type === 'item.added') return deposits.items.has(change.itemId)
    if (change.type === 'objective.proposed') return deposits.objectives.has(change.proposalId)
    return false
  })
  return !depositOnly
}

function validateThreshold(threshold: number): number {
  if (!Number.isSafeInteger(threshold) || threshold < 1) {
    throw charterError('INVALID_ARGUMENT', 'stall revisionThreshold must be a positive integer')
  }
  return threshold
}

export function stallReport(record: CharterRecord, options: StallOptions = {}): StallReport {
  const threshold = validateThreshold(options.revisionThreshold ?? DEFAULT_STALL_REVISION_THRESHOLD)
  const revision = record.current.revision
  const deposits = depositEntityIds(record)

  let lastProgressRevision = 0
  let lastCompletionRevision = 0
  let lastValidityRevision = 0
  for (const receipt of record.history) {
    const types = new Set(receipt.changes.map(change => change.type as string))
    if (isProgressReceipt(receipt, deposits)) {
      lastProgressRevision = Math.max(lastProgressRevision, receipt.revision)
    }
    if (receipt.changes.some(change =>
      change.type === 'deliverable.progressed'
      && (change.to === 'done' || change.to === 'blocked'))) {
      lastCompletionRevision = Math.max(lastCompletionRevision, receipt.revision)
    }
    if (types.has('item.validity.changed') || types.has('item.attested')) {
      lastValidityRevision = Math.max(lastValidityRevision, receipt.revision)
    }
  }

  const quietFor = revision - lastProgressRevision
  const signals: StallSignal[] = []
  if (revision > 0 && quietFor >= threshold) {
    signals.push({
      kind: 'no-progress',
      sinceRevision: lastProgressRevision,
      detail: `no execution progress in the last ${quietFor} revisions`,
    })
  }

  const items = record.current.items
  const standing = items.filter(isStandingItem)
  const queue = readyQueue(items)
  if (queue.length > 0
    && revision > 0
    && revision - Math.max(lastCompletionRevision, lastProgressRevision) >= threshold) {
    signals.push({
      kind: 'ready-queue-stuck',
      sinceRevision: Math.max(lastCompletionRevision, lastProgressRevision),
      detail: `${queue.length} ready item(s) with no completion or blocked progress in ${threshold}+ revisions`,
    })
  }

  const evidenceDeliverables = standing.filter(
    (item): item is Extract<CharterItem, { kind: 'deliverable' }> =>
      item.kind === 'deliverable' && (item.evidence?.length ?? 0) > 0)
  if (evidenceDeliverables.length > 0
    && evidenceDeliverables.every(item => item.validity?.state === 'stale')
    && revision > 0
    && revision - Math.max(lastValidityRevision, lastProgressRevision) >= threshold) {
    signals.push({
      kind: 'evidence-stale',
      sinceRevision: Math.max(lastValidityRevision, lastProgressRevision),
      detail: `all ${evidenceDeliverables.length} evidence-bound deliverable(s) are stale`,
    })
  }

  const pendingItems = items.filter(item => item.review === 'pending')
  const pendingObjective = (record.objectiveProposals ?? []).filter(proposal => proposal.review === 'pending')
  const pendingProgress = (record.progressProposals ?? []).filter(proposal => proposal.review === 'pending')
  const oldestCreatedRevision = [
    ...pendingItems.map(item => item.createdRevision),
    ...pendingObjective.map(proposal => proposal.createdRevision),
    ...pendingProgress.map(proposal => proposal.createdRevision),
  ].reduce((min, value) => (min === undefined || value < min ? value : min), undefined as number | undefined)

  return {
    revision,
    lastProgressRevision,
    signals,
    pendingBacklog: {
      count: pendingItems.length + pendingObjective.length + pendingProgress.length,
      oldestCreatedRevision,
    },
  }
}

/** Informational backlog notice: oldest pending candidate older than the threshold. */
export function pendingBacklogOverdue(report: StallReport, options: StallOptions = {}): boolean {
  const threshold = validateThreshold(options.revisionThreshold ?? DEFAULT_STALL_REVISION_THRESHOLD)
  const oldest = report.pendingBacklog.oldestCreatedRevision
  return oldest !== undefined && report.revision - oldest >= threshold
}

/** Deterministic completion checklist: currently ready work (declarative, non-blocking). */
export function completionChecklist(items: readonly CharterItem[]): readonly string[] {
  return readyQueue(items).map(item => item.id)
}

/** Deterministic readiness for one deliverable, for projection-time decoration. */
export function isReady(item: Extract<CharterItem, { kind: 'deliverable' }>, items: readonly CharterItem[]): boolean {
  return executionDisplay(item, items) === 'ready'
}
