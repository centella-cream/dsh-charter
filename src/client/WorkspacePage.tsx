import { useState, type ReactNode } from 'react'
import type { CharterItem, ValidatorSpecSchema } from '../core/schemas.js'
import { validatorSpecSchema } from '../core/schemas.js'
import type { PaneScope } from './pane-scope.js'
import { ActionButton, ErrorDetails, StatusTag, TextEditor } from './pane-ui.js'
import { bootstrapProblemText, normalizedBytes, normalizedNonEmpty, shortText } from './pane-format.js'
import { PAGE_ORDER } from './page-order.js'
import { DependencyGraph } from './DependencyGraph.js'
import type { CharterLocaleKey } from './locales.js'

function factBadge(item: CharterItem): {
  readonly agentRole?: string
  readonly originProjectEntryId?: string
  readonly pinned?: true
  readonly probe?: ValidatorSpecSchema
} {
  return {
    ...('agentRole' in item && item.agentRole !== undefined ? { agentRole: item.agentRole } : {}),
    ...('originProjectEntryId' in item && item.originProjectEntryId !== undefined ? { originProjectEntryId: item.originProjectEntryId } : {}),
    ...((item.kind === 'decision' || item.kind === 'environment') && item.pinned === true ? { pinned: true as const } : {}),
    ...(item.kind === 'environment' && item.probe !== undefined ? { probe: item.probe } : {}),
  }
}

