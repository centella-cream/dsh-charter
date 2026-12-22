import { useEffect, useState, type ReactNode } from 'react'
import type { CharterGuidanceStatus } from '../host/types.js'
import type { PaneScope } from './pane-scope.js'
import { ActionButton, StatusTag } from './pane-ui.js'
import { PAGE_ORDER } from './page-order.js'

type FeatureState = CharterGuidanceStatus['completionGuard']['state']

export function guidanceStateLabel(state: FeatureState, t: PaneScope['t']): string {
  return t(`guidance.state.${state}` as never)
}

function tone(state: FeatureState): 'success' | 'warning' | 'quiet' {
  return state === 'active' ? 'success' : state === 'paused' || state === 'unsupported' ? 'warning' : 'quiet'
}

/**
 * 0.5.1 goal guidance status strip on the Contract tab. Renders nothing when
 * every guidance capability is off (the default until the A/B gate passes).
 */
export function GuidanceStrip({ scope }: { readonly scope: PaneScope }): ReactNode {
  const { source, t, view } = scope
  const [status, setStatus] = useState<CharterGuidanceStatus | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    const load = (): void => {
      source.executionDiagnostics?.().then(result => {
        if (disposed || result === undefined || result.ok === false) return
        setStatus(result.guidance)
      }).catch(() => undefined)
    }
    load()
    const timer = setInterval(load, 30_000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [source, view.revision])

  if (status === undefined) return null
  const guard = status.completionGuard
  if (status.protocol === 'off' && status.reanchor.state === 'off' && guard.state === 'off') return null

  const toggle = (): void => {
    if (source.setGuidanceControl === undefined) return
    setBusy(true)
    setProblem(null)
    source.setGuidanceControl(guard.state !== 'paused').then(result => {
      if (result.ok) setStatus(result.guidance)
      else setProblem(result.message)
    }).catch(() => setProblem(t('guidance.controlFailed'))).finally(() => setBusy(false))
  }

  return (
    <div className="charter-notice charter-guidance" role="status" style={{ order: PAGE_ORDER.workspace.guidance }}>
      <strong>{t('guidance.title')}</strong>
      <span className="charter-item__sub">
        <StatusTag tone={tone(status.protocol)}>{t('guidance.protocol')} · {guidanceStateLabel(status.protocol, t)}</StatusTag>
        <StatusTag tone={tone(status.reanchor.state)}>
          {t('guidance.reanchor')} · {guidanceStateLabel(status.reanchor.state, t)}
          {status.reanchor.state === 'active' && status.reanchor.anchors > 0 ? ` · ${t('guidance.anchors', { count: status.reanchor.anchors })}` : ''}
        </StatusTag>
        <StatusTag tone={tone(guard.state)}>
          {t('guidance.guard')} · {guidanceStateLabel(guard.state, t)}
          {guard.state === 'active' || guard.state === 'paused'
            ? ` · ${t('guidance.nudges', { count: guard.turnNudges, max: guard.maxNudgesPerTurn })}`
            : ''}
        </StatusTag>
      </span>
      {guard.lastHaltReason !== undefined && (
        <span className="charter-hint">{t(`guidance.reason.${guard.lastHaltReason}` as never)}</span>
      )}
      {problem !== null && <span className="charter-hint" role="alert">{problem}</span>}
      {(guard.state === 'active' || guard.state === 'paused') && source.setGuidanceControl !== undefined && (
        <ActionButton variant="outline" disabled={busy} busy={busy} onClick={toggle}>
          {guard.state === 'paused' ? t('guidance.resume') : t('guidance.pause')}
        </ActionButton>
      )}
    </div>
  )
}
