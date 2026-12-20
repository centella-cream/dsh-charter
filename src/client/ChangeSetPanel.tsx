import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { ReactNode } from 'react'
import type { CharterOp } from '../core/schemas.js'
import { affectedRelations, dependencyProjection } from '../core/dependencies.js'
import {
  groupChangeSetOps,
  opCanBeUnstaged,
  opDiff,
  opText,
  type ChangeSetConflictRow,
  type ChangeSetDiffContext,
} from './change-set-model.js'
import { CHARTER_LOCALE_NS } from './locales.js'

type Translate = TranslateNS<typeof CHARTER_LOCALE_NS>

export interface ChangeSetPanelProps {
  readonly t: Translate
  readonly headingId: string
  /** E3: current items for the affected-relations hint on lifecycle ops. */
  readonly relationItems?: readonly import('../core/schemas.js').CharterItem[]
  /** Ops are rendered in draft order; each row can be unstaged independently. */
  readonly ops: readonly CharterOp[]
  readonly stagedOps: number
  readonly promptBefore: string
  readonly promptAfter: string
  readonly itemsBefore: number
  readonly itemsAfter: number
  readonly editorOpen: boolean
  readonly conflicts: readonly ChangeSetConflictRow[]
  readonly diffContext: ChangeSetDiffContext
  readonly canUnstage: boolean
  readonly hint?: string
  readonly onUnstage: (op: CharterOp) => void
}

function clipLabel(text: string, max: number): string {
  const compact = text.replace(/\s+/gu, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`
}

export function ChangeSetPanel({
  t,
  headingId,
  relationItems,
  ops,
  stagedOps,
  promptBefore,
  promptAfter,
  itemsBefore,
  itemsAfter,
  editorOpen,
  conflicts,
  diffContext,
  canUnstage,
  hint,
  onUnstage,
}: ChangeSetPanelProps): ReactNode {
  // E3: for lifecycle ops, list live items whose accepted or proposed edges
  // point at the target — the user sees the blast radius before Apply.
  const lifecycleTargets = [...new Set(
    ops
      .filter((op): op is Extract<CharterOp, { type: 'item.supersede' | 'item.archive' | 'item.reject' | 'item.purge' }> =>
        op.type === 'item.supersede' || op.type === 'item.archive'
        || op.type === 'item.reject' || op.type === 'item.purge')
      .map(op => op.itemId),
  )]
  const stagedRequiresByItem = new Map<string, readonly string[]>()
  for (const op of ops) {
    if (op.type === 'deliverable.requires') stagedRequiresByItem.set(op.itemId, op.requires)
  }
  const keyById = new Map<string, string>()
  const textById = new Map<string, string>()
  if (relationItems !== undefined) {
    for (const item of relationItems) textById.set(item.id, item.text)
    try {
      for (const row of dependencyProjection(relationItems)) keyById.set(row.id, row.localKey)
    } catch {
      // Degenerate graph fallback: use clipped text or id.
    }
  }
  const labelFor = (id: string): string => {
    const key = keyById.get(id)
    const text = textById.get(id)
    if (key !== undefined && text !== undefined) return `${key} (${clipLabel(text, 28)})`
    if (key !== undefined) return key
    if (text !== undefined) return clipLabel(text, 32)
    return id
  }
  const affectedHints = relationItems === undefined ? [] : lifecycleTargets
    .filter(target => relationItems.some(item => item.id === target))
    .flatMap(target => {
      const affected = affectedRelations(relationItems, target)
      const unresolvedDependents = affected.dependents.filter(depId => {
        const staged = stagedRequiresByItem.get(depId)
        return staged === undefined || staged.includes(target)
      })
      return [
        ...unresolvedDependents.map(id => ({ target, kind: 'dependent' as const, id })),
        ...affected.proposedReferences.map(id => ({ target, kind: 'proposed' as const, id })),
      ]
    })
  return (
    <div className="charter-changeset">
      <div className="charter-cardhead">
        <div className="charter-cardtitle">
          <span className="charter-kicker">{t('changeset.kicker')}</span>
          <h3 id={headingId}>{t('changeset.title')}</h3>
        </div>
        <span className="charter-count">{stagedOps}</span>
      </div>
      <dl className="charter-changeset__summary">
        <dt>{t('changeset.promptShort')}</dt>
        <dd>{promptBefore} → {promptAfter}</dd>
        <dt>{t('changeset.itemsShort')}</dt>
        <dd>{itemsBefore} → {itemsAfter}</dd>
        {editorOpen && (
          <>
            <dt>{t('changeset.editorOpen')}</dt>
            <dd>—</dd>
          </>
        )}
      </dl>
      {ops.length > 0 && (
        <div className="charter-changeset__ops">
          {groupChangeSetOps(ops).map(group => (
            <section className="charter-changeset__group" key={group.category}>
              <h4 className="charter-changeset__grouphead">
                {t(`changeset.op.${group.category}` as never)}
              </h4>
              <ul>
                {group.ops.map((op, index) => {
                  const text = opText(op)
                  const diff = opDiff(op, diffContext)
                  return (
                    <li key={`${op.type}:${index}`} className="charter-changeset__op">
                      <span className="charter-changeset__optext">
                        {diff.before !== null || diff.after !== null || diff.afterLabel !== undefined
                          ? (
                              <>
                                {diff.before ?? '—'} <span aria-hidden="true">→</span>{' '}
                                {diff.after ?? (diff.afterLabel !== undefined
                                  ? t(diff.afterLabel.key as never, diff.afterLabel.params as never)
                                  : '—')}
                              </>
                            )
                          : text ?? t('changeset.op.unknown')}
                      </span>
                      {canUnstage && opCanBeUnstaged(op) && (
                        <button
                          type="button"
                          className="charter-button"
                          onClick={() => onUnstage(op)}
                        >
                          {t('changeset.unstage')}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="charter-notice charter-notice--warning" role="status">
          <strong>{t('changeset.conflicts', { count: conflicts.length })}</strong>
          <ul className="charter-changeset__conflicts">
            {conflicts.map(conflict => (
              <li key={`${conflict.kind}:${conflict.key}`}>
                <span className="charter-dependency__key">{conflict.key}</span>
                <span className="charter-changeset__conflicttext">{conflict.text}</span>
                <span>
                  {t(conflict.kind === 'added' ? 'changeset.conflictAdded' : 'changeset.conflictWorsened', {
                    before: conflict.before,
                    after: conflict.after,
                  })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {affectedHints.length > 0 && (
        <div className="charter-notice" role="status">
          <strong>{t('changeset.affected', { count: affectedHints.length })}</strong>
          <ul className="charter-changeset__conflicts">
            {affectedHints.map(row => (
              <li key={`${row.kind}:${row.target}:${row.id}`}>
                <span className="charter-dependency__key">
                  {keyById.get(row.target) ?? clipLabel(textById.get(row.target) ?? row.target, 28)}
                </span>
                <span className="charter-changeset__conflicttext">
                  {row.kind === 'proposed'
                    ? t('changeset.affectedProposed', { id: labelFor(row.id) })
                    : t('changeset.affectedDependent', { id: labelFor(row.id) })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {hint !== undefined && <p className="charter-hint">{hint}</p>}
    </div>
  )
}
