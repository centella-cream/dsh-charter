import { Fragment, type ReactNode } from 'react'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { CharterSection } from './draft-store.js'
import { CHARTER_LOCALE_NS } from './locales.js'

type Translate = TranslateNS<typeof CHARTER_LOCALE_NS>
export type CharterArea = 'workspace' | 'review' | 'diagnostics'

export interface SectionNavProps {
  readonly t: Translate
  readonly area: CharterArea
  readonly totalPending: number
  readonly maintenanceAlert?: boolean
  readonly onNavigate: (section: CharterSection) => void
}

function MaintenanceIcon(): ReactNode {
  return (
    <svg className="charter-tabs__icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="2.5" y1="4.5" x2="13.5" y2="4.5" />
      <circle cx="5.5" cy="4.5" r="1.5" fill="currentColor" />
      <line x1="2.5" y1="8" x2="13.5" y2="8" />
      <circle cx="10.5" cy="8" r="1.5" fill="currentColor" />
      <line x1="2.5" y1="11.5" x2="13.5" y2="11.5" />
      <circle cx="6.5" cy="11.5" r="1.5" fill="currentColor" />
    </svg>
  )
}

/** Two primary tabs (Contract / Memory & Extract) + a quiet right-aligned Maintenance utility toggle. */
export function SectionNav({ t, area, totalPending, maintenanceAlert = false, onNavigate }: SectionNavProps): ReactNode {
  const primaryTabs = [
    { id: 'workspace' as const, target: 'overview' as const, label: t('nav.workspace'), help: t('nav.workspaceHelp'), badge: totalPending },
    { id: 'review' as const, target: 'history' as const, label: t('nav.review'), help: t('nav.reviewHelp') },
  ]
  return (
    <nav className="charter-tabs" aria-label={t('nav.label')}>
      {primaryTabs.map(item => (
        <Fragment key={item.id}>
          <button
            type="button"
            className="charter-tabs__tab"
            aria-current={area === item.id ? 'page' : undefined}
            aria-describedby={`charter-tab-help-${item.id}`}
            onClick={() => onNavigate(item.target)}
          >
            <span>{item.label}</span>
            {'badge' in item && item.badge !== undefined && item.badge > 0 && (
              <span className="charter-tabs__count">{item.badge}</span>
            )}
          </button>
          <span id={`charter-tab-help-${item.id}`} className="charter-sr-only">{item.help}</span>
        </Fragment>
      ))}
      <button
        type="button"
        className="charter-tabs__util"
        aria-current={area === 'diagnostics' ? 'page' : undefined}
        aria-describedby="charter-tab-help-diagnostics"
        onClick={() => onNavigate(area === 'diagnostics' ? 'overview' : 'diagnostics')}
      >
        <MaintenanceIcon />
        <span>{t('nav.diagnostics')}</span>
        {maintenanceAlert && <span className="charter-tabs__dot" aria-hidden="true" />}
      </button>
      <span id="charter-tab-help-diagnostics" className="charter-sr-only">{t('nav.diagnosticsHelp')}</span>
    </nav>
  )
}
