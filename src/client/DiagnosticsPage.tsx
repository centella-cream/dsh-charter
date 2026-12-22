import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { selectProjectedFacts } from '../core/prompt.js'
import { buildStandingEnvelope, STANDING_TOOL_MAX_BYTES, STANDING_TOOL_MAX_ITEMS } from '../core/standing-envelope.js'
import type { CharterItem } from '../core/schemas.js'
import type { PaneScope } from './pane-scope.js'
import { ActionButton, ErrorDetails, StatusTag } from './pane-ui.js'
import { archiveHealthLabel, errorLabel, formatBytes, formatTimestamp, lifecycleLabel, shortText } from './pane-format.js'
import { PAGE_ORDER } from './page-order.js'
import { guidanceStateLabel } from './GuidanceStrip.js'

/** Lightweight Maintenance & Recovery utility view (opened from the header utility toggle, not a primary tab). */
export function DiagnosticsPage({ scope }: { readonly scope: PaneScope }): ReactNode {
  const {
    abandonUnknown,
    activeArchiveKey,
    archiveCacheProblem,
    archiveEntries,
    archiveInputRef,
    archivePreview,
    archiveSource,
    area,
    bootstrapReplay,
    bootstrapCalibrationStatus,
    bootstrapCalibrationUsage,
    bootstrapCalibrationFailureCount,
    canExport,
    capabilities,
    chooseArchive,
    chooseCachedArchive,
    confirmAbandon,
    confirmRecovery,
    draft,
    draftOpen,
    draftState,
    errorText,
    exportArchive,
    exportProblem,
    exportableState,
    exporting,
    formattedPreview,
    goSection,
    initAdmission,
    initializeEmpty,
    integrityByItem,
    integrityFeedback,
    maintenanceEnabled,
    maintenanceProblem,
    maintenanceReplay,
    ops,
    preview,
    previewBytes,
    previewMode,
    recordDigest,
    recordState,
    recoveryBusy,
    restoreAdmission,
    restoreArchive,
    restoreArchiveReady,
    restoreTarget,
    retainedArchive,
    setConfirmRecovery,
    setIntegrityByItem,
    setIntegrityFeedback,
    setPreviewMode,
    setValidatorExpectation,
    setValidatorFeedback,
    setValidatorItemId,
    setValidatorKind,
    setValidatorPath,
    setValidatorRunning,
    source,
    t,
    unknownBlocked,
    validatorExpectation,
    validatorFeedback,
    validatorItemId,
    validatorKind,
    validatorPath,
    validatorRunning,
    view,
  } = scope

  const [probeBatchFeedback, setProbeBatchFeedback] = useState<string | null>(null)
  const [probeBatchBusy, setProbeBatchBusy] = useState(false)
  const [execDiag, setExecDiag] = useState<import('../host/types.js').CharterExecutionDiagnosticsResult | undefined>(undefined)

  useEffect(() => {
    if (area !== 'diagnostics' || source.executionDiagnostics === undefined) return
    let disposed = false
    source.executionDiagnostics().then(result => {
      if (!disposed && result !== undefined) setExecDiag(result)
    }).catch(() => undefined)
    return () => { disposed = true }
  }, [area, source, view.revision])

  const standingEnvelope = useMemo(() => {
    try {
      return buildStandingEnvelope(
        view.items as unknown as CharterItem[],
        view.revision,
        view.objective?.current.text ?? null,
      )
    } catch {
      return null
    }
  }, [view])

  const projectedFacts = useMemo(() => selectProjectedFacts(view.items), [view.items])
  const envelopePercent = standingEnvelope === null
    ? 0
    : Math.min(999, Math.round((standingEnvelope.bytes / STANDING_TOOL_MAX_BYTES) * 100))
  const envelopeState = standingEnvelope === null
    ? null
    : standingEnvelope.bytes > STANDING_TOOL_MAX_BYTES
      ? 'over'
      : envelopePercent >= 80 ? 'near' : 'ok'

  const envWithProbes = useMemo(() => view.items.filter(item =>
    item.kind === 'environment' && item.review === 'accepted' && item.lifecycle === 'current' && item.probe !== undefined), [view.items])
  const invalidProbeCount = envWithProbes.filter(item => item.validity?.state === 'invalid').length
  const totalProjectedFacts = projectedFacts.projectedDecisions.length + projectedFacts.projectedEnvironments.length
  const totalCappedFacts = projectedFacts.cappedDecisions.length + projectedFacts.cappedPinnedEnvironments.length
  const nonIntactItems = useMemo(() => {
    if (integrityByItem === null) return []
    return view.items.filter(item => {
      const st = integrityByItem[item.id]
      return st !== undefined && st !== 'intact' && st !== 'none'
    })
  }, [integrityByItem, view.items])

  if (area !== 'diagnostics') return null

  const runBoundProbes = async (): Promise<void> => {
    if (source.runValidators === undefined || envWithProbes.length === 0) return
    setProbeBatchBusy(true)
    setProbeBatchFeedback(null)
    try {
      const requests = envWithProbes.flatMap(item =>
        item.kind === 'environment' && item.probe !== undefined
          ? [{ itemId: item.id, validator: item.probe }]
          : [])
      const result = await source.runValidators(requests)
      if (!result.ok) {
        setProbeBatchFeedback(errorLabel(result.code, t))
      } else {
        const valid = result.results.filter(row => row.state === 'valid').length
        const invalid = result.results.filter(row => row.state === 'invalid').length
        const unknown = result.results.filter(row => row.state === 'unknown').length
        setProbeBatchFeedback(t('facts.probeRunSummary', { valid, invalid, unknown }))
      }
    } catch {
      setProbeBatchFeedback(t('validators.failed'))
    } finally {
      setProbeBatchBusy(false)
    }
  }

  return (
    <>
      <div className="charter-utilbar" style={{ order: PAGE_ORDER.diagnostics.header }}>
        <div className="charter-cardtitle">
          <h3>{t('maintenance.title')}</h3>
        </div>
        <ActionButton variant="ghost" onClick={() => goSection('overview')}>
          ← {t('maintenance.back')}
        </ActionButton>
      </div>

      <section className="charter-health-grid" aria-label={t('nav.diagnostics')} style={{ order: PAGE_ORDER.diagnostics.health }}>
        <div className="charter-health-tile">
          <span className="charter-health-tile__label">{t('diagnostics.overviewContext')}</span>
          <span className="charter-health-tile__value">{formatBytes(t, previewBytes)} / {formatBytes(t, view.limits.maxPromptBytes)}</span>
          <span className="charter-health-tile__sub">{t('diagnostics.envelopeItems')}: {standingEnvelope?.itemCount ?? 0}</span>
        </div>
        <div className="charter-health-tile">
          <span className="charter-health-tile__label">{t('diagnostics.overviewMemory')}</span>
          <span className="charter-health-tile__value">{totalProjectedFacts}</span>
          <span className="charter-health-tile__sub">
            {t('diagnostics.overviewMemorySub', {
              projected: totalProjectedFacts,
              capped: totalCappedFacts,
              invalid: invalidProbeCount,
            })}
          </span>
          {source.runValidators !== undefined && envWithProbes.length > 0 && (
            <ActionButton variant="outline" disabled={probeBatchBusy} busy={probeBatchBusy} onClick={() => { void runBoundProbes() }}>
              {t('facts.probeRun')} ({envWithProbes.length})
            </ActionButton>
          )}
          {probeBatchFeedback !== null && <span className="charter-hint" role="status">{probeBatchFeedback}</span>}
        </div>
        <div className="charter-health-tile">
          <span className="charter-health-tile__label">{t('diagnostics.overviewReady')}</span>
          <span className="charter-health-tile__value">
            {recordState?.kind === 'healthy' ? t('recovery.healthy') : t('recovery.unknown')}
          </span>
          <span className="charter-health-tile__sub">
            rev {view.revision}
            {execDiag?.ok === true && execDiag.stall.signals.length > 0 ? ` · ${execDiag.stall.signals[0]!.detail}` : ''}
          </span>
          {execDiag?.ok === true && execDiag.guidance !== undefined && (
            <span className="charter-health-tile__sub">
              {t('guidance.title')}: {t('guidance.protocol')} {guidanceStateLabel(execDiag.guidance.protocol, t)} · {t('guidance.reanchor')} {guidanceStateLabel(execDiag.guidance.reanchor.state, t)} · {t('guidance.guard')} {guidanceStateLabel(execDiag.guidance.completionGuard.state, t)}
            </span>
          )}
          {execDiag?.ok === true
            && execDiag.relationCoverage !== undefined
            && execDiag.relationCoverage.connected + execDiag.relationCoverage.isolated > 0 && (
            <div className="charter-execution__meta">
              <span className="charter-hint" role="status">
                {t('diagnostics.relationCoverage', {
                  connected: String(execDiag.relationCoverage.connected),
                  total: String(execDiag.relationCoverage.connected + execDiag.relationCoverage.isolated),
                })}
              </span>
            </div>
          )}
        </div>
      </section>

      <section id="charter-diagnostics-preview" className="charter-card charter-preview" style={{ order: PAGE_ORDER.diagnostics.contextPreview }}>
        <div className="charter-preview__meta">
          <div className="charter-cardtitle">
            <h3>{t('preview.title')}</h3>
          </div>
          <StatusTag tone="info">{t('preview.bytesLabel', { bytes: formatBytes(t, previewBytes) })}</StatusTag>
        </div>
        <p className="charter-copy">{t('preview.subtitle')}</p>
        {(draftOpen || bootstrapReplay) && ops.length === 0 && (
          <div className="charter-notice" role="note">{t('footer.draftStatus')}</div>
        )}
        <div className="charter-preview__toolbar" role="group" aria-label={t('preview.viewLabel')}>
          <button
            type="button"
            className={`charter-preview__view${previewMode === 'formatted' ? ' is-active' : ''}`}
            aria-pressed={previewMode === 'formatted'}
            disabled={preview === '' || formattedPreview === null}
            onClick={() => setPreviewMode('formatted')}
          >
            {t('preview.formatted')}
          </button>
          <button
            type="button"
            className={`charter-preview__view${previewMode === 'exact' ? ' is-active' : ''}`}
            aria-pressed={previewMode === 'exact'}
            onClick={() => setPreviewMode('exact')}
          >
            {t('preview.exact')}
          </button>
          <span className="charter-hint">
            {preview === ''
              ? t('preview.emptyHint')
              : previewMode === 'formatted'
                ? formattedPreview === null ? t('preview.formattedUnavailable') : t('preview.formattedHint')
                : t('preview.exactHint')}
          </span>
        </div>
        <pre>
          {preview === ''
            ? t('preview.empty')
            : previewMode === 'formatted' && formattedPreview !== null
              ? formattedPreview
              : preview}
        </pre>
        <p className="charter-hint">{t('budget.recordLimit', { limit: formatBytes(t, view.limits.maxRecordBytes) })}</p>
      </section>

      <section id="charter-recovery" className="charter-card charter-section" aria-labelledby="charter-recovery-title" style={{ order: PAGE_ORDER.diagnostics.recovery }}>
        <div className="charter-cardhead">
          <div className="charter-cardtitle">
            <h3 id="charter-recovery-title">{t('recovery.title')}</h3>
          </div>
          <StatusTag tone={recordState?.kind === 'healthy' ? 'success' : 'warning'}>
            {recordState?.kind === 'healthy'
              ? t('recovery.healthy')
              : recordState?.kind === 'absent-unconfirmed'
                ? t('recovery.absent')
                : recordState?.kind === 'invalid'
                  ? recordState.reason === 'future-schema'
                    ? t('recovery.futureSchema')
                    : t('recovery.invalid')
                  : recordState?.kind === 'lifecycle-mismatch'
                    ? t('recovery.mismatch')
                    : recordState?.kind === 'write-uncertain'
                      ? t('recovery.uncertain')
                      : t('recovery.unknown')}
          </StatusTag>
        </div>
        <dl className="charter-recovery__facts">
          <div><dt>{t('recovery.revision')}</dt><dd>{view.revision}</dd></div>
          <div><dt>{t('recovery.lifecycle')}</dt><dd><code>{lifecycleLabel(view.lifecycle)}</code></dd></div>
          <div><dt>{t('recovery.digest')}</dt><dd><code>{recordDigest === undefined ? '-' : shortText(recordDigest.replace('sha256:', ''), 20)}</code></dd></div>
          {view.overBudget && <div><dt>{t('recovery.overBudget')}</dt><dd>!</dd></div>}
        </dl>
        <div className="charter-recovery__actions">
          <ActionButton variant="outline" disabled={!canExport || recoveryBusy || exporting} onClick={exportArchive} busy={exporting}>
            {t('recovery.export')}
          </ActionButton>
          {!maintenanceEnabled && (
            <span className="charter-hint" role="note">
              {capabilities?.recordMaintenanceReason === 'record-limit' ? t('recovery.recordLimit') : t('recovery.capabilityUnavailable')}
            </span>
          )}
          {maintenanceEnabled && !exportableState && <span className="charter-hint" role="note">{t('recovery.noRawRecord')}</span>}
        </div>
        {exportProblem !== null && <p className="charter-hint" role="alert">{exportProblem}</p>}
        <p className="charter-hint">{t('recovery.sensitive')}</p>

        {recordState?.kind === 'write-uncertain' && (
          <div className="charter-notice charter-notice--warning" role="alert"><span>{t('recovery.writeUncertain')}</span></div>
        )}
        {recordState?.kind === 'absent-unconfirmed' && (
          <div className="charter-notice" role="note"><span>{t('recovery.absentHint')}</span></div>
        )}
        {maintenanceProblem !== null && (
          <div className="charter-notice charter-notice--warning" role="alert">
            <span>
              {t('recovery.problem')}
              {maintenanceProblem.code === undefined ? '' : ` (${errorText(String(maintenanceProblem.code))})`}
            </span>
            <ErrorDetails detail={maintenanceProblem.detail} t={t} />
            <ActionButton variant="outline" onClick={() => draft.dismissMaintenanceProblem()}>{t('recovery.dismiss')}</ActionButton>
          </div>
        )}
        {draftState.maintenanceSaving && (
          <div className="charter-notice" role="status"><span>{t('recovery.inFlight')}</span></div>
        )}
        {(maintenanceReplay || (unknownBlocked && (draftState.attempt?.kind === 'initialize' || draftState.attempt?.kind === 'restore'))) && (
          <div className="charter-recovery__problem">
            <div className="charter-notice" role="status"><span>{t('recovery.unknownOutcome')}</span></div>
            {retainedArchive != null && (
              <dl className="charter-recovery__retained">
                <div><dt>{t('recovery.sourceSession')}</dt><dd>{retainedArchive.source.sessionId}</dd></div>
                <div><dt>{t('recovery.lifecycle')}</dt><dd>{retainedArchive.source.lifecycle}</dd></div>
                <div><dt>{t('recovery.previewRevision')}</dt><dd>{retainedArchive.source.revision ?? '-'}</dd></div>
                <div><dt>{t('recovery.previewDigest')}</dt><dd>{retainedArchive.source.recordDigest}</dd></div>
                <div><dt>{t('recovery.payloadDigest')}</dt><dd>{retainedArchive.payloadDigest}</dd></div>
              </dl>
            )}
            <div className="charter-recovery__actions">
              {maintenanceReplay && <ActionButton variant="primary" onClick={() => void draft.retryMaintenance()}>{t('recovery.retry')}</ActionButton>}
              <ActionButton variant="outline" onClick={abandonUnknown}>
                {confirmAbandon ? t('footer.abandonConfirm') : t('recovery.abandon')}
              </ActionButton>
            </div>
          </div>
        )}

        {maintenanceEnabled && (
          <>
            <span className="charter-fieldlabel">{t('recovery.cacheTitle')}</span>
            {archiveCacheProblem !== null ? (
              <p className="charter-archivecache__empty" role="alert">{archiveCacheProblem}</p>
            ) : archiveEntries.length === 0 ? (
              <p className="charter-archivecache__empty">{t('recovery.cacheEmpty')}</p>
            ) : (
              <ul className="charter-archivecache__list" aria-label={t('recovery.cacheAria')}>
                {archiveEntries.map(entry => (
                  <li key={entry.key}>
                    <button
                      type="button"
                      aria-pressed={activeArchiveKey === entry.key}
                      className={`charter-archivecache__item${activeArchiveKey === entry.key ? ' is-active' : ''}`}
                      onClick={() => chooseCachedArchive(entry)}
                    >
                      <span>{t('recovery.cacheRevision', { revision: entry.revision })}</span>
                      <span className="charter-archivecache__meta">
                        {formatTimestamp(entry.archivedAt)} · {shortText(entry.recordDigest.replace('sha256:', ''), 16)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <details className="charter-recovery__import">
              <summary>{t('recovery.importTitle')}</summary>
              <p className="charter-hint">{t('recovery.importHint')}</p>
              <input
                ref={archiveInputRef}
                aria-label={t('recovery.chooseFile')}
                type="file"
                accept="application/json,.json"
                disabled={recoveryBusy || unknownBlocked}
                onChange={event => {
                  const file = event.currentTarget.files?.[0]
                  if (file !== undefined) chooseArchive(file)
                }}
              />
            </details>
          </>
        )}

        {archivePreview !== null && (
          <div className="charter-recovery__preview">
            <strong>{t('recovery.previewTitle')}</strong>
            <span className="charter-hint">{t('recovery.selected')}: {archivePreview.fileName}</span>
            {archivePreview.errorKey !== undefined ? (
              <span role="alert">{t(archivePreview.errorKey as never, archivePreview.errorParams as never)}</span>
            ) : (
              <dl>
                <div><dt>{t('recovery.previewHealth')}</dt><dd>{archivePreview.health === undefined ? '-' : archiveHealthLabel(archivePreview.health, t)}</dd></div>
                <div><dt>{t('recovery.previewRevision')}</dt><dd>{archivePreview.revision ?? '-'}</dd></div>
                <div><dt>{t('recovery.previewLifecycle')}</dt><dd><code>{lifecycleLabel(archivePreview.lifecycle)}</code></dd></div>
                <div><dt>{t('recovery.previewDigest')}</dt><dd><code>{archivePreview.digest === undefined ? '-' : shortText(archivePreview.digest.replace('sha256:', ''), 20)}</code></dd></div>
                <div><dt>{t('recovery.exportedAt')}</dt><dd>{formatTimestamp(archivePreview.exportedAt)}</dd></div>
                <div><dt>{t('recovery.sourceSession')}</dt><dd><code>{shortText(archivePreview.sourceSession ?? '-', 24)}</code></dd></div>
                <div><dt>{t('recovery.payloadDigest')}</dt><dd>{archivePreview.payloadDigestOk === true ? t('recovery.verified') : t('recovery.unverified')}</dd></div>
              </dl>
            )}
          </div>
        )}

        {recordState?.kind === 'absent-unconfirmed' && (
          <div className="charter-recovery__actions">
            <ActionButton variant={confirmRecovery === 'initialize' ? 'primary' : 'outline'} disabled={!maintenanceEnabled || recoveryBusy || !initAdmission.ok} onClick={initializeEmpty}>
              {confirmRecovery === 'initialize' ? t('recovery.initializeConfirm') : t('recovery.initialize')}
            </ActionButton>
            {confirmRecovery === 'initialize' && (
              <ActionButton variant="outline" onClick={() => setConfirmRecovery(null)}>{t('recovery.cancel')}</ActionButton>
            )}
            {!initAdmission.ok && <span className="charter-hint" role="note">{t(`recovery.reason.${initAdmission.reason}` as never)}</span>}
          </div>
        )}

        {restoreTarget && (
          <div className="charter-recovery__actions">
            <ActionButton variant={confirmRecovery === 'restore' ? 'primary' : 'outline'} disabled={!maintenanceEnabled || recoveryBusy || !restoreAdmission.ok || !restoreArchiveReady} onClick={restoreArchive}>
              {confirmRecovery === 'restore'
                ? t('recovery.restoreConfirm')
                : archiveSource === 'file' ? t('recovery.restoreFile') : t('recovery.restoreCached')}
            </ActionButton>
            {confirmRecovery === 'restore' && (
              <ActionButton variant="outline" onClick={() => setConfirmRecovery(null)}>{t('recovery.cancel')}</ActionButton>
            )}
            <span className="charter-hint">
              {archivePreview?.archive === undefined ? t('recovery.noPreview') : restoreArchiveReady ? t('recovery.readyToRestore') : t('recovery.diagnosticOnly')}
            </span>
            {!restoreAdmission.ok && <span className="charter-hint" role="note">{t(`recovery.reason.${restoreAdmission.reason}` as never)}</span>}
          </div>
        )}
      </section>

      <details className="charter-card charter-disclosure" style={{ order: PAGE_ORDER.diagnostics.tools }}>
        <summary>
          <span className="charter-disclosure__caret" aria-hidden="true">▸</span>
          <h3>{t('diagnostics.toolsTitle')}</h3>
          <span className="charter-hint">{t('diagnostics.toolsSummary')}</span>
        </summary>
        <div className="charter-maintenance-stack">
          {source.sourceIntegrity !== undefined && (
            <div className="charter-maintenance-section" aria-labelledby="charter-integrity-title">
              <div className="charter-cardhead">
                <h4 id="charter-integrity-title">{t('integrity.title')}</h4>
                <ActionButton
                  variant="outline"
                  onClick={() => {
                    void (async () => {
                      try {
                        const result = await source.sourceIntegrity!()
                        if (result.ok) {
                          const byItem: Record<string, 'intact' | 'changed' | 'unavailable' | 'none'> = {}
                          for (const row of result.items) {
                            byItem[row.itemId] = row.integrity === 'not-applicable' ? 'none' : row.integrity
                          }
                          setIntegrityByItem(byItem)
                          const changed = result.items.filter(item => item.integrity !== 'intact').length
                            + result.batches.filter(batch => batch.integrity !== 'intact' && batch.integrity !== 'not-applicable').length
                          setIntegrityFeedback(t('integrity.summary', {
                            count: result.items.length + result.batches.length,
                            changed,
                          }) + (result.truncated === true ? ` ${t('integrity.truncated')}` : ''))
                        } else {
                          setIntegrityFeedback(errorLabel(result.code, t))
                        }
                      } catch {
                        setIntegrityFeedback(t('validators.failed'))
                      }
                    })()
                  }}
                >
                  {t('integrity.check')}
                </ActionButton>
              </div>
              <p className="charter-hint">{t('integrity.hint')}</p>
              {integrityFeedback !== null && <p className="charter-hint" role="status">{integrityFeedback}</p>}
              {nonIntactItems.length > 0 && (
                <ul className="charter-timeline">
                  {nonIntactItems.map(item => (
                    <li key={item.id} className="charter-timeline__row">
                      <span className="charter-timeline__text">{item.text}</span>
                      <StatusTag tone="warning">{t(`integrity.state.${integrityByItem![item.id]}` as never)}</StatusTag>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {source.runValidators !== undefined && (
            <div className="charter-maintenance-section" aria-labelledby="charter-validator-title">
              <h4 id="charter-validator-title">{t('validators.title')}</h4>
              <p className="charter-hint">{t('validators.hint')}</p>
              <div className="charter-validator__form">
                <label className="charter-validator__field">
                  <span className="charter-fieldlabel">{t('validators.targetLabel')}</span>
                  <select aria-label={t('validators.itemAria')} value={validatorItemId} onChange={event => setValidatorItemId(event.target.value)}>
                    <option value="">{t('validators.pickItem')}</option>
                    {view.items
                      .filter(item => item.review === 'accepted' && item.lifecycle === 'current')
                      .map(item => (
                        <option key={item.id} value={item.id} title={item.text}>
                          {item.kind === 'invariant' ? t('invariants.kicker') : item.kind === 'deliverable' ? t('deliverables.kicker') : item.kind === 'decision' ? t('kinds.decision') : t('kinds.environment')} · {shortText(item.text, 20)}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="charter-validator__row">
                  <label className="charter-validator__field">
                    <span className="charter-fieldlabel">{t('validators.methodLabel')}</span>
                    <select aria-label={t('validators.kindAria')} value={validatorKind} onChange={event => setValidatorKind(event.target.value as typeof validatorKind)}>
                      <option value="workspace.path-exists">{t('validators.kind.path-exists')}</option>
                      <option value="workspace.file-digest">{t('validators.kind.file-digest')}</option>
                      <option value="workspace.file-contains">{t('validators.kind.file-contains')}</option>
                    </select>
                  </label>
                  <label className="charter-validator__field">
                    <span className="charter-fieldlabel">{t('validators.pathLabel')}</span>
                    <input aria-label={t('validators.pathAria')} placeholder={t('validators.pathPlaceholder')} value={validatorPath} onChange={event => setValidatorPath(event.target.value)} />
                  </label>
                </div>
                {validatorKind !== 'workspace.path-exists' && (
                  <label className="charter-validator__field">
                    <span className="charter-fieldlabel">{t('validators.expectationLabel')}</span>
                    <input
                      aria-label={t('validators.expectationAria')}
                      placeholder={validatorKind === 'workspace.file-digest' ? 'sha256:...' : t('validators.containsPlaceholder')}
                      value={validatorExpectation}
                      onChange={event => setValidatorExpectation(event.target.value)}
                    />
                  </label>
                )}
                <div className="charter-validator__actions">
                  <ActionButton
                    variant="outline"
                    disabled={validatorRunning || validatorItemId === '' || validatorPath.trim() === ''}
                    onClick={() => {
                      void (async () => {
                        setValidatorRunning(true)
                        setValidatorFeedback(null)
                        try {
                          const result = await source.runValidators!([{
                            itemId: validatorItemId,
                            validator: {
                              kind: validatorKind,
                              path: validatorPath.trim(),
                              ...(validatorKind === 'workspace.file-digest' ? { expectedDigest: validatorExpectation.trim() } : {}),
                              ...(validatorKind === 'workspace.file-contains' ? { contains: validatorExpectation } : {}),
                            },
                          }])
                          setValidatorFeedback(result.ok ? t('validators.done') : errorLabel(result.code, t))
                        } catch {
                          setValidatorFeedback(t('validators.failed'))
                        } finally {
                          setValidatorRunning(false)
                        }
                      })()
                    }}
                  >
                    {t('validators.run')}
                  </ActionButton>
                  {validatorFeedback !== null && <span className="charter-hint" role="status">{validatorFeedback}</span>}
                </div>
              </div>
            </div>
          )}

          <div className="charter-maintenance-section" aria-labelledby="charter-envelope-title">
            <h4 id="charter-envelope-title">{t('diagnostics.envelopeTitle')}</h4>
            {standingEnvelope === null ? (
              <p className="charter-hint">{t('diagnostics.envelopeUnavailable')}</p>
            ) : (
              <>
                <p className="charter-hint">{t('diagnostics.envelopeHint')}</p>
                <dl className="charter-envelope__facts">
                  <div><dt>{t('diagnostics.envelopeUsage')}</dt><dd>{formatBytes(t, standingEnvelope.bytes)} / {formatBytes(t, STANDING_TOOL_MAX_BYTES)}</dd></div>
                  <div><dt>{t('diagnostics.envelopePercent')}</dt><dd>{envelopePercent}%</dd></div>
                  <div><dt>{t('diagnostics.envelopeItems')}</dt><dd>{standingEnvelope.itemCount} / {STANDING_TOOL_MAX_ITEMS}</dd></div>
                  <div><dt>{t('diagnostics.envelopeDeliverables')}</dt><dd>{standingEnvelope.deliverableCount}</dd></div>
                  <div><dt>{t('diagnostics.envelopePromptCap')}</dt><dd>{formatBytes(t, view.limits.maxPromptBytes)}</dd></div>
                  <div><dt>{t('diagnostics.envelopeIdCost')}</dt><dd>{t('diagnostics.envelopeIdCostValue', { count: standingEnvelope.deliverableCount })}</dd></div>
                </dl>
                <p className={`charter-envelope__status is-${envelopeState}`} role="status">
                  {envelopeState === 'over'
                    ? t('diagnostics.envelopeOver')
                    : envelopeState === 'near' ? t('diagnostics.envelopeNear') : t('diagnostics.envelopeOk')}
                </p>
              </>
            )}
          </div>

          <div className="charter-maintenance-section" aria-labelledby="charter-calibration-title">
            <div className="charter-cardhead">
              <h4 id="charter-calibration-title">{t('diagnostics.calibrationTitle')}</h4>
              {bootstrapCalibrationStatus !== undefined && (
                <StatusTag tone={bootstrapCalibrationStatus.status === 'available' ? 'info' : 'warning'}>
                  {bootstrapCalibrationStatus.status}
                </StatusTag>
              )}
            </div>
            {bootstrapCalibrationStatus === undefined ? (
              <p className="charter-hint">{t('diagnostics.calibrationUnavailable')}</p>
            ) : (
              <dl className="charter-envelope__facts">
                <div><dt>{t('diagnostics.calibrationStatus')}</dt><dd>{bootstrapCalibrationStatus.status}</dd></div>
                <div><dt>{t('diagnostics.calibrationConsent')}</dt><dd>{bootstrapCalibrationStatus.consent.acknowledged} / {bootstrapCalibrationStatus.consent.required}</dd></div>
                {bootstrapCalibrationStatus.resolved !== undefined && (
                  <div><dt>{t('diagnostics.calibrationModel')}</dt><dd>{bootstrapCalibrationStatus.resolved.provider}/{bootstrapCalibrationStatus.resolved.model}</dd></div>
                )}
                <div><dt>{t('diagnostics.calibrationFailures')}</dt><dd>{bootstrapCalibrationFailureCount}</dd></div>
                {bootstrapCalibrationUsage !== undefined && (
                  <>
                    <div><dt>{t('diagnostics.calibrationInputBytes')}</dt><dd>{formatBytes(t, bootstrapCalibrationUsage.inputBytes)}</dd></div>
                    <div><dt>{t('diagnostics.calibrationTokens')}</dt><dd>{bootstrapCalibrationUsage.outputTokens ?? '—'} / {bootstrapCalibrationUsage.reasoningTokens ?? '—'}</dd></div>
                    <div><dt>{t('diagnostics.calibrationDuration')}</dt><dd>{bootstrapCalibrationUsage.durationMs} ms</dd></div>
                  </>
                )}
              </dl>
            )}
          </div>
        </div>
      </details>
    </>
  )
}
