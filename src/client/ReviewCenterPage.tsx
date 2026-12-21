import { useEffect, useState, type ReactNode } from 'react'
import type { CharterItem, ProgressProposal } from '../core/schemas.js'
import { normalizeProjectMemoryText } from '../core/project-memory.js'
import type { CharterHistoryCandidate } from '../host/types.js'
import type { PaneScope } from './pane-scope.js'
import { ActionButton, ErrorDetails, StatusTag } from './pane-ui.js'
import { bootstrapProblemText, errorLabel, formatBytes, normalizedBytes, shortText, textIssueMessage } from './pane-format.js'
import { inspectUserText } from '../core/normalize.js'
import { PAGE_ORDER } from './page-order.js'

export function ReviewCenterPage({ scope }: { readonly scope: PaneScope }): ReactNode {
  const {
    abandonUnknown,
    applyBootstrapDraft,
    applyHintId,
    area,
    batchByItem,
    bootstrap,
    bootstrapBudgetOver,
    bootstrapId,
    bootstrapItems,
    bootstrapObjective,
    bootstrapObjectiveOver,
    bootstrapPhase,
    bootstrapPlan,
    bootstrapProblem,
    bootstrapLanguage,
    bootstrapDraftLang,
    bootstrapCalibrationStatus,
    bootstrapCalibrationBusy,
    bootstrapCalibrationError,
    bootstrapCalibrationSummary,
    bootstrapCalibrationConflicts,
    bootstrapObjectiveRef,
    calibrateBootstrap,
    useOriginalBootstrap,
    bootstrapPromptBytes,
    bootstrapReplay,
    bootstrapSaving,
    bootstrapStorageOver,
    bootstrapTextIssue,
    bootstrapVisibleCount,
    canApplyBootstrap,
    closedObjectiveProposals,
    confirmAbandon,
    draft,
    editor,
    inactiveItems,
    messageBytes,
    messageCanSave,
    messageCandidates,
    messageDraft,
    messageKind,
    messageMenuOpen,
    messageMenuRef,
    messageOverBudget,
    messageSeq,
    messageTextAvailable,
    ops,
    pendingItemProposals,
    pendingObjectiveProposals,
    projectedItems,
    projectAvailable,
    projectEntries,
    proposalReasons,
    removeProjectEntry,
    reviewLimit,
    saving,
    selectedMessage,
    setMessageDraft,
    setMessageKind,
    setMessageMenuOpen,
    setMessageSeq,
    setProposalReasons,
    setReviewLimit,
    source,
    t,
    unknownBlocked,
    unknownReplay,
    view,
  } = scope

  const [calibrationDisclosureOpen, setCalibrationDisclosureOpen] = useState(false)
  const [projectSelected, setProjectSelected] = useState<ReadonlySet<string>>(new Set())
  const [progressRows, setProgressRows] = useState<ProgressProposal[]>([])
  const [progressError, setProgressError] = useState<string | undefined>(undefined)
  const [scanBusy, setScanBusy] = useState(false)
  const [scanError, setScanError] = useState<string | undefined>(undefined)
  const [scanDegraded, setScanDegraded] = useState<string | undefined>(undefined)
  const initialScan = useState(() => draft.getHistoryScanDraft())[0]

  const kindLabel = (kind: CharterItem['kind']): string =>
    kind === 'invariant' ? t('invariants.kicker')
      : kind === 'deliverable' ? t('deliverables.kicker')
        : kind === 'decision' ? t('kinds.decision')
          : t('kinds.environment')

  const coverageText = (coverage: {
    readonly scannedMessages: number
    readonly scannedAssistantMessages?: number
    readonly scannedSummaries: number
    readonly filteredChatter?: number
    readonly truncated: boolean
    readonly deduped: number
  }): string => {
    const base = coverage.scannedAssistantMessages !== undefined
      ? t('history.scanCoverageWithAssistant', {
          messages: String(coverage.scannedMessages),
          assistant: String(coverage.scannedAssistantMessages),
          summaries: String(coverage.scannedSummaries),
          deduped: String(coverage.deduped),
        })
      : t('history.scanCoverage', {
          messages: String(coverage.scannedMessages),
          summaries: String(coverage.scannedSummaries),
          deduped: String(coverage.deduped),
        })
    const filtered = coverage.filteredChatter !== undefined && coverage.filteredChatter > 0
      ? ` · ${t('history.scanCoverageFiltered', { chatter: String(coverage.filteredChatter) })}`
      : ''
    return base + filtered + (coverage.truncated ? ` · ${t('history.scanTruncated')}` : '')
  }

  const [scanCandidates, setScanCandidates] = useState<readonly CharterHistoryCandidate[]>(initialScan?.candidates ?? [])
  const [scanSelected, setScanSelected] = useState<ReadonlySet<string>>(new Set(initialScan?.selected ?? []))
  const [scanRunId, setScanRunId] = useState<string | undefined>(initialScan?.scanRunId)
  const [scanCoverage, setScanCoverage] = useState<string | undefined>(initialScan === undefined ? undefined : coverageText(initialScan.coverage))
  const [deltaState, setDeltaState] = useState<{ degraded?: string; behind: boolean; hasSummary: boolean; collectable: boolean } | undefined>(undefined)
  const [deltaBusy, setDeltaBusy] = useState(false)
  const [deltaProblem, setDeltaProblem] = useState<string | undefined>(undefined)
  const [scanCapability, setScanCapability] = useState<{ enabled: boolean; modelAvailable: boolean } | undefined>(undefined)

  useEffect(() => {
    let disposed = false
    const probe = (): void => {
      source.deltaStatus?.().then(result => {
        if (disposed || result === undefined || result.ok === false) return
        setDeltaState({
          ...(result.delta.degraded === undefined ? {} : { degraded: result.delta.degraded }),
          behind: result.delta.hasSummary && result.delta.latestSummarySeq >= result.delta.watermarkSeq,
          hasSummary: result.delta.hasSummary,
          collectable: result.delta.collectable,
        })
      }).catch(() => undefined)
    }
    probe()
    const timer = setInterval(probe, 30_000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [source])

  useEffect(() => {
    let disposed = false
    source.executionDiagnostics?.().then(result => {
      if (disposed || result === undefined || result.ok === false) return
      setScanCapability(result.historyScan)
    }).catch(() => undefined)
    return () => { disposed = true }
  }, [source])

  const loadProgressProposals = (): void => {
    source.progressProposals?.().then(rows => {
      setProgressRows(rows)
    }).catch(() => setProgressError('load-failed'))
  }

  useEffect(() => {
    loadProgressProposals()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.revision])

  const scanReason = scanCapability === undefined
    ? undefined
    : !scanCapability.enabled
      ? t('history.disabledHint')
      : !scanCapability.modelAvailable ? t('history.modelHint') : undefined

  const emptyCharter = view.objective === null && view.items.length === 0
  // Suppress the repetitive "no compaction summary" notice in Review Center when
  // the user already has empty-session actions (project import & history scan).
  const bootstrapVisible = bootstrap !== null
    || bootstrapPhase === 'checking'
    || bootstrapPhase === 'draft'
    || bootstrapPhase === 'failed'
    || bootstrapSaving
    || bootstrapReplay
    || (!emptyCharter && bootstrapPhase !== 'no-summary' && bootstrapPhase !== 'not-live' && bootstrapPhase !== 'idle')

  const existingNormalizedKeys = new Set(
    projectedItems
      .filter(item => item.lifecycle === 'current' && item.review !== 'rejected')
      .map(item => `${item.kind}:${normalizeProjectMemoryText(item.text)}`),
  )
  const existingOriginIds = new Set(
    projectedItems
      .map(item => ('originProjectEntryId' in item ? item.originProjectEntryId : undefined))
      .filter((id): id is string => id !== undefined),
  )

  const importSelectedProjectEntries = (): void => {
    if (projectSelected.size === 0) return
    let order = projectedItems.reduce((max, item) => Math.max(max, item.order), -1) + 1
    for (const entry of projectEntries) {
      if (!projectSelected.has(entry.id)) continue
      if (existingOriginIds.has(entry.id) || existingNormalizedKeys.has(`${entry.kind}:${normalizeProjectMemoryText(entry.text)}`)) continue
      draft.stage(view, {
        type: 'item.add',
        item: {
          clientRef: `pm-import-${entry.id}`,
          kind: entry.kind,
          text: entry.text,
          order,
          originProjectEntryId: entry.id,
          ...(entry.sourceAgentRole === undefined ? {} : { agentRole: entry.sourceAgentRole }),
        },
      })
      order += 1
    }
    setProjectSelected(new Set())
  }

  const collectNow = (retry: boolean): void => {
    setDeltaBusy(true)
    setDeltaProblem(undefined)
    const invoke = retry === true && source.retryCollectDelta !== undefined
      ? source.retryCollectDelta
      : source.collectDelta
    if (invoke === undefined) {
      setDeltaBusy(false)
      setDeltaProblem(t('delta.failed'))
      return
    }
    void invoke().then(result => {
      setDeltaBusy(false)
      if (result === undefined) {
        setDeltaProblem(t('delta.failed'))
        return
      }
      source.deltaStatus?.().then(status => {
        if (status !== undefined && status.ok) {
          setDeltaState({
            ...(status.delta.degraded === undefined ? {} : { degraded: status.delta.degraded }),
            behind: status.delta.hasSummary && status.delta.latestSummarySeq >= status.delta.watermarkSeq,
            hasSummary: status.delta.hasSummary,
            collectable: status.delta.collectable,
          })
        }
      }).catch(() => undefined)
    }).catch(() => {
      setDeltaBusy(false)
      setDeltaProblem(t('delta.failed'))
    })
  }

  const runHistoryScan = (): void => {
    if (scanReason !== undefined) return
    setScanBusy(true)
    setScanError(undefined)
    setScanDegraded(undefined)
    source.scanHistory?.().then(result => {
      setScanBusy(false)
      if (result === undefined) {
        setScanError('unavailable')
        return
      }
      if (result.ok === false) {
        if (result.code === 'HISTORY_SCAN_DISABLED') {
          setScanCapability({ enabled: false, modelAvailable: false })
        } else if (result.code === 'HISTORY_SCAN_UNAVAILABLE') {
          setScanCapability({ enabled: true, modelAvailable: false })
        }
        setScanError(result.code)
        return
      }
      setScanCandidates(result.candidates)
      setScanRunId(result.scanRunId)
      setScanSelected(new Set())
      setScanCoverage(coverageText(result.coverage))
      setScanDegraded(result.degraded)
      draft.setHistoryScanDraft({
        scanRunId: result.scanRunId,
        candidates: result.candidates,
        coverage: result.coverage,
        selected: [],
        expiresAt: result.expiresAt,
      })
    }).catch(() => {
      setScanBusy(false)
      setScanError('unavailable')
    })
  }

  const applySelectedScanCandidates = (): void => {
    if (scanRunId === undefined || scanSelected.size === 0) return
    setScanBusy(true)
    source.applyHistoryScan?.(scanRunId, [...scanSelected]).then(result => {
      setScanBusy(false)
      if (result === undefined || result.ok === false) {
        setScanError(result !== undefined && result.ok === false ? result.code : 'unavailable')
        return
      }
      setScanCandidates([])
      setScanRunId(undefined)
      setScanSelected(new Set())
      setScanCoverage(undefined)
      setScanDegraded(undefined)
      draft.setHistoryScanDraft(undefined)
      loadProgressProposals()
    }).catch(() => {
      setScanBusy(false)
      setScanError('apply-failed')
    })
  }

  const relationRows = view.items.filter(item =>
    item.kind === 'deliverable' && item.review === 'accepted' && item.lifecycle === 'current'
    && ((item as { proposedRequires?: readonly string[] }).proposedRequires?.length ?? 0) > 0)

  const itemById = new Map(view.items.map(item => [item.id, item]))

  return (
    <>
      {area === 'review' && projectAvailable && (
        <section className="charter-card charter-section" aria-labelledby="charter-project-memory-title" style={{ order: 1 }}>
          <div className="charter-cardhead">
            <div className="charter-cardtitle">
              <h3 id="charter-project-memory-title">{t('project.title')}</h3>
              <span className="charter-count">{projectEntries.length}</span>
            </div>
            {projectEntries.length > 0 && (
              <div className="charter-cardtools">
                <ActionButton
                  variant="primary"
                  disabled={saving || unknownBlocked || projectSelected.size === 0}
                  onClick={importSelectedProjectEntries}
                >
                  {t('project.import', { count: projectSelected.size })}
                </ActionButton>
              </div>
            )}
          </div>
          <p className="charter-copy">{t('project.subtitle')}</p>
          {projectEntries.length === 0 ? (
            <p className="charter-empty">{t('project.empty')}</p>
          ) : (
            <ul className="charter-proposal-list">
              {projectEntries.map(entry => {
                const alreadyInSession = existingOriginIds.has(entry.id)
                  || existingNormalizedKeys.has(`${entry.kind}:${normalizeProjectMemoryText(entry.text)}`)
                const checkboxId = `pm-import-${entry.id}`
                return (
                  <li key={entry.id} className="charter-proposal charter-proposal--history">
                    <label className="charter-proposal__check" htmlFor={checkboxId}>
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={projectSelected.has(entry.id)}
                        disabled={alreadyInSession || saving || unknownBlocked}
                        onChange={event => {
                          setProjectSelected(prev => {
                            const next = new Set(prev)
                            if (event.target.checked) next.add(entry.id)
                            else next.delete(entry.id)
                            return next
                          })
                        }}
                      />
                      <span>{t('history.candidate')}</span>
                    </label>
                    <div className="charter-proposal__body">
                      <p className="charter-proposal__text">{entry.text}</p>
                      <span className="charter-proposal__meta">
                        <StatusTag tone="quiet">{kindLabel(entry.kind)}</StatusTag>
                        {entry.sourceAgentRole !== undefined && (
                          <span className="charter-agent-pill">{t('project.agentRole', { role: entry.sourceAgentRole })}</span>
                        )}
                        {entry.probe !== undefined && (
                          <StatusTag tone="warning">{t('project.probeBadge', { path: entry.probe.path })}</StatusTag>
                        )}
                        {alreadyInSession && <StatusTag tone="success">{t('project.alreadyImported')}</StatusTag>}
                      </span>
                      {entry.probe !== undefined && (
                        <p className="charter-hint">{t('project.rebindProbeHint')}</p>
                      )}
                      {entry.evidence !== undefined && entry.evidence.length > 0 && entry.evidence[0]?.excerpt && (
                        <details className="charter-evidence-details">
                          <summary>{t('facts.evidenceToggle')}</summary>
                          <pre>{entry.evidence[0].excerpt}</pre>
                        </details>
                      )}
                    </div>
                    <ActionButton
                      variant="ghost"
                      disabled={saving || unknownBlocked}
                      onClick={() => { void removeProjectEntry(entry.id) }}
                    >
                      {t('project.remove')}
                    </ActionButton>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      {area === 'review' && pendingItemProposals.length > 0 && (
        <section className="charter-card charter-section" aria-labelledby="charter-item-proposals-title" style={{ order: PAGE_ORDER.review.itemProposals }}>
          <div className="charter-cardhead">
            <div className="charter-cardtitle">
              <h3 id="charter-item-proposals-title">{t('review.itemProposals')}</h3>
            </div>
            <span className="charter-count">{pendingItemProposals.length}</span>
          </div>
          <ul className="charter-proposal-list">
            {pendingItemProposals.slice(0, reviewLimit).map(item => {
              const batch = batchByItem.get(item.id)
              const supersedesTargetId = (item.kind === 'decision' || item.kind === 'environment') ? item.proposedSupersedes : undefined
              const supersedesTarget = supersedesTargetId === undefined ? undefined : itemById.get(supersedesTargetId)
              const role = 'agentRole' in item ? item.agentRole : undefined
              return (
                <li key={item.id} className="charter-proposal" data-proposal-id={item.id} tabIndex={-1}>
                  <p className="charter-proposal__text">{item.text}</p>
                  {supersedesTargetId !== undefined && (
                    <div className="charter-diff">
                      <div className="charter-diff__row">
                        <span className="charter-diff__label">{t('facts.supersedeCurrent')}:</span>
                        <span>{supersedesTarget?.text ?? t('facts.supersedeUnknownTarget', { id: supersedesTargetId })}</span>
                      </div>
                      <div className="charter-diff__row">
                        <span className="charter-diff__label">{t('facts.supersedeProposed')}:</span>
                        <span>{item.text}</span>
                      </div>
                    </div>
                  )}
                  <span className="charter-proposal__meta">
                    <StatusTag tone="quiet">{kindLabel(item.kind)}</StatusTag>
                    {batch !== undefined && <span>{t(`review.source.${batch.sourceKind}` as never)}</span>}
                    {role !== undefined && <span className="charter-agent-pill">{t('project.agentRole', { role })}</span>}
                    {item.inferred === true && <StatusTag tone="warning">{t('history.inferred')}</StatusTag>}
                    {item.contentModified === true && <StatusTag tone="warning">{t('review.contentModified')}</StatusTag>}
                  </span>
                  {item.evidence !== undefined && item.evidence.length > 0 && item.evidence[0]?.excerpt && (
                    <details className="charter-evidence-details">
                      <summary>{t('facts.evidenceToggle')}</summary>
                      <pre>{item.evidence[0].excerpt}</pre>
                    </details>
                  )}
                  <div className="charter-proposal__actions">
                    <ActionButton variant="primary" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'item.accept', itemId: item.id })}>
                      {t('item.accept')}
                    </ActionButton>
                    <ActionButton variant="outline" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'item.reject', itemId: item.id })}>
                      {t('item.reject')}
                    </ActionButton>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {area === 'review' && pendingObjectiveProposals.length > 0 && (
        <section className="charter-card charter-section" aria-labelledby="charter-objective-proposals-title" style={{ order: PAGE_ORDER.review.objectiveProposals }}>
          <div className="charter-cardhead">
            <div className="charter-cardtitle">
              <h3 id="charter-objective-proposals-title">{t('review.objectiveProposals')}</h3>
            </div>
            <span className="charter-count">{pendingObjectiveProposals.length}</span>
          </div>
          <ul className="charter-proposal-list">
            {pendingObjectiveProposals.slice(0, reviewLimit).map(proposal => {
              const reason = proposalReasons[proposal.id] ?? ''
              const needsReason = view.objective !== null
              return (
                <li key={proposal.id} className="charter-proposal">
                  <p className="charter-proposal__text">{proposal.text}</p>
                  <span className="charter-proposal__meta">
                    {t('review.proposalRevision', { revision: proposal.createdRevision })}
                  </span>
                  {needsReason && (
                    <input
                      value={reason}
                      placeholder={t('review.objectiveReason')}
                      aria-label={t('review.objectiveReason')}
                      onChange={event => setProposalReasons(previous => ({ ...previous, [proposal.id]: event.target.value }))}
                    />
                  )}
                  <div className="charter-proposal__actions">
                    <ActionButton
                      variant="primary"
                      disabled={saving || unknownBlocked || (needsReason && reason.trim().length === 0)}
                      onClick={() => draft.stage(view, {
                        type: 'objective.accept',
                        proposalId: proposal.id,
                        ...(needsReason ? { reason } : {}),
                      })}
                    >
                      {t('review.acceptObjective')}
                    </ActionButton>
                    <ActionButton variant="outline" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'objective.reject', proposalId: proposal.id })}>
                      {t('review.rejectObjective')}
                    </ActionButton>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {area === 'review' && (deltaState !== undefined && (deltaState.degraded !== undefined || (deltaState.behind && deltaState.collectable) || deltaProblem !== undefined)) && (
        <div className="charter-notice charter-notice--warning" role="status" style={{ order: PAGE_ORDER.review.progressProposals }}>
          <span>
            {deltaProblem !== undefined
              ? deltaProblem
              : deltaState?.degraded !== undefined
                ? t('delta.degraded', { reason: deltaState.degraded })
                : t('delta.behind')}
          </span>
          <ActionButton variant="outline" disabled={deltaBusy || saving || unknownBlocked} busy={deltaBusy} onClick={() => collectNow(deltaState?.degraded !== undefined)}>
            {t('delta.collectNow')}
          </ActionButton>
        </div>
      )}

      {area === 'review' && (progressRows.length > 0 || progressError !== undefined) && (
        <section className="charter-card charter-section" aria-labelledby="charter-progress-title" style={{ order: PAGE_ORDER.review.progressProposals }}>
          <div className="charter-cardhead">
            <div className="charter-cardtitle">
              <h3 id="charter-progress-title">{t('progress.title')}</h3>
            </div>
            <span className="charter-count">{progressRows.length}</span>
          </div>
          {progressError !== undefined && (
            <div className="charter-notice charter-notice--warning" role="status">
              <span>{t('progress.loadFailed')}</span>
              <ActionButton variant="outline" onClick={loadProgressProposals}>{t('button.retry')}</ActionButton>
            </div>
          )}
          <ul className="charter-proposal-list">
            {progressRows.map(proposal => {
              const item = itemById.get(proposal.itemId)
              return (
                <li key={proposal.id} className="charter-proposal">
                  <p className="charter-proposal__text">{item?.text ?? proposal.itemId}</p>
                  <span className="charter-proposal__meta">
                    {t('progress.meta', { progress: t(`progress.state.${proposal.progress}` as never) })}
                    {` · ${proposal.origin === 'agent' ? t('progress.fromAgent') : t('progress.fromUser')}`}
                  </span>
                  <div className="charter-proposal__actions">
                    <ActionButton variant="primary" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'deliverable.progressAccept', proposalId: proposal.id })}>
                      {t('progress.accept')}
                    </ActionButton>
                    <ActionButton variant="outline" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'deliverable.progressReject', proposalId: proposal.id })}>
                      {t('progress.reject')}
                    </ActionButton>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {area === 'review' && relationRows.length > 0 && (
        <section className="charter-card charter-section" aria-labelledby="charter-relation-title" style={{ order: PAGE_ORDER.review.relationProposals }}>
          <div className="charter-cardhead">
            <div className="charter-cardtitle">
              <h3 id="charter-relation-title">{t('relation.title')}</h3>
            </div>
            <span className="charter-count">{relationRows.length}</span>
          </div>
          <ul className="charter-proposal-list">
            {relationRows.map(item => {
              const proposed = (item as { proposedRequires?: readonly string[] }).proposedRequires ?? []
              return (
                <li key={item.id} className="charter-proposal">
                  <p className="charter-proposal__text">{item.text}</p>
                  <span className="charter-proposal__meta">
                    {t('relation.meta', { count: String(proposed.length) })}
                    {` · ${proposed.join(', ')}`}
                  </span>
                  <div className="charter-proposal__actions">
                    <ActionButton variant="primary" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'deliverable.requiresResolve', itemId: item.id, accept: true })}>
                      {t('relation.accept')}
                    </ActionButton>
                    <ActionButton variant="outline" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'deliverable.requiresResolve', itemId: item.id, accept: false })}>
                      {t('relation.reject')}
                    </ActionButton>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {area === 'review' && (
        <section className="charter-card charter-section" aria-labelledby="charter-historyscan-title" style={{ order: PAGE_ORDER.review.historyScan }}>
          <div className="charter-cardhead">
            <div className="charter-cardtitle">
              <h3 id="charter-historyscan-title">{t('history.title')}</h3>
            </div>
            <div className="charter-cardtools">
              <StatusTag tone="quiet">{t('history.optional')}</StatusTag>
              <ActionButton variant="outline" disabled={scanBusy || saving || unknownBlocked || scanReason !== undefined} busy={scanBusy} onClick={runHistoryScan}>
                {scanBusy ? t('history.scanning') : t('history.scan')}
              </ActionButton>
              {scanCandidates.length > 0 && (
                <ActionButton variant="primary" disabled={scanBusy || saving || unknownBlocked || scanSelected.size === 0} onClick={applySelectedScanCandidates}>
                  {t('history.apply', { count: scanSelected.size })}
                </ActionButton>
              )}
            </div>
          </div>
          <p className="charter-copy">{t('history.body')}</p>
          {scanReason !== undefined && <div className="charter-notice" role="status"><span>{scanReason}</span></div>}
          {scanError !== undefined && scanError !== 'HISTORY_SCAN_DISABLED' && scanReason === undefined && (
            <div className="charter-notice charter-notice--warning" role="alert">
              <span>{t('history.scanFailed', { code: scanError })}</span>
            </div>
          )}
          {scanDegraded !== undefined && (
            <div className="charter-notice charter-notice--warning" role="status">
              <span>{t('history.scanDegraded', { reason: scanDegraded })}</span>
            </div>
          )}
          {scanCoverage !== undefined && <span className="charter-hint" role="status">{scanCoverage}</span>}
          {scanCandidates.length > 0 && (
            <ul className="charter-proposal-list">
              {scanCandidates.map(candidate => {
                const checkboxId = `historyscan-${candidate.ref}`
                const targetItem = candidate.proposedSupersedes === undefined ? undefined : itemById.get(candidate.proposedSupersedes)
                return (
                  <li key={candidate.ref} className="charter-proposal charter-proposal--history">
                    <label className="charter-proposal__check" htmlFor={checkboxId}>
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={scanSelected.has(candidate.ref)}
                        onChange={event => {
                          setScanSelected(previous => {
                            const next = new Set(previous)
                            if (event.target.checked) next.add(candidate.ref)
                            else next.delete(candidate.ref)
                            const saved = draft.getHistoryScanDraft()
                            if (saved !== undefined) draft.setHistoryScanDraft({ ...saved, selected: [...next] })
                            return next
                          })
                        }}
                      />
                      <span>{t('history.candidate')}</span>
                    </label>
                    <div className="charter-proposal__body">
                      <p className="charter-proposal__text">{candidate.text}</p>
                      {candidate.proposedSupersedes !== undefined && (
                        <div className="charter-diff">
                          <div className="charter-diff__row">
                            <span className="charter-diff__label">{t('facts.supersedeCurrent')}:</span>
                            <span>{targetItem?.text ?? t('facts.supersedeUnknownTarget', { id: candidate.proposedSupersedes })}</span>
                          </div>
                          <div className="charter-diff__row">
                            <span className="charter-diff__label">{t('facts.supersedeProposed')}:</span>
                            <span>{candidate.text}</span>
                          </div>
                        </div>
                      )}
                      <span className="charter-proposal__meta">
                        <StatusTag tone="quiet">{kindLabel(candidate.kind)}</StatusTag>
                        <span className="charter-mono">
                          {candidate.source.kind === 'message'
                            ? t('history.fromMessage', { seq: String(candidate.source.seq) })
                            : t('history.fromSummary', { seq: String(candidate.source.seq) })}
                        </span>
                        {candidate.inferred && <StatusTag tone="warning">{t('history.inferred')}</StatusTag>}
                        {candidate.uncertain && <StatusTag tone="quiet">{t('history.uncertain')}</StatusTag>}
                      </span>
                      {candidate.source.excerpt.length > 0 && (
                        <details className="charter-evidence-details">
                          <summary>{t('facts.evidenceToggle')}</summary>
                          <pre>{candidate.source.excerpt}</pre>
                        </details>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      {area === 'review' && source.proposeMessage !== undefined && (
        <details className="charter-card charter-disclosure charter-messageproposal" aria-labelledby="charter-message-proposal-title" style={{ order: PAGE_ORDER.review.messageProposal }}>
          <summary>
            <span className="charter-disclosure__caret" aria-hidden="true">▸</span>
            <h3 id="charter-message-proposal-title">{t('review.messageProposal')}</h3>
          </summary>
          <div className="charter-messageproposal__form">
            <div className="charter-messageproposal__field">
              <span className="charter-fieldlabel">{t('message.pick')}</span>
              <div
                className="charter-messageproposal__picker"
                onBlur={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setMessageMenuOpen(false)
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape') {
                    setMessageMenuOpen(false)
                    return
                  }
                  if (!messageMenuOpen || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
                  const options = [...messageMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []]
                  if (options.length === 0) return
                  event.preventDefault()
                  const current = options.indexOf(document.activeElement as HTMLButtonElement)
                  const next = event.key === 'ArrowDown'
                    ? (current + 1) % options.length
                    : (current - 1 + options.length) % options.length
                  options[next]?.focus()
                }}
              >
                <button
                  type="button"
                  className="charter-messageproposal__trigger"
                  aria-label={t('message.pick')}
                  aria-haspopup="listbox"
                  aria-expanded={messageMenuOpen}
                  disabled={messageCandidates.length === 0 || saving || unknownBlocked}
                  onClick={() => setMessageMenuOpen(open => !open)}
                >
                  <span>
                    {selectedMessage === undefined
                      ? t('message.pickPlaceholder')
                      : `#${selectedMessage.seq} · ${shortText(selectedMessage.excerpt, 72)}`}
                  </span>
                  <span aria-hidden="true">⌄</span>
                </button>
                {messageMenuOpen && (
                  <div ref={messageMenuRef} className="charter-messageproposal__menu" role="listbox" aria-label={t('message.pick')}>
                    {messageCandidates.map(candidate => (
                      <button
                        key={candidate.seq}
                        type="button"
                        role="option"
                        aria-selected={candidate.seq === messageSeq}
                        className={`charter-messageproposal__option${candidate.seq === messageSeq ? ' is-selected' : ''}`}
                        title={candidate.excerpt}
                        onClick={() => {
                          setMessageSeq(candidate.seq)
                          setMessageDraft(candidate.text ?? '')
                          setMessageMenuOpen(false)
                        }}
                      >
                        <span className="charter-messageproposal__optionseq">#{candidate.seq}</span>
                        <span className="charter-messageproposal__optiontext">{candidate.excerpt}</span>
                        {candidate.chatter === true && <StatusTag tone="warning">{t('message.chatterBadge')}</StatusTag>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {selectedMessage?.chatter === true && (
              <div className="charter-notice charter-notice--warning" role="status">
                <span>{t('message.chatterWarn')}</span>
              </div>
            )}
            <label className="charter-messageproposal__field">
              <span className="charter-fieldlabel">{t('message.textLabel')}</span>
              <textarea
                aria-label={t('message.textLabel')}
                rows={2}
                disabled={messageSeq !== undefined && !messageTextAvailable}
                value={messageDraft}
                onChange={event => setMessageDraft(event.target.value)}
              />
              <span className="charter-hint">
                {messageSeq !== undefined && !messageTextAvailable
                  ? t('message.legacyUnavailable')
                  : selectedMessage?.truncated === true
                    ? t('message.truncated')
                    : t('message.textHint')}
              </span>
            </label>
            <div className="charter-messageproposal__field">
              <span className="charter-fieldlabel">{t('message.kind')}</span>
              <div className="charter-messageproposal__kind" role="group" aria-label={t('message.kind')}>
                {(['invariant', 'deliverable', 'decision', 'environment'] as const).map(kind => (
                  <button
                    key={kind}
                    type="button"
                    className={`charter-messageproposal__choice${messageKind === kind ? ' is-active' : ''}`}
                    aria-pressed={messageKind === kind}
                    onClick={() => setMessageKind(kind)}
                  >
                    {kindLabel(kind)}
                  </button>
                ))}
              </div>
            </div>
            <div className="charter-messageproposal__actions">
              <span className={`charter-budget${messageOverBudget ? ' is-over' : ''}`}>
                {messageOverBudget
                  ? t('budget.itemOver', { limit: formatBytes(t, view.limits.maxItemBytes) })
                  : `${formatBytes(t, messageBytes)} / ${formatBytes(t, view.limits.maxItemBytes)}`}
              </span>
              <ActionButton
                variant="outline"
                disabled={saving || unknownBlocked || !messageCanSave}
                onClick={() => {
                  if (!messageCanSave || messageSeq === undefined) return
                  void draft.proposeLatestMessage({ seq: messageSeq, kind: messageKind, text: messageDraft.trim() })
                }}
              >
                {t('review.saveLatestMessage')}
              </ActionButton>
            </div>
          </div>
        </details>
      )}

      {area === 'review' && inactiveItems.length > 0 && (
        <details className="charter-card charter-disclosure" aria-labelledby="charter-inactive-title" style={{ order: PAGE_ORDER.review.inactive }}>
          <summary>
            <span className="charter-disclosure__caret" aria-hidden="true">▸</span>
            <h3 id="charter-inactive-title">{t('review.inactiveItems')}</h3>
            <span className="charter-count">{inactiveItems.length}</span>
          </summary>
          <ul className="charter-timeline">
            {inactiveItems.slice(0, reviewLimit).map(item => (
              <li key={item.id} className="charter-timeline__row">
                <span className="charter-timeline__kind">{kindLabel(item.kind)}</span>
                <span className="charter-timeline__text">{item.text}</span>
                <span className="charter-timeline__state">
                  {item.review === 'rejected' ? t('review.rejected') : t(`review.lifecycle.${item.lifecycle}`)}
                </span>
                {(item.supersedes !== undefined || item.supersededBy !== undefined) && (
                  <span className="charter-timeline__lineage">{t('review.lineage')}</span>
                )}
                {item.review === 'accepted' && item.lifecycle === 'archived' && (
                  <ActionButton variant="outline" disabled={saving || unknownBlocked} onClick={() => draft.stage(view, { type: 'item.restore', itemId: item.id })}>
                    {t('item.restore')}
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {area === 'review' && closedObjectiveProposals.length > 0 && (
        <details className="charter-card charter-disclosure" aria-labelledby="charter-objective-history-title" style={{ order: PAGE_ORDER.review.objectiveHistory }}>
          <summary>
            <span className="charter-disclosure__caret" aria-hidden="true">▸</span>
            <h3 id="charter-objective-history-title">{t('review.objectiveHistory')}</h3>
            <span className="charter-count">{closedObjectiveProposals.length}</span>
          </summary>
          <ul className="charter-timeline">
            {closedObjectiveProposals.slice(0, reviewLimit).map(proposal => (
              <li key={proposal.id} className="charter-timeline__row">
                <span className="charter-timeline__kind">{t('objective.kicker')}</span>
                <span className="charter-timeline__text">{proposal.text === '' ? proposal.textDigest ?? '' : proposal.text}</span>
                <span className="charter-timeline__state">{t(`review.proposal.${proposal.review}`)}</span>
                <span className="charter-timeline__lineage">
                  {t('review.proposalRevision', {
                    revision: proposal.appliedRevision ?? proposal.reviewedAtRevision ?? proposal.createdRevision,
                  })}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {area === 'review' && (view.proposalBatches?.length ?? 0) > 0 && (
        <section className="charter-card charter-section" aria-labelledby="charter-batches-title" style={{ order: PAGE_ORDER.review.batches }}>
          <div className="charter-cardhead">
            <div className="charter-cardtitle">
              <h3 id="charter-batches-title">{t('review.title')}</h3>
            </div>
            <span className="charter-count">{view.proposalBatches!.length}</span>
          </div>
          <ol className="charter-batch-list">
            {view.proposalBatches!.slice().reverse().slice(0, reviewLimit).map(batch => {
              const pending = batch.candidates.filter(candidate => candidate.kind === 'item'
                && view.items.some(item => item.id === candidate.id && item.review === 'pending')).length
              return (
                <li key={batch.id} className="charter-batch">
                  <span className="charter-batch__source">{t(`review.source.${batch.source.kind}`)}</span>
                  <span className="charter-batch__revision">{t('review.captured', { revision: batch.capturedAtRevision })}</span>
                  <span className="charter-batch__count">{t('review.pendingCandidates', { count: pending })}</span>
                  {batch.sourceIntegrity !== undefined && batch.sourceIntegrity !== 'not-applicable' && (
                    <span className="charter-batch__count">
                      {t('review.sourceIntegrity', { integrity: batch.sourceIntegrity })}
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {area === 'review' && bootstrapVisible && (
        <>
          {bootstrapPhase === 'checking' && (
            <div className="charter-notice"><span role="status">{t('bootstrap.loading')}</span></div>
          )}
          {bootstrapPhase === 'failed' && (
            <div className="charter-notice charter-notice--danger">
              <span role="alert">{bootstrapProblemText(bootstrapProblem, t) ?? t('bootstrap.requestFailed')}</span>
              <ErrorDetails detail={bootstrapProblem?.detail} t={t} />
              <ActionButton onClick={() => draft.retryBootstrap(view)}>{t('button.retry')}</ActionButton>
            </div>
          )}
          {bootstrapPhase === 'unavailable' && (
            <div className="charter-notice">
              <span role="status">{bootstrapProblemText(bootstrapProblem, t) ?? t('bootstrap.unavailable')}</span>
              <ErrorDetails detail={bootstrapProblem?.detail} t={t} />
              <ActionButton onClick={() => draft.retryBootstrap(view)}>{t('button.retry')}</ActionButton>
            </div>
          )}
          {bootstrapPhase === 'dismissed' && (
            <div className="charter-notice">
              <span role="status">{t('bootstrap.dismissed')}</span>
              <ActionButton onClick={() => draft.retryBootstrap(view)}>{t('bootstrap.checkAgain')}</ActionButton>
            </div>
          )}
          {ops.length > 0 && bootstrap !== null && (
            <div className="charter-notice charter-notice--warning">
              <span role="status">{t('bootstrap.blocked')}</span>
            </div>
          )}
          {bootstrap !== null && ops.length === 0 && editor !== null && (
            <div className="charter-notice charter-notice--warning">
              <span role="alert">{t('bootstrap.blockedEditor')}</span>
              <ActionButton onClick={() => draft.closeEditor()}>{t('editor.cancel')}</ActionButton>
            </div>
          )}
          {bootstrap !== null && ops.length === 0 && editor === null && (
            <section className="charter-card charter-bootstrap" aria-labelledby="charter-bootstrap-title" style={{ order: PAGE_ORDER.review.bootstrap }}>
              <div className="charter-cardhead">
                <div className="charter-cardtitle">
                  <h3 id="charter-bootstrap-title">{t('bootstrap.title')}</h3>
                </div>
                <span className={`charter-budget${bootstrapBudgetOver ? ' is-over' : ''}`}>
                  {t('bootstrap.budget', {
                    used: formatBytes(t, bootstrapPromptBytes),
                    limit: formatBytes(t, view.limits.maxPromptBytes),
                  })}
                </span>
              </div>
              <p className="charter-copy">{t('bootstrap.body')}</p>
              {bootstrapCalibrationStatus !== undefined && (
                <div className="charter-hint" role="status">
                  {bootstrapCalibrationStatus.status !== 'available'
                    && t('bootstrap.calibrationUnavailable', { reason: bootstrapCalibrationStatus.reason ?? bootstrapCalibrationStatus.status })}
                  {bootstrapCalibrationStatus.status === 'available' && (
                    <ActionButton disabled={bootstrapCalibrationBusy || bootstrapSaving || unknownBlocked} busy={bootstrapCalibrationBusy} onClick={calibrateBootstrap}>
                      {bootstrapCalibrationBusy ? t('bootstrap.calibrationBusy') : t('bootstrap.calibration')}
                    </ActionButton>
                  )}
                  {bootstrapItems.some(item => item.calibration !== undefined) && (
                    <ActionButton disabled={bootstrapSaving || unknownBlocked} onClick={useOriginalBootstrap}>
                      {t('bootstrap.calibrationUseOriginal')}
                    </ActionButton>
                  )}
                </div>
              )}
              {bootstrapCalibrationError !== undefined && (
                <div className="charter-notice charter-notice--warning" role="alert">
                  {t('bootstrap.calibrationFailed')}
                  {bootstrapCalibrationError.code !== undefined && <span>{errorLabel(bootstrapCalibrationError.code, t)}</span>}
                  <ErrorDetails detail={bootstrapCalibrationError.message} t={t} />
                </div>
              )}
              {bootstrapCalibrationSummary !== undefined && (
                <div className="charter-notice charter-notice--warning" role="status">
                  {bootstrapCalibrationSummary.partial
                    ? t('bootstrap.calibrationPartial', {
                        completed: bootstrapCalibrationSummary.completedBatches,
                        total: bootstrapCalibrationSummary.batchCount,
                        failed: bootstrapCalibrationSummary.failedBatches,
                      })
                    : t('bootstrap.calibrationIncomplete', { excluded: bootstrapCalibrationSummary.excludedCount })}
                </div>
              )}
              {bootstrapCalibrationConflicts !== undefined && bootstrapCalibrationConflicts.length > 0 && (
                <div className="charter-notice charter-notice--warning" role="status">
                  {t('bootstrap.calibrationConflicts', { count: bootstrapCalibrationConflicts.length })}
                </div>
              )}
              {bootstrapCalibrationStatus?.status === 'consent-required' && (
                <div className="charter-notice charter-notice--warning" role="status">
                  <span>{t('bootstrap.calibrationConsent')}</span>
                  <ActionButton onClick={() => setCalibrationDisclosureOpen(true)}>{t('bootstrap.calibrationDisclosure')}</ActionButton>
                </div>
              )}
              {calibrationDisclosureOpen && (
                <div className="charter-notice charter-notice--warning" role="dialog" aria-modal="false" aria-label={t('bootstrap.calibrationDisclosure')}>
                  <p>{t('bootstrap.calibrationDisclosureText')}</p>
                  <p className="charter-hint">{t('bootstrap.calibrationDisclosureSettings')}</p>
                  <ActionButton onClick={() => setCalibrationDisclosureOpen(false)}>{t('changeset.close')}</ActionButton>
                </div>
              )}
              <span className="charter-source">
                {bootstrap.source.shadowedTokens === undefined
                  ? t('bootstrap.sourcePlain')
                  : t('bootstrap.source', { tokens: bootstrap.source.shadowedTokens })}
              </span>
              {bootstrapLanguage?.status === 'translated' && (
                <span className="charter-hint" role="status">{t('bootstrap.languageTranslated', {
                  language: bootstrapLanguage.requested === 'zh' ? t('locale.zh') : t('locale.en'),
                })}</span>
              )}
              {bootstrapLanguage?.status === 'pending' && (
                <span className="charter-hint" role="status">{t('bootstrap.languagePending', {
                  language: bootstrapLanguage.requested === 'zh' ? t('locale.zh') : t('locale.en'),
                })}</span>
              )}
              {bootstrapLanguage?.status === 'partial' && (
                <div className="charter-notice charter-notice--warning" role="status">
                  {t('bootstrap.languagePartial', {
                    language: bootstrapLanguage.requested === 'zh' ? t('locale.zh') : t('locale.en'),
                  })}
                  <ErrorDetails detail={bootstrapLanguage.reason} t={t} />
                </div>
              )}
              {(bootstrapLanguage?.status === 'unavailable' || bootstrapLanguage?.status === 'failed' || bootstrapLanguage?.status === 'disabled') && (
                <div className="charter-notice charter-notice--warning" role="status">
                  {t('bootstrap.languageFallback', {
                    language: bootstrapLanguage.requested === 'zh' ? t('locale.zh') : t('locale.en'),
                  })}
                  <ErrorDetails detail={bootstrapLanguage.reason} t={t} />
                </div>
              )}
              {bootstrapDraftLang !== undefined && bootstrapLanguage?.status !== 'translated' && (
                <span className="charter-hint">{t('bootstrap.languageTag', {
                  language: bootstrapDraftLang === 'zh' ? t('locale.zh') : bootstrapDraftLang === 'en' ? t('locale.en') : t('locale.mixed'),
                })}</span>
              )}
              <div className="charter-bootstrap__summary">
                <StatusTag tone="info">{t('bootstrap.summary', { active: bootstrapPlan.active, pending: bootstrapPlan.pending })}</StatusTag>
                <span role="status">
                  {t('bootstrap.reviewCounts', {
                    total: bootstrapItems.length,
                    visible: Math.min(bootstrapItems.length, bootstrapVisibleCount),
                    selected: bootstrapItems.filter(item => item.selected).length,
                  })}
                </span>
                <ActionButton disabled={bootstrapSaving || unknownBlocked} onClick={() => draft.setVisibleBootstrapSelected(true)}>
                  {t('bootstrap.selectShown', { count: Math.min(bootstrapItems.length, bootstrapVisibleCount) })}
                </ActionButton>
                <ActionButton disabled={bootstrapSaving || unknownBlocked} onClick={() => draft.setVisibleBootstrapSelected(false)}>
                  {t('bootstrap.clearShown')}
                </ActionButton>
              </div>
              {bootstrapObjectiveRef?.startsWith('c-') === true && (
                <div className="charter-notice charter-notice--warning" role="status">
                  {t('bootstrap.calibrationObjectiveWarning')}
                </div>
              )}
              {view.objective === null && (
                <label className="charter-bootstrap__field">
                  <span className="charter-fieldlabel">{t('bootstrap.objective')}</span>
                  <textarea
                    id={`${bootstrapId}-objective`}
                    value={bootstrapObjective}
                    rows={2}
                    disabled={bootstrapSaving || unknownBlocked}
                    aria-label={t('bootstrap.objective')}
                    aria-invalid={bootstrapObjectiveOver || inspectUserText(bootstrapObjective).issue !== undefined}
                    aria-describedby={`${bootstrapId}-objective-budget`}
                    onChange={event => draft.setBootstrapObjective(event.target.value)}
                  />
                  <span id={`${bootstrapId}-objective-budget`} className={`charter-budget${bootstrapObjectiveOver ? ' is-over' : ''}`}>
                    {bootstrapObjectiveOver
                      ? t('budget.objectiveOver', { limit: formatBytes(t, view.limits.maxObjectiveBytes) })
                      : `${formatBytes(t, normalizedBytes(bootstrapObjective))} / ${formatBytes(t, view.limits.maxObjectiveBytes)}`}
                  </span>
                </label>
              )}
              {(() => {
                const ordered = [
                  ...bootstrapItems.filter(item => item.kind === 'invariant').map(item => ({ item, kind: 'invariant' as const })),
                  ...bootstrapItems.filter(item => item.kind === 'deliverable').map(item => ({ item, kind: 'deliverable' as const })),
                ]
                const visible = ordered.slice(0, bootstrapVisibleCount)
                const groups = [
                  { kind: 'invariant' as const, label: t('bootstrap.groupInvariants'), items: visible.filter(entry => entry.kind === 'invariant') },
                  { kind: 'deliverable' as const, label: t('bootstrap.groupDeliverables'), items: visible.filter(entry => entry.kind === 'deliverable') },
                ]
                return (
                  <>
                    {groups.map(group => group.items.length === 0 ? null : (
                      <div className="charter-bootstrap__group" key={group.kind}>
                        <h4>{group.label} ({group.items.length})</h4>
                        {group.items.map(({ item }) => {
                          const index = ordered.findIndex(entry => entry.item.id === item.id)
                          const bytes = normalizedBytes(item.text)
                          const outcome = bootstrapPlan.outcomes[item.id]
                          const checkboxId = `${bootstrapId}-include-${item.id}`
                          const textId = `${bootstrapId}-text-${item.id}`
                          const oversizedUnedited = item.oversized === true && item.text === item.originalText
                          return (
                            <div className="charter-bootstrap__item" key={item.id}>
                              <input
                                id={checkboxId}
                                type="checkbox"
                                checked={item.selected}
                                disabled={bootstrapSaving || unknownBlocked || oversizedUnedited}
                                aria-label={t('bootstrap.includeAria', { index: index + 1 })}
                                aria-describedby={`${textId}-meta`}
                                onChange={event => draft.updateBootstrapItem(item.id, { selected: event.target.checked })}
                              />
                              <div className="charter-draftfield">
                                <label className="charter-bootstrap__textlabel" htmlFor={textId}>{t('bootstrap.editAria', { index: index + 1 })}</label>
                                <textarea
                                  id={textId}
                                  value={item.text}
                                  rows={2}
                                  disabled={bootstrapSaving || unknownBlocked}
                                  aria-invalid={item.text.trim().length === 0 || normalizedBytes(item.text) > view.limits.maxItemBytes || inspectUserText(item.text).issue !== undefined}
                                  aria-describedby={`${textId}-meta`}
                                  onChange={event => draft.updateBootstrapItem(item.id, { text: event.target.value })}
                                />
                                <span className="charter-draftfield__meta" id={`${textId}-meta`}>
                                  {outcome !== undefined && (
                                    <StatusTag tone={outcome === 'active' ? 'success' : 'warning'}>
                                      {outcome === 'active' ? t('bootstrap.outcomeActive') : t('bootstrap.outcomePending')}
                                    </StatusTag>
                                  )}
                                  <span className={`charter-budget${bytes > view.limits.maxItemBytes ? ' is-over' : ''}`}>
                                    {bytes > view.limits.maxItemBytes
                                      ? t('bootstrap.itemOver', { limit: formatBytes(t, view.limits.maxItemBytes) })
                                      : `${formatBytes(t, bytes)} / ${formatBytes(t, view.limits.maxItemBytes)}`}
                                  </span>
                                  {item.foldCount !== undefined && item.foldCount > 1 && (
                                    <span className="charter-hint">{t('bootstrap.foldedHint', { count: item.foldCount })}</span>
                                  )}
                                  {item.truncatedFrom !== undefined && (
                                    <span className="charter-hint">{t('bootstrap.truncatedHint', { bytes: String(item.truncatedFrom) })}</span>
                                  )}
                                  {item.calibration?.uncertain === true && (
                                    <span className="charter-hint">{t('bootstrap.calibrationUncertain')}</span>
                                  )}
                                  {item.calibration !== undefined && item.calibration.mergedCount > 0 && (
                                    <span className="charter-hint">{t('bootstrap.calibrationMerged', { count: item.calibration.mergedCount })}</span>
                                  )}
                                  {item.calibration?.degradedParts !== undefined && (
                                    <span className="charter-hint">{t('bootstrap.calibrationDegraded', { count: item.calibration.degradedParts })}</span>
                                  )}
                                  {item.calibration?.mergedFrom !== undefined && item.calibration.mergedFrom.length > 0 && (
                                    <details className="charter-error-details">
                                      <summary>{t('bootstrap.calibrationOriginal')}</summary>
                                      <pre>{item.calibration.mergedFrom.map(entry => entry.text).join('\n\n')}</pre>
                                    </details>
                                  )}
                                  {oversizedUnedited && (
                                    <span className="charter-hint">{t('bootstrap.oversizedHint')}</span>
                                  )}
                                </span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ))}
                    {ordered.length > visible.length && (
                      <ActionButton disabled={bootstrapSaving || unknownBlocked} onClick={() => draft.showMoreBootstrapCandidates(40)}>
                        {t('bootstrap.showMore', { count: Math.min(40, ordered.length - visible.length) })}
                      </ActionButton>
                    )}
                  </>
                )
              })()}
              {bootstrapTextIssue !== undefined && (
                <div className="charter-notice charter-notice--danger" role="alert">
                  {textIssueMessage(bootstrapTextIssue.issue, t)}
                  {bootstrapTextIssue.where === 'candidate'
                    ? ` (${t('bootstrap.editAria', { index: (bootstrapTextIssue.index ?? 0) + 1 })})`
                    : ''}
                </div>
              )}
              {bootstrapBudgetOver && (
                <div className="charter-notice charter-notice--danger" role="alert">
                  {t('bootstrap.overBudget', { limit: formatBytes(t, view.limits.maxPromptBytes) })}
                </div>
              )}
              {bootstrapPlan.pending > 0 && (
                <div className="charter-notice charter-notice--warning" role="note">
                  {bootstrapPlan.pending === 1
                    ? t('bootstrap.pendingOne')
                    : t('bootstrap.pendingOther', { count: bootstrapPlan.pending })}
                </div>
              )}
              {bootstrapStorageOver && (
                <div className="charter-notice charter-notice--danger" role="alert">{t('bootstrap.overItems')}</div>
              )}
              {bootstrapProblem !== null && bootstrapProblem.kind === 'save-failed' && (
                <div className="charter-notice charter-notice--warning" role="alert">
                  {bootstrapProblemText(bootstrapProblem, t)}
                  <ErrorDetails detail={bootstrapProblem.detail} t={t} />
                </div>
              )}
              <div className="charter-bootstrap__actions">
                <ActionButton variant="primary" className="charter-actionbar__primary" disabled={bootstrapReplay ? bootstrapSaving : !canApplyBootstrap} ariaDescribedBy={applyHintId} onClick={applyBootstrapDraft} busy={bootstrapSaving}>
                  {bootstrapSaving ? t('footer.applying') : bootstrapReplay ? t('footer.retryApply') : t('bootstrap.apply')}
                </ActionButton>
                <ActionButton disabled={bootstrapSaving || unknownBlocked} onClick={() => draft.dismissBootstrap()}>
                  {t('bootstrap.discard')}
                </ActionButton>
                {unknownReplay && (
                  <ActionButton variant="outline" onClick={abandonUnknown}>
                    {confirmAbandon ? t('footer.abandonConfirm') : t('footer.abandon')}
                  </ActionButton>
                )}
              </div>
            </section>
          )}
        </>
      )}

      {area === 'review' && (pendingItemProposals.length > reviewLimit
        || inactiveItems.length > reviewLimit
        || closedObjectiveProposals.length > reviewLimit
        || pendingObjectiveProposals.length > reviewLimit
        || (view.proposalBatches?.length ?? 0) > reviewLimit) && (
        <div className="charter-recovery__actions">
          <ActionButton variant="outline" onClick={() => setReviewLimit(current => current + 50)}>
            {t('history.showMore', { count: 50 })}
          </ActionButton>
        </div>
      )}
    </>
  )
}