export function WorkspacePage({ scope }: { readonly scope: PaneScope }): ReactNode {
  const {
    activeDeliverables,
    activeInvariants,
    bootstrapPhase,
    bootstrapProblem,
    currentDeliverables,
    currentInvariants,
    deliverables,
    dependencyByItemId,
    dependencyEditorId,
    dependencyGraphActiveKey,
    dependencyGraphDepth,
    dependencyGraphProblem,
    dependencyGraphSupersedes,
    dependencyPlan,
    dependencyVisibleCount,
    draft,
    editable,
    editor,
    editorNeedsReason,
    editorReason,
    editorText,
    focusStatus,
    goSection,
    historyDeliverables,
    historyInvariants,
    invariants,
    locateGraphNodeInList,
    newDeliverable,
    newInvariant,
    objectiveStaged,
    openEditor,
    openHistory,
    pendingDeliverables,
    pendingInvariants,
    planInvalid,
    projectedItems,
    projectedObjective,
    projectEntries,
    promoteToProject,
    relationFocusId,
    relationGraph,
    relationGraphAvailable,
    relationLayout,
    renderItems,
    saving,
    setDependencyEditorId,
    setDependencyGraphActiveKey,
    setDependencyGraphDepth,
    setDependencyGraphFocusId,
    setDependencyGraphSupersedes,
    setDependencyVisibleCount,
    setPendingProposalFocusId,
    showEmpty,
    stageGraphRequires,
    t,
    unknownBlocked,
    view,
  } = scope
  const [composer, setComposer] = useState<'invariant' | 'deliverable' | null>(null)
  const [factComposerOpen, setFactComposerOpen] = useState(false)
  const [factKind, setFactKind] = useState<'decision' | 'environment'>('decision')
  const [factText, setFactText] = useState('')
  const [showOriginal, setShowOriginal] = useState(false)
  const [saveNotice, setSaveNotice] = useState<{ readonly id: string; readonly text: string } | null>(null)
  const [welcomeReveal, setWelcomeReveal] = useState<'objective' | 'invariants' | null>(null)
  const [probeEditorId, setProbeEditorId] = useState<string | null>(null)
  const [probeKind, setProbeKind] = useState<'workspace.path-exists' | 'workspace.file-digest' | 'workspace.file-contains'>('workspace.path-exists')
  const [probePath, setProbePath] = useState('')
  const [probeValue, setProbeValue] = useState('')
  const [probeError, setProbeError] = useState<string | null>(null)

  const invariantSummary = t('counts.summary', { active: activeInvariants.length, pending: pendingInvariants.length })
  const deliverableSummary = t('counts.summary', { active: activeDeliverables.length, pending: pendingDeliverables.length })
  const pathKeys = dependencyPlan
    .map(row => dependencyByItemId.get(row.id)?.localKey)
    .filter((key): key is string => key !== undefined)

  const factItems = projectedItems.filter(item =>
    (item.kind === 'decision' || item.kind === 'environment')
    && item.review === 'accepted' && item.lifecycle === 'current')

  const collapseEmptySections = (showEmpty || (bootstrapPhase === 'checking' && projectedObjective === null && projectedItems.length === 0 && !view.overBudget))
    && welcomeReveal === null
    && editor === null
    && composer === null
    && !factComposerOpen

  const showBootstrapBanner = bootstrapPhase === 'checking'
    || bootstrapPhase === 'failed'
    || bootstrapPhase === 'unavailable'
    || bootstrapPhase === 'not-live'
    || (bootstrapPhase === 'no-summary' && !showEmpty)

  const handleSaveToProject = async (itemId: string): Promise<void> => {
    const result = await promoteToProject(itemId)
    if (result.ok) {
      setSaveNotice({ id: itemId, text: result.deduplicated ? t('project.updated') : t('project.saved') })
    } else {
      setSaveNotice({ id: itemId, text: result.message ?? t('project.unavailable') })
    }
  }

  const openProbeEditor = (item: CharterItem): void => {
    if (item.kind !== 'environment') return
    if (probeEditorId === item.id) {
      setProbeEditorId(null)
      setProbeError(null)
      return
    }
    setProbeEditorId(item.id)
    setProbeError(null)
    if (item.probe !== undefined) {
      setProbeKind(item.probe.kind)
      setProbePath(item.probe.path)
      setProbeValue(
        item.probe.kind === 'workspace.file-digest'
          ? item.probe.expectedDigest
          : item.probe.kind === 'workspace.file-contains' ? item.probe.contains : '',
      )
    } else {
      setProbeKind('workspace.path-exists')
      setProbePath('')
      setProbeValue('')
    }
  }

  const saveProbe = (itemId: string): void => {
    const trimmedPath = probePath.trim()
    const trimmedVal = probeValue.trim()
    const raw = probeKind === 'workspace.path-exists'
      ? { kind: probeKind, path: trimmedPath }
      : probeKind === 'workspace.file-digest'
        ? { kind: probeKind, path: trimmedPath, expectedDigest: trimmedVal }
        : { kind: probeKind, path: trimmedPath, contains: probeValue }
    const parsed = validatorSpecSchema.safeParse(raw)
    if (!parsed.success) {
      setProbeError(
        probeKind === 'workspace.file-digest' && !/^sha256:[a-f0-9]{64}$/u.test(trimmedVal)
          ? t('facts.probeErrDigest')
          : probeKind === 'workspace.file-contains' && (probeValue.length === 0 || normalizedBytes(probeValue) > 512)
            ? t('facts.probeErrContains')
            : t('facts.probeErrPath'),
      )
      return
    }
    setProbeError(null)
    draft.stage(view, { type: 'item.probe.set', itemId, probe: parsed.data })
    setProbeEditorId(null)
  }

  return (
    <>
      {bootstrapPhase === 'checking' && <div className="charter-notice" role="status">{t('bootstrap.loading')}</div>}
      {showBootstrapBanner && bootstrapPhase !== 'checking' && (
        <div className="charter-notice">
          <span role="status">
            {bootstrapProblemText(bootstrapProblem, t)
              ?? (bootstrapPhase === 'no-summary' ? t('bootstrap.noSummary')
                : bootstrapPhase === 'not-live' ? t('bootstrap.notLive')
                  : t('bootstrap.overviewFailed'))}
          </span>
          <ErrorDetails detail={bootstrapProblem?.detail} t={t} />
          <ActionButton variant="outline" onClick={() => draft.retryBootstrap(view)}>
            {t('bootstrap.checkAgain')}
          </ActionButton>
          <ActionButton variant="outline" onClick={openHistory}>{t('nav.open')}</ActionButton>
        </div>
      )}

      {showEmpty && (
        <div className="charter-empty-state" role="note">
          <h3>{t('empty.title')}</h3>
          <p>{t('empty.body')}</p>
          <div className="charter-empty-actions">
            <ActionButton
              variant="primary"
              disabled={!editable}
              onClick={() => {
                setWelcomeReveal('objective')
                openEditor({ kind: 'objective' })
              }}
            >
              {t('objective.set')}
            </ActionButton>
            {projectEntries.length > 0 ? (
              <ActionButton variant="outline" onClick={openHistory}>
                {t('empty.importProject', { count: projectEntries.length })}
              </ActionButton>
            ) : (
              <ActionButton
                variant="outline"
                disabled={!editable}
                onClick={() => {
                  setWelcomeReveal('invariants')
                  setComposer('invariant')
                }}
              >
                {t('composer.addInvariant')}
              </ActionButton>
            )}
            <ActionButton variant="ghost" onClick={openHistory}>
              {t('empty.scanHistory')}
            </ActionButton>
          </div>
        </div>
      )}

      {!collapseEmptySections && (
      <section
        id="charter-objective"
        className={`charter-objective${objectiveStaged ? ' is-staged' : ''}`}
        style={{ order: PAGE_ORDER.workspace.objective }}
      >
        <div className="charter-cardhead">
          <div className="charter-cardtitle">
            <h3>{t('objective.kicker')}</h3>
          </div>
          <div className="charter-cardtools">
            {objectiveStaged && (
              <ActionButton
                variant="outline"
                disabled={!editable || saving || unknownBlocked}
                onClick={() => { draft.unstageObjective(); focusStatus() }}
              >
                {t('discard.unstageObjective')}
              </ActionButton>
            )}
            {projectedObjective !== null && (
              <button type="button" className="charter-quietlink" onClick={() => setShowOriginal(value => !value)}>
                {t('objective.originalLabel')}
              </button>
            )}
            <ActionButton
              variant="outline"
              disabled={!editable || (projectedObjective !== null && objectiveStaged)}
              onClick={() => openEditor({ kind: 'objective' })}
            >
              {projectedObjective === null ? t('objective.set') : t('objective.redirect')}
            </ActionButton>
          </div>
        </div>
        <div className={objectiveStaged ? 'charter-objective--staged' : undefined}>
          <p className={`charter-objective__text${projectedObjective === null ? ' is-empty' : ''}`}>
            {projectedObjective?.current.text ?? t('objective.empty')}
          </p>
          {objectiveStaged && (
            <div className="charter-item__sub">
              <span className="charter-tag charter-tag--info">{t('tag.staged')}</span>
            </div>
          )}
        </div>
        {showOriginal && projectedObjective !== null && (
          <p className="charter-original">{t('objective.original', { text: projectedObjective.original.text })}</p>
        )}
        {projectedObjective?.current.reason !== undefined && (
          <p className="charter-original">{t('objective.reason', { reason: projectedObjective.current.reason })}</p>
        )}
        {editor?.kind === 'objective' && (
          <div className="charter-inlineeditor">
            <TextEditor
              value={editorText}
              onChange={value => draft.setEditorText(value)}
              reason={editorReason}
              onReasonChange={value => draft.setEditorReason(value)}
              showReason={editorNeedsReason}
              onSave={() => draft.saveEditor(view)}
              onCancel={() => draft.closeEditor()}
              maxBytes={view.limits.maxObjectiveBytes}
              previousBytes={normalizedBytes(projectedObjective?.current.text ?? '')}
              label={t('editor.objectiveAria')}
              t={t}
            />
          </div>
        )}
      </section>
      )}

      {!collapseEmptySections && (
      <section id="charter-deliverables" className="charter-section" style={{ order: PAGE_ORDER.workspace.deliverables }}>
        <div className="charter-cardhead">
          <div className="charter-cardtitle">
            <h3>{t('deliverables.kicker')}</h3>
            <span className="charter-count">{deliverableSummary}</span>
          </div>
          {currentDeliverables.length > 0 && (
            <div className="charter-cardtools">
              <ActionButton variant="outline" disabled={!editable} onClick={() => setComposer('deliverable')}>
                + {t('composer.addDeliverable')}
              </ActionButton>
            </div>
          )}
        </div>
        <div className="charter-list">
          {renderItems(currentDeliverables, historyDeliverables, 'deliverables.empty', 'deliverables')}
          {currentDeliverables.length === 0 && (
            <button type="button" className="charter-empty-row" disabled={!editable} onClick={() => setComposer('deliverable')}>
              + {t('composer.addDeliverable')}
            </button>
          )}
        </div>
        {(composer === 'deliverable' || normalizedNonEmpty(newDeliverable)) && (
          <div className={`charter-add${normalizedBytes(newDeliverable) > view.limits.maxItemBytes ? ' is-over' : ''}`}>
            <textarea
              rows={2}
              disabled={!editable}
              value={newDeliverable}
              placeholder={t('composer.placeholderDeliverable')}
              aria-label={t('composer.deliverableAria')}
              aria-invalid={normalizedBytes(newDeliverable) > view.limits.maxItemBytes}
              onChange={event => draft.setNewDeliverable(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  draft.addItem(view, 'deliverable', newDeliverable, () => { draft.setNewDeliverable(''); setComposer(null) })
                }
              }}
            />
            {normalizedNonEmpty(newDeliverable) && (
              <div className="charter-add__foot">
                <ActionButton variant="outline" disabled={!editable || normalizedBytes(newDeliverable) > view.limits.maxItemBytes} onClick={() => draft.addItem(view, 'deliverable', newDeliverable, () => { draft.setNewDeliverable(''); setComposer(null) })}>
                  {t('composer.addDeliverable')}
                </ActionButton>
                <ActionButton variant="outline" disabled={!editable || normalizedBytes(newDeliverable) > view.limits.maxItemBytes} onClick={() => draft.addProposal(view, 'deliverable', newDeliverable, () => { draft.setNewDeliverable(''); setComposer(null) })}>
                  {t('composer.proposeDeliverable')}
                </ActionButton>
              </div>
            )}
          </div>
        )}
        {editor !== null && editor.kind !== 'objective' && deliverables.some(item => item.id === editor.item.id) && (
          <div className="charter-inlineeditor">
            <TextEditor value={editorText} onChange={value => draft.setEditorText(value)} onSave={() => draft.saveEditor(view)} onCancel={() => draft.closeEditor()} maxBytes={view.limits.maxItemBytes} previousBytes={editor.kind === 'edit' ? normalizedBytes(editor.item.text) : undefined} label={t('editor.deliverableAria')} t={(key, values) => t(key as CharterLocaleKey, values)} />
          </div>
        )}
      </section>
      )}

      {!collapseEmptySections && (
      <section id="charter-invariants" className="charter-section" style={{ order: PAGE_ORDER.workspace.invariants }}>
        <div className="charter-cardhead">
          <div className="charter-cardtitle">
            <h3>{t('invariants.kicker')}</h3>
            <span className="charter-count">{invariantSummary}</span>
          </div>
          {currentInvariants.length > 0 && (
            <div className="charter-cardtools">
              <ActionButton variant="outline" disabled={!editable} onClick={() => setComposer('invariant')}>
                + {t('composer.addInvariant')}
              </ActionButton>
            </div>
          )}
        </div>
        <div className="charter-list">
          {renderItems(currentInvariants, historyInvariants, 'invariants.empty', 'invariants')}
          {currentInvariants.length === 0 && (
            <button type="button" className="charter-empty-row" disabled={!editable} onClick={() => setComposer('invariant')}>
              + {t('composer.addInvariant')}
            </button>
          )}
        </div>
        {(composer === 'invariant' || normalizedNonEmpty(newInvariant)) && (
          <div className={`charter-add${normalizedBytes(newInvariant) > view.limits.maxItemBytes ? ' is-over' : ''}`}>
            <textarea
              rows={2}
              disabled={!editable}
              value={newInvariant}
              placeholder={t('composer.placeholderInvariant')}
              aria-label={t('composer.invariantAria')}
              aria-invalid={normalizedBytes(newInvariant) > view.limits.maxItemBytes}
              onChange={event => draft.setNewInvariant(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  draft.addItem(view, 'invariant', newInvariant, () => {
                    draft.setNewInvariant('')
                    setComposer(null)
                  })
                }
              }}
            />
            {normalizedNonEmpty(newInvariant) && (
              <div className="charter-add__foot">
                <ActionButton variant="outline" disabled={!editable || normalizedBytes(newInvariant) > view.limits.maxItemBytes} onClick={() => draft.addItem(view, 'invariant', newInvariant, () => { draft.setNewInvariant(''); setComposer(null) })}>
                  {t('composer.addInvariant')}
                </ActionButton>
                <ActionButton variant="outline" disabled={!editable || normalizedBytes(newInvariant) > view.limits.maxItemBytes} onClick={() => draft.addProposal(view, 'invariant', newInvariant, () => { draft.setNewInvariant(''); setComposer(null) })}>
                  {t('composer.proposeInvariant')}
                </ActionButton>
              </div>
            )}
          </div>
        )}
        {editor !== null && editor.kind !== 'objective' && invariants.some(item => item.id === editor.item.id) && (
          <div className="charter-inlineeditor">
            <TextEditor value={editorText} onChange={value => draft.setEditorText(value)} onSave={() => draft.saveEditor(view)} onCancel={() => draft.closeEditor()} maxBytes={view.limits.maxItemBytes} previousBytes={editor.kind === 'edit' ? normalizedBytes(editor.item.text) : undefined} label={t('editor.invariantAria')} t={(key, values) => t(key as CharterLocaleKey, values)} />
          </div>
        )}
      </section>
      )}

      {planInvalid && <div className="charter-notice charter-notice--danger" role="alert">{t('deps.conflict')}</div>}

      {dependencyPlan.length > 0 && (
        <section id="charter-execution" className="charter-section" style={{ order: PAGE_ORDER.workspace.execution }}>
          <details className="charter-disclosure">
            <summary>
              <span className="charter-disclosure__caret" aria-hidden="true">▸</span>
              <h3 id="charter-dependency-title">{t('deps.executionPath')}</h3>
              <span className="charter-pathline">
                {pathKeys.length > 0 ? pathKeys.join(' → ') : t('deps.noRequires')}
              </span>
              <span className="charter-disclosure__hint">
                <span className="charter-disclosure__hint-expand">{t('deps.expandGraph')}</span>
                <span className="charter-disclosure__hint-collapse">{t('deps.collapseGraph')}</span>
              </span>
            </summary>
            {dependencyGraphProblem !== null && <div className="charter-notice" role="alert">{dependencyGraphProblem}</div>}
            {relationGraphAvailable && relationGraph !== null && relationLayout !== null
              && !relationLayout.degraded.hidden && !relationLayout.degraded.isolatedTooMany && (
                <div className="charter-graphcard">
                  <DependencyGraph
                    layout={relationLayout}
                    model={relationGraph}
                    focusId={relationFocusId}
                    activeKey={dependencyGraphActiveKey ?? relationFocusId}
                    depth={dependencyGraphDepth}
                    showSupersedes={dependencyGraphSupersedes}
                    editable={editable}
                    onFocus={id => { setDependencyGraphFocusId(id); setDependencyGraphActiveKey(id) }}
                    onActiveKey={setDependencyGraphActiveKey}
                    onDepth={setDependencyGraphDepth}
                    onShowSupersedes={setDependencyGraphSupersedes}
                    onStageRequires={stageGraphRequires}
                    onLocateList={locateGraphNodeInList}
                    onProposal={id => { setPendingProposalFocusId(id); goSection('history') }}
                    t={(key, values) => t(key as CharterLocaleKey, values)}
                  />
                </div>
              )}
            {relationGraphAvailable && relationLayout !== null && relationLayout.degraded.isolatedTooMany && (
              <p className="charter-graph__note">{t('deps.graphIsolatedTooMany')}</p>
            )}
            {relationGraphAvailable && relationLayout !== null && relationLayout.degraded.hidden && !relationLayout.degraded.isolatedTooMany && (
              <p className="charter-graph__note">{t('deps.graphTooDense', { count: relationLayout.navigables })}</p>
            )}
          </details>
          <div className="charter-list" id="charter-dependency-list">
            {dependencyPlan.slice(0, dependencyVisibleCount).map(row => {
              const item = projectedItems.find(candidate => candidate.id === row.id)
                ?? view.items.find(candidate => candidate.id === row.id)
              return (
                <div key={row.id} className="charter-row" data-dependency-id={row.id}>
                  <span className={`charter-state-mark charter-state-mark--${row.executionDisplay}`} aria-hidden="true" />
                  <div className="charter-row__body">
                    <span className="charter-row__text">{item?.text ?? row.id}</span>
                    <span className="charter-item__sub">
                      <span className={`charter-tag charter-tag--${row.executionDisplay === 'dependency-conflict' ? 'danger' : row.executionDisplay === 'blocked' ? 'warning' : row.executionDisplay === 'terminal' ? 'success' : 'info'}`}>
                        {t(`deps.status.${row.executionDisplay}`)}
                      </span>
                      <span className="charter-row__meta">{row.localKey}</span>
                      <span className="charter-row__meta">
                        {row.requires.length > 0
                          ? t('deps.requiresSummary', { keys: row.requires.map(requireId => dependencyByItemId.get(requireId)?.localKey ?? requireId).join(', ') })
                          : t('deps.noRequires')}
                      </span>
                    </span>
                  </div>
                  <div className="charter-row__actions">
                    <button type="button" className="charter-quietlink" aria-expanded={dependencyEditorId === row.id} onClick={() => setDependencyEditorId(id => id === row.id ? null : row.id)}>
                      {t('deps.editRequires')}
                    </button>
                  </div>
                  {dependencyEditorId === row.id && (
                    <fieldset className="charter-dependency__editor">
                      <legend>{t('deps.editRequires')}</legend>
                      {view.items
                        .filter(candidate => candidate.kind === 'deliverable'
                          && candidate.review === 'accepted'
                          && candidate.lifecycle === 'current'
                          && candidate.id !== row.id)
                        .map(candidate => (
                          <label key={candidate.id}>
                            <input
                              type="checkbox"
                              checked={row.requiresIds.includes(candidate.id)}
                              disabled={!editable || saving || unknownBlocked}
                              onChange={event => {
                                const next = event.target.checked
                                  ? [...row.requiresIds, candidate.id]
                                  : row.requiresIds.filter(id => id !== candidate.id)
                                draft.setDeliverableRequires(view, row.id, next)
                              }}
                            />
                            <span>{dependencyByItemId.get(candidate.id)?.localKey ?? ''} · {shortText(candidate.text, 40)}</span>
                          </label>
                        ))}
                    </fieldset>
                  )}
                </div>
              )
            })}
            {dependencyPlan.length > dependencyVisibleCount && (
              <button type="button" className="charter-quietlink" onClick={() => setDependencyVisibleCount(count => count + 50)}>
                {t('deps.showMore', { count: Math.min(50, dependencyPlan.length - dependencyVisibleCount) })}
              </button>
            )}
          </div>
        </section>
      )}

      {!collapseEmptySections && (
      <section id="charter-facts" className="charter-section" style={{ order: PAGE_ORDER.workspace.facts }}>
        <div className="charter-cardhead">
          <div className="charter-cardtitle">
            <h3>{t('facts.title')}</h3>
            <span className="charter-count">{factItems.length}</span>
          </div>
          {editable && (
            <div className="charter-cardtools">
              <ActionButton variant="outline" onClick={() => setFactComposerOpen(open => !open)}>
                {factComposerOpen ? t('facts.collapseToggle') : t('facts.addToggle')}
              </ActionButton>
            </div>
          )}
        </div>
        <p className="charter-copy">{t('facts.body')}</p>
        {factItems.length === 0 ? (
          <p className="charter-empty">{t('facts.empty')}</p>
        ) : (
          <ul className="charter-list">
            {factItems.map(item => {
              const meta = factBadge(item as unknown as CharterItem)
              const validityState = item.validity?.state ?? 'unassessed'
              return (
                <li key={item.id} className={`charter-row${item.staged ? ' is-staged' : ''}`}>
                  <div className="charter-row__body">
                    <span className="charter-row__text">{item.text}</span>
                    <span className="charter-item__sub">
                      <StatusTag tone="quiet">
                        {item.kind === 'decision' ? t('kinds.decision') : t('kinds.environment')}
                      </StatusTag>
                      {item.staged && <StatusTag tone="info">{t('tag.staged')}</StatusTag>}
                      {meta.pinned && <StatusTag tone="info">{t('facts.pinned')}</StatusTag>}
                      {meta.agentRole !== undefined && (
                        <span className="charter-agent-pill">{t('project.agentRole', { role: meta.agentRole })}</span>
                      )}
                      {meta.originProjectEntryId !== undefined && (
                        <StatusTag tone="success">{t('project.fromProject')}</StatusTag>
                      )}
                      {item.inferred === true && <StatusTag tone="warning">{t('history.inferred')}</StatusTag>}
                      {meta.probe !== undefined && (
                        <StatusTag tone={validityState === 'valid' ? 'success' : validityState === 'invalid' ? 'danger' : 'warning'}>
                          {validityState === 'valid'
                            ? t('facts.probeValid')
                            : validityState === 'invalid'
                              ? t('facts.probeInvalid')
                              : validityState === 'stale'
                                ? t('facts.probeStale')
                                : validityState === 'unknown'
                                  ? t('facts.probeUnknown')
                                  : t('facts.probeBound', { path: meta.probe.path })}
                        </StatusTag>
                      )}
                    </span>
                    {item.evidence !== undefined && item.evidence.length > 0 && item.evidence[0]?.excerpt && (
                      <details className="charter-evidence-details">
                        <summary>{t('facts.evidenceToggle')}</summary>
                        <pre>{item.evidence[0].excerpt}</pre>
                      </details>
                    )}
                    {saveNotice?.id === item.id && (
                      <span className="charter-hint" role="status">{saveNotice.text}</span>
                    )}
                  </div>
                  <div className="charter-row__actions">
                    {item.staged && item.unstageTarget !== null && (
                      <ActionButton
                        variant="outline"
                        disabled={!editable || saving || unknownBlocked}
                        onClick={() => draft.unstage(item.unstageTarget ?? item.id)}
                      >
                        {t('item.unstage')}
                      </ActionButton>
                    )}
                    <ActionButton
                      variant="ghost"
                      disabled={!editable || saving || unknownBlocked}
                      onClick={() => draft.stage(view, { type: 'item.pin', itemId: item.id, pinned: meta.pinned !== true })}
                    >
                      {meta.pinned ? t('facts.unpin') : t('facts.pin')}
                    </ActionButton>
                    {item.kind === 'environment' && (
                      <ActionButton
                        variant="ghost"
                        disabled={!editable || saving || unknownBlocked}
                        onClick={() => openProbeEditor(item as unknown as CharterItem)}
                      >
                        {meta.probe !== undefined ? t('facts.probeEdit') : t('facts.probeBind')}
                      </ActionButton>
                    )}
                    <ActionButton
                      variant="ghost"
                      disabled={!editable || saving || unknownBlocked}
                      onClick={() => { void handleSaveToProject(item.id) }}
                    >
                      {t('project.save')}
                    </ActionButton>
                    <ActionButton
                      variant="outline"
                      disabled={!editable || saving || unknownBlocked}
                      onClick={() => draft.openEditor({ kind: 'edit', item: item as unknown as CharterItem }, view)}
                    >
                      {t('facts.edit')}
                    </ActionButton>
                    <ActionButton
                      variant="ghost"
                      disabled={!editable || saving || unknownBlocked}
                      onClick={() => draft.stage(view, { type: 'item.archive', itemId: item.id })}
                    >
                      {t('item.archive')}
                    </ActionButton>
                  </div>
                  {probeEditorId === item.id && item.kind === 'environment' && (
                    <div className="charter-inlineeditor">
                      <div className="charter-validator__row">
                        <label className="charter-validator__field">
                          <span className="charter-fieldlabel">{t('facts.probeKindLabel')}</span>
                          <select value={probeKind} onChange={event => setProbeKind(event.target.value as typeof probeKind)}>
                            <option value="workspace.path-exists">{t('validators.kind.path-exists')}</option>
                            <option value="workspace.file-digest">{t('validators.kind.file-digest')}</option>
                            <option value="workspace.file-contains">{t('validators.kind.file-contains')}</option>
                          </select>
                        </label>
                        <label className="charter-validator__field">
                          <span className="charter-fieldlabel">{t('facts.probePath')}</span>
                          <input value={probePath} placeholder="package.json" onChange={event => setProbePath(event.target.value)} />
                        </label>
                      </div>
                      {probeKind !== 'workspace.path-exists' && (
                        <label className="charter-validator__field">
                          <span className="charter-fieldlabel">
                            {probeKind === 'workspace.file-digest' ? t('facts.probeValueDigest') : t('facts.probeValueContains')}
                          </span>
                          <input
                            value={probeValue}
                            placeholder={probeKind === 'workspace.file-digest' ? 'sha256:...' : t('facts.probeValue')}
                            onChange={event => setProbeValue(event.target.value)}
                          />
                        </label>
                      )}
                      {probeError !== null && <span className="charter-warningline" role="alert">{probeError}</span>}
                      <div className="charter-editor__actions">
                        <ActionButton variant="outline" onClick={() => saveProbe(item.id)}>{t('facts.probeSave')}</ActionButton>
                        {item.probe !== undefined && (
                          <ActionButton variant="ghost" onClick={() => { draft.stage(view, { type: 'item.probe.set', itemId: item.id, probe: null }); setProbeEditorId(null) }}>
                            {t('facts.probeClear')}
                          </ActionButton>
                        )}
                        <ActionButton variant="ghost" onClick={() => { setProbeEditorId(null); setProbeError(null) }}>
                          {t('facts.probeCancel')}
                        </ActionButton>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {editable && factComposerOpen && (
          <div className="charter-add">
            <div className="charter-messageproposal__kind" role="group" aria-label={t('facts.title')}>
              <button type="button" className={`charter-messageproposal__choice${factKind === 'decision' ? ' is-active' : ''}`} aria-pressed={factKind === 'decision'} onClick={() => setFactKind('decision')}>
                {t('facts.addDecision')}
              </button>
              <button type="button" className={`charter-messageproposal__choice${factKind === 'environment' ? ' is-active' : ''}`} aria-pressed={factKind === 'environment'} onClick={() => setFactKind('environment')}>
                {t('facts.addEnvironment')}
              </button>
            </div>
            <textarea
              rows={2}
              value={factText}
              placeholder={t('facts.placeholder')}
              aria-label={factKind === 'decision' ? t('facts.addDecision') : t('facts.addEnvironment')}
              onChange={event => setFactText(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  draft.addItem(view, factKind, factText, () => { setFactText(''); setFactComposerOpen(false) })
                }
              }}
            />
            {factText.trim().length > 0 && (
              <div className="charter-add__foot">
                <ActionButton variant="primary" disabled={saving || unknownBlocked} onClick={() => draft.addItem(view, factKind, factText, () => { setFactText(''); setFactComposerOpen(false) })}>
                  {factKind === 'decision' ? t('facts.addDecision') : t('facts.addEnvironment')}
                </ActionButton>
                <ActionButton variant="ghost" onClick={() => setFactComposerOpen(false)}>{t('facts.probeCancel')}</ActionButton>
              </div>
            )}
          </div>
        )}
        {editor !== null && editor.kind !== 'objective' && factItems.some(item => item.id === editor.item.id) && (
          <div className="charter-inlineeditor">
            <TextEditor value={editorText} onChange={value => draft.setEditorText(value)} onSave={() => draft.saveEditor(view)} onCancel={() => draft.closeEditor()} maxBytes={view.limits.maxItemBytes} previousBytes={editor.kind === 'edit' ? normalizedBytes(editor.item.text) : undefined} label={t('facts.editAria')} t={(key, values) => t(key as CharterLocaleKey, values)} />
          </div>
        )}
      </section>
      )}


    </>
  )
}
