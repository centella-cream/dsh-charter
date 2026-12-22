// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { CharterItem } from '../../src/core/schemas.js'
import type { CharterClientState, CharterSessionSource } from '../../src/client/store.js'
import type { CharterView } from '../../src/host/types.js'
import { CharterDraft } from '../../src/client/draft-store.js'
import { CharterPane } from '../../src/client/CharterPane.js'
import { ChangeSetPanel } from '../../src/client/ChangeSetPanel.js'
import { DependencyGraph } from '../../src/client/DependencyGraph.js'
import { buildRelationGraph, layoutRelationGraph, type GraphInputItem } from '../../src/client/relation-graph.js'
import { projectView } from '../../src/client/preview.js'

const sessionId = SessionId('m0-render-session')
const lifecycle = JSON.stringify({ createdAt: 1_700_000_000_000, cwd: '/work', parentSession: null })
const cssText = readFileSync(resolve(import.meta.dirname, '../../src/client/charter.css'), 'utf8')

function makeView(overrides: Partial<CharterView> = {}): CharterView {
  return {
    status: 'ready',
    sessionId,
    lifecycle,
    revision: 3,
    objective: {
      original: { text: 'Deliver 0.5.0', setAtRevision: 1 },
      current: { text: 'Deliver 0.5.0', setAtRevision: 1 },
    },
    items: [],
    promptText: '',
    promptDigest: '',
    limits: {
      maxPromptBytes: 8_192,
      maxObjectiveBytes: 4_096,
      maxItemBytes: 1_024,
      maxItems: 512,
      maxPendingItems: 512,
      maxOps: 1_024,
      maxRecordBytes: 1_048_576,
      maintenanceLimit: 16,
      maxRecoveryBytes: 4_194_304,
    },
    overBudget: false,
    ...overrides,
  }
}

function makeSource(
  initial: CharterView,
  overrides: Partial<Record<string, unknown>> = {},
): CharterSessionSource {
  const snapshot: CharterClientState = { status: 'ready', view: initial, error: null }
  return {
    sessionId,
    connectionGeneration: 1,
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
    edit: vi.fn(async () => ({ ok: false, code: 'UNAVAILABLE', message: 'unused' })),
    bootstrap: vi.fn(async () => ({ available: false, reason: 'unavailable' })),
    deltaStatus: vi.fn(async () => ({
      ok: true,
      delta: {
        latestSummarySeq: 5,
        watermarkSeq: 2,
        pending: false,
        hasSummary: true,
        collectable: true,
      },
    })),
    collectDelta: vi.fn(async () => ({ ok: true, deposited: 1, deduped: 0, throughSeq: 6, revision: 4 })),
    progressProposals: vi.fn(async () => []),
    executionDiagnostics: vi.fn(async () => ({
      ok: true,
      stall: {
        revision: 3,
        lastProgressRevision: 1,
        signals: [],
        pendingBacklog: { count: 1, oldestCreatedRevision: 2, overdue: false },
      },
      readyQueueIds: ['d1'],
      unprojectedDecisions: 0,
      relationCoverage: { connected: 2, isolated: 0, ratio: 1 },
      readinessEnabled: false,
      historyScan: { enabled: true, modelAvailable: true },
    })),
    scanHistory: vi.fn(async () => ({
      ok: true,
      scanRunId: 'hs-1',
      candidates: [{
        ref: 'c-0',
        kind: 'invariant',
        text: 'Never mutate main directly',
        inferred: true,
        uncertain: false,
        source: { kind: 'message', seq: 4, excerpt: 'Never mutate main directly' },
      }],
      coverage: { scannedMessages: 2, scannedSummaries: 1, filteredChatter: 1, truncated: false, deduped: 0 },
      expiresAt: Date.now() + 60_000,
    })),
    applyHistoryScan: vi.fn(async () => ({ ok: true, applied: 1, revision: 4 })),
    projectMemoryList: vi.fn(async () => ({ ok: true, available: true, projectKey: 'proj-abc', entries: [], limit: 128 })),
    projectMemoryPromote: vi.fn(async () => ({
      ok: true,
      projectKey: 'proj-abc',
      deduplicated: false,
      entry: { id: 'pm-1', kind: 'decision', text: 'Saved', sourceSessionId: sessionId, promotedAt: 1, updatedAt: 1 },
    })),
    projectMemoryRemove: vi.fn(async () => ({ ok: true, projectKey: 'proj-abc', removed: true })),
    accept: () => undefined,
    retry: () => undefined,
    ...overrides,
  } as unknown as CharterSessionSource
}

const t = (key: string, params?: Readonly<Record<string, string | number>>): string =>
  params === undefined ? key : `${key}:${JSON.stringify(params)}`

function mountPane(view: CharterView, overrides: Partial<Record<string, unknown>> = {}) {
  const source = makeSource(view, overrides)
  const draft = new CharterDraft(sessionId, () => source)
  draft.bindLifecycle(lifecycle)
  const Pane = CharterPane as unknown as React.ComponentType<Record<string, unknown>>
  const rendered = render(<Pane source={source} draft={draft} release={() => undefined} t={t} />)
  return { ...rendered, source, draft }
}

beforeEach(() => {
  if (typeof Element.prototype.scrollIntoView !== 'function') {
    Element.prototype.scrollIntoView = () => undefined
  }
  const style = document.createElement('style')
  style.setAttribute('data-m0-charter-css', '1')
  style.textContent = cssText
  document.head.appendChild(style)
})

afterEach(() => {
  cleanup()
  document.head.querySelectorAll('style[data-m0-charter-css]').forEach(node => node.remove())
})

describe('0.5.0 redesign jsdom render & CSS visibility', () => {
  it('keeps hints and empty states visible in redesigned charter.css (no hidden display:none bugs)', () => {
    const { container } = render(
      <section className="charter-root">
        <section className="charter-card">
          <p className="charter-hint">descriptive-visible</p>
          <p className="charter-hint" role="status">live-status-visible</p>
          <p className="charter-empty">empty-state-visible</p>
        </section>
      </section>,
    )
    const hints = container.querySelectorAll<HTMLElement>('.charter-hint')
    expect(hints).toHaveLength(2)
    expect(window.getComputedStyle(hints[0]!).display).not.toBe('none')
    expect(window.getComputedStyle(hints[1]!).display).not.toBe('none')
    const empty = container.querySelector<HTMLElement>('.charter-empty')!
    expect(window.getComputedStyle(empty).display).not.toBe('none')
  })

  it('renders a calm single empty Workspace welcome with project-memory import CTA and suppresses duplicate no-summary banner', async () => {
    mountPane(
      makeView({ objective: null, items: [], revision: 0 }),
      {
        bootstrap: vi.fn(async () => ({ available: false, reason: 'no-summary' })),
        projectMemoryList: vi.fn(async () => ({
          ok: true,
          available: true,
          projectKey: 'proj-abc',
          limit: 128,
          entries: [{ id: 'pm-1', kind: 'decision', text: 'Use Vitest', sourceSessionId: 'old', sourceAgentRole: 'architect', promotedAt: 1, updatedAt: 1 }],
        })),
      },
    )
    await waitFor(() => {
      expect(screen.getByText('empty.title')).toBeTruthy()
      expect(screen.getByRole('button', { name: /empty\.importProject/ })).toBeTruthy()
      expect(screen.queryByText('bootstrap.noSummary')).toBeNull()
    })
  })

  it('renders Workspace execution-memory facts with collapsible composer and supports staging a new fact', () => {
    const decision = {
      id: 'dec-1',
      kind: 'decision',
      text: 'Use strict schema v4',
      review: 'accepted',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'user',
      order: 0,
      createdRevision: 1,
      agentRole: 'architect',
    } as unknown as CharterItem
    const { draft } = mountPane(makeView({ items: [decision] }))
    expect(screen.getByText('Use strict schema v4')).toBeTruthy()
    expect(screen.getByText(/project\.agentRole/)).toBeTruthy()
    // Fact composer starts collapsed
    expect(screen.queryByLabelText('facts.addDecision')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'facts.addToggle' }))
    const factInput = screen.getByLabelText('facts.addDecision')
    fireEvent.change(factInput, { target: { value: 'Node 22 runtime required' } })
    const submitButtons = screen.getAllByRole('button', { name: 'facts.addDecision' })
    fireEvent.click(submitButtons[submitButtons.length - 1]!)
    expect(draft.getSnapshot().ops.some(op => op.type === 'item.add' && op.item.text === 'Node 22 runtime required')).toBe(true)
  })

  it('never auto-prefills chatter messages and supports importing project memory in Review Center', async () => {
    const { draft } = mountPane(makeView({ items: [] }), {
      queryMessages: vi.fn(async () => ({
        ok: true,
        messages: [{
          seq: 2291,
          role: 'user' as const,
          excerpt: '又校对了一遍，看看能开始实施了吗',
          text: '又校对了一遍，看看能开始实施了吗',
          length: 16,
          chatter: true,
          signalHint: 'chatter' as const,
        }],
      })),
      proposeMessage: vi.fn(async () => ({ ok: false, code: 'UNAVAILABLE', message: 'unused' })),
      projectMemoryList: vi.fn(async () => ({
        ok: true,
        available: true,
        projectKey: 'proj-abc',
        limit: 128,
        entries: [{ id: 'pm-shared', kind: 'decision', text: 'Shared PostgreSQL rule', sourceSessionId: 's0', sourceAgentRole: 'lead', promotedAt: 1, updatedAt: 1 }],
      })),
    })
    fireEvent.click(screen.getByRole('button', { name: /nav\.review/ }))
    await waitFor(() => {
      expect(screen.getByText('Shared PostgreSQL rule')).toBeTruthy()
      const textarea = screen.getByLabelText('message.textLabel') as HTMLTextAreaElement
      expect(textarea.value).toBe('')
    })
    const checkbox = screen.getByRole('checkbox', { name: 'history.candidate' })
    fireEvent.click(checkbox)
    fireEvent.click(screen.getByRole('button', { name: /project\.import/ }))
    expect(draft.getSnapshot().ops.some(op =>
      op.type === 'item.add'
      && op.item.text === 'Shared PostgreSQL rule'
      && 'originProjectEntryId' in op.item
      && op.item.originProjectEntryId === 'pm-shared')).toBe(true)
  })

  it('surfaces four-kind pending items in the Contract inbox and delta/history scan in Memory & Extract', async () => {
    const pendingItems = [
      { id: 'p-inv', kind: 'invariant', text: 'Keep core pure', review: 'pending', lifecycle: 'current', verification: { state: 'unchecked' }, origin: 'agent', order: 0, createdRevision: 2 },
      { id: 'p-del', kind: 'deliverable', text: 'Ship tests', review: 'pending', lifecycle: 'current', verification: { state: 'unchecked' }, origin: 'agent', order: 1, createdRevision: 2, progress: 'not-started' },
      { id: 'p-dec', kind: 'decision', text: 'Pin via canonical prompt', review: 'pending', lifecycle: 'current', verification: { state: 'unchecked' }, origin: 'agent', order: 2, createdRevision: 2 },
      { id: 'p-env', kind: 'environment', text: 'macOS CI runner', review: 'pending', lifecycle: 'current', verification: { state: 'unchecked' }, origin: 'agent', order: 3, createdRevision: 2 },
    ] as unknown as CharterItem[]
    const { source } = mountPane(makeView({ items: pendingItems }))

    // Pending proposals are immediately actionable at the top of Tab 1 (Contract)
    await waitFor(() => {
      expect(screen.getByText('inbox.title')).toBeTruthy()
      expect(screen.getByText('Keep core pure')).toBeTruthy()
      expect(screen.getByText('Ship tests')).toBeTruthy()
      expect(screen.getByText('Pin via canonical prompt')).toBeTruthy()
      expect(screen.getByText('macOS CI runner')).toBeTruthy()
    })

    // Extraction (history scan + delta) lives on Tab 2 (Memory & Extract)
    fireEvent.click(screen.getByRole('button', { name: /nav\.review/ }))
    fireEvent.click(screen.getByRole('button', { name: 'history.scan' }))
    await waitFor(() => {
      expect(source.scanHistory).toHaveBeenCalledTimes(1)
      expect(screen.getAllByText('Never mutate main directly').length).toBeGreaterThan(0)
      expect(screen.getByText(/history\.scanCoverageFiltered/)).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'delta.collectNow' }))
    await waitFor(() => {
      expect(source.collectDelta).toHaveBeenCalledTimes(1)
    })
  })

  it('renders ChangeSetPanel affected-relation D<n> hint for lifecycle ops', () => {
    const items = [
      { id: 'd1', kind: 'deliverable', text: 'Base API', review: 'accepted', lifecycle: 'current', verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1, progress: 'not-started' },
      { id: 'd2', kind: 'deliverable', text: 'Client caller', review: 'accepted', lifecycle: 'current', verification: { state: 'unchecked' }, origin: 'user', order: 1, createdRevision: 1, progress: 'not-started', requires: ['d1'] },
    ] as unknown as CharterItem[]
    render(
      <ChangeSetPanel
        t={t as never}
        headingId="cs-heading"
        relationItems={items}
        ops={[{ type: 'item.archive', itemId: 'd1' }]}
        stagedOps={1}
        promptBefore="10B"
        promptAfter="8B"
        itemsBefore={2}
        itemsAfter={2}
        editorOpen={false}
        conflicts={[]}
        diffContext={{ objectiveBefore: null, objectiveAfter: null, itemsBefore: items, projectedItems: items }}
        canUnstage
        onUnstage={() => undefined}
      />,
    )
    expect(screen.getByText(/D2/)).toBeTruthy()
  })

  it('shows authoritative fact projection/probes on Contract and slim Maintenance utility view without duplicate memory list', async () => {
    const emptyPane = mountPane(makeView({ items: [] }))
    fireEvent.click(screen.getByRole('button', { name: /nav\.diagnostics/ }))
    await waitFor(() => {
      expect(screen.getByText('maintenance.title')).toBeTruthy()
      expect(screen.getByText('diagnostics.overviewContext')).toBeTruthy()
      expect(emptyPane.container.querySelector('#charter-memory-inventory')).toBeNull()
    })
    // Clicking Maintenance back returns cleanly to Contract
    fireEvent.click(screen.getByRole('button', { name: /maintenance\.back/ }))
    await waitFor(() => {
      expect(screen.queryByText('maintenance.title')).toBeNull()
    })
    cleanup()

    const decPinned = {
      id: 'dec-pin', kind: 'decision', text: 'Pinned arch choice', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1, pinned: true,
      evidence: [{ kind: 'message', sessionId: 'm0-render-session', seq: 9, projectionVersion: 1, digest: 'sha256:' + 'b'.repeat(64), excerpt: 'We chose this architecture.' }],
    } as unknown as CharterItem
    const envUnpinned = {
      id: 'env-1', kind: 'environment', text: 'macOS arm64 runner', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 1, createdRevision: 1,
      probe: { kind: 'workspace.path-exists', path: 'package.json' },
      validity: { state: 'invalid', validator: 'workspace.path-exists', inputDigest: 'sha256:' + '0'.repeat(64), checkedAtRevision: 2 },
    } as unknown as CharterItem
    const runValidators = vi.fn(async () => ({
      ok: true,
      revision: 4,
      results: [{ state: 'valid', validator: 'workspace.path-exists', inputDigest: 'sha256:' + '0'.repeat(64), checkedAtRevision: 4 }],
    }))
    const sourceIntegrity = vi.fn(async () => ({
      ok: true,
      items: [{ itemId: 'dec-pin', integrity: 'intact' as const }],
      batches: [],
    }))
    const { draft } = mountPane(makeView({ items: [decPinned, envUnpinned] }), { runValidators, sourceIntegrity })

    // Fact projection status, evidence excerpt, and direct Run Probes action live in Contract
    expect(screen.getByText('Pinned arch choice')).toBeTruthy()
    expect(screen.getByText('macOS arm64 runner')).toBeTruthy()
    expect(screen.getByText('We chose this architecture.', { exact: false })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'facts.unpin' }))
    expect(draft.getSnapshot().ops.some(op => op.type === 'item.pin' && op.itemId === 'dec-pin' && op.pinned === false)).toBe(true)
    expect(screen.getByRole('button', { name: 'item.unstage' })).toBeTruthy()
    const pinButtons = screen.getAllByRole('button', { name: 'facts.pin' })
    fireEvent.click(pinButtons[pinButtons.length - 1]!)
    expect(draft.getSnapshot().ops.some(op => op.type === 'item.pin' && op.itemId === 'env-1' && op.pinned === true)).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /nav\.diagnostics/ }))
    await waitFor(() => {
      expect(screen.getByText(/diagnostics\.relationCoverage/)).toBeTruthy()
      expect(screen.getByText(/diagnostics\.overviewMemorySub/)).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'integrity.check' }))
    await waitFor(() => {
      expect(sourceIntegrity).toHaveBeenCalledTimes(1)
      expect(screen.getByText(/integrity\.summary/)).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: /facts\.probeRun/ }))
    await waitFor(() => {
      expect(runValidators).toHaveBeenCalledTimes(1)
      expect(screen.getByText(/facts\.probeRunSummary/)).toBeTruthy()
    })
  })

  it('validates probe editor paths client-side before staging item.probe.set', () => {
    const envItem = {
      id: 'env-val', kind: 'environment', text: 'Node 22 runtime', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1,
    } as unknown as CharterItem
    const { draft } = mountPane(makeView({ items: [envItem] }))
    fireEvent.click(screen.getByRole('button', { name: 'facts.probeBind' }))
    fireEvent.change(screen.getByLabelText('facts.probePath'), { target: { value: '../outside.txt' } })
    fireEvent.click(screen.getByRole('button', { name: 'facts.probeSave' }))
    expect(screen.getByText('facts.probeErrPath')).toBeTruthy()
    expect(draft.getSnapshot().ops.some(op => op.type === 'item.probe.set')).toBe(false)

    fireEvent.change(screen.getByLabelText('facts.probePath'), { target: { value: 'package.json' } })
    fireEvent.click(screen.getByRole('button', { name: 'facts.probeSave' }))
    expect(draft.getSnapshot().ops.some(op => op.type === 'item.probe.set' && op.itemId === 'env-val')).toBe(true)
  })

  it('renders modernized Bézier DependencyGraph with status dots, progress bars, and hover subgraph dimming', () => {
    const items: GraphInputItem[] = [
      { id: 'd1', kind: 'deliverable', text: 'Schema v4', review: 'accepted', lifecycle: 'current', progress: 'done', order: 0 },
      { id: 'd2', kind: 'deliverable', text: 'Rewrite GUI', review: 'accepted', lifecycle: 'current', progress: 'in-progress', requires: ['d1'], order: 1 },
      { id: 'd3', kind: 'deliverable', text: 'Unrelated task', review: 'accepted', lifecycle: 'current', progress: 'not-started', order: 2 },
    ]
    const model = buildRelationGraph({ committed: items, projected: items, showSupersedes: true })
    const layout = layoutRelationGraph(model, { focusId: 'd2', depth: 2, supersedesHidden: false })
    const { container } = render(
      <DependencyGraph
        layout={layout}
        model={model}
        focusId="d2"
        activeKey="d2"
        depth={2}
        showSupersedes
        editable
        onFocus={() => undefined}
        onActiveKey={() => undefined}
        onDepth={() => undefined}
        onShowSupersedes={() => undefined}
        onStageRequires={() => undefined}
        onLocateList={() => undefined}
        onProposal={() => undefined}
        t={t}
      />,
    )
    const edgePath = container.querySelector('.charter-graph__edge-line')?.getAttribute('d') ?? ''
    expect(edgePath).toMatch(/^M .+ C .+/)
    expect(container.querySelectorAll('.charter-graph__nodedot').length).toBeGreaterThanOrEqual(2)
    expect(container.querySelectorAll('.charter-graph__nodebar').length).toBeGreaterThanOrEqual(2)
    const firstNode = container.querySelector<HTMLElement>('[data-graph-key="d1"]')!
    fireEvent.mouseEnter(firstNode)
    expect(container.querySelector('.charter-graph__edge.is-highlighted')).toBeTruthy()
  })

  it('renders proposedSupersedes diff, degraded history-scan disclosure, and history-scan batch source in Review Center', async () => {
    const oldDec = {
      id: 'dec-old', kind: 'decision', text: 'Use MySQL 8', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1,
    } as unknown as CharterItem
    const pendingDec = {
      id: 'dec-new', kind: 'decision', text: 'Switch to PostgreSQL 16', review: 'pending', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'agent', order: 1, createdRevision: 2,
      proposedSupersedes: 'dec-old',
      evidence: [{ kind: 'message', sessionId: 'm0-render-session', seq: 7, projectionVersion: 1, digest: 'sha256:' + 'a'.repeat(64), excerpt: 'Switch to PostgreSQL 16 now' }],
    } as unknown as CharterItem
    mountPane(makeView({
      items: [oldDec, pendingDec],
      proposalBatches: [{
        id: 'batch-hs-1',
        source: { kind: 'history-scan', sessionId: 'm0-render-session', sessionCreatedAt: 1, scanRunId: 'hs-1', throughSeq: 7, at: 1 },
        capturedAtRevision: 2,
        candidates: [{ kind: 'item', id: 'dec-new' }],
      }],
    }), {
      scanHistory: vi.fn(async () => ({
        ok: true,
        scanRunId: 'hs-deg',
        candidates: [{
          ref: 'c-0',
          kind: 'decision',
          text: 'Prefer WAL mode',
          inferred: true,
          uncertain: false,
          source: { kind: 'summary', seq: 8, excerpt: 'WAL mode enabled' },
        }],
        coverage: { scannedMessages: 1, scannedAssistantMessages: 0, scannedSummaries: 1, truncated: false, deduped: 0 },
        degraded: 'assistant projection unavailable',
        expiresAt: Date.now() + 60_000,
      })),
    })
    // Supersede diff and batch source render right in the Contract inbox
    await waitFor(() => {
      expect(screen.getByText(/facts\.supersedeCurrent/)).toBeTruthy()
      expect(screen.getByText(/facts\.supersedeProposed/)).toBeTruthy()
      expect(screen.getByText(/facts\.evidenceToggle/)).toBeTruthy()
      expect(screen.getAllByText(/review\.source\.history-scan/).length).toBeGreaterThan(0)
    })
    // History scan lives on Tab 2 (Memory & Extract)
    fireEvent.click(screen.getByRole('button', { name: /nav\.review/ }))
    fireEvent.click(screen.getByRole('button', { name: 'history.scan' }))
    await waitFor(() => {
      expect(screen.getByText(/history\.scanDegraded/)).toBeTruthy()
      expect(screen.getByText('WAL mode enabled')).toBeTruthy()
    })
  })

  it('keeps projectView in sync for item.probe.set stale transition and competing proposedSupersedes cleanup', () => {
    const target = {
      id: 'dec-t', kind: 'decision', text: 'Old decision', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1,
    } as unknown as CharterItem
    const candA = {
      id: 'dec-a', kind: 'decision', text: 'Replacement A', review: 'pending', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'agent', order: 1, createdRevision: 2, proposedSupersedes: 'dec-t',
    } as unknown as CharterItem
    const candB = {
      id: 'dec-b', kind: 'decision', text: 'Replacement B', review: 'pending', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'agent', order: 2, createdRevision: 2, proposedSupersedes: 'dec-t',
    } as unknown as CharterItem
    const env = {
      id: 'env-p', kind: 'environment', text: 'Node 22', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, validity: { state: 'valid', validator: 'workspace.path-exists', inputDigest: 'sha256:' + '1'.repeat(64), checkedAtRevision: 1 },
      origin: 'user', order: 3, createdRevision: 1, probe: { kind: 'workspace.path-exists', path: 'package.json' },
    } as unknown as CharterItem
    const projected = projectView(makeView({ items: [target, candA, candB, env] }), [
      { type: 'item.accept', itemId: 'dec-a' },
      { type: 'item.probe.set', itemId: 'env-p', probe: { kind: 'workspace.path-exists', path: 'tsconfig.json' } },
    ])
    expect(projected.items.find(item => item.id === 'dec-b')?.proposedSupersedes).toBeUndefined()
    expect(projected.items.find(item => item.id === 'env-p')?.validity?.state).toBe('stale')
  })

  it('never auto-prefills a non-chatter message, uses unique pm-import refs across sequential imports, and shows pending inferred badge', async () => {
    const pendingInferred = {
      id: 'p-inf', kind: 'decision', text: 'Inferred decision from scan', review: 'pending', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'agent', order: 0, createdRevision: 2, inferred: true,
    } as unknown as CharterItem
    const { draft } = mountPane(makeView({ items: [pendingInferred] }), {
      queryMessages: vi.fn(async () => ({
        ok: true,
        messages: [{
          seq: 101,
          role: 'user' as const,
          excerpt: '必须使用 Node 22 运行全部门禁',
          text: '必须使用 Node 22 运行全部门禁',
          length: 19,
          chatter: false,
          signalHint: 'constraint' as const,
        }],
      })),
      proposeMessage: vi.fn(async () => ({ ok: false, code: 'UNAVAILABLE', message: 'unused' })),
      projectMemoryList: vi.fn(async () => ({
        ok: true,
        available: true,
        projectKey: 'proj-abc',
        limit: 128,
        entries: [
          { id: 'pm-a', kind: 'decision', text: 'First shared rule', sourceSessionId: 's0', promotedAt: 1, updatedAt: 1 },
          {
            id: 'pm-b', kind: 'environment', text: 'Second shared env', sourceSessionId: 's0',
            probe: { kind: 'workspace.path-exists', path: 'package.json' },
            promotedAt: 2, updatedAt: 2,
          },
        ],
      })),
    })

    // Pending inferred fact shows directly in Contract inbox
    expect(screen.getByText('history.inferred')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /nav\.review/ }))
    await waitFor(() => {
      expect(screen.getByText('First shared rule')).toBeTruthy()
      expect(screen.getByText('Second shared env')).toBeTruthy()
      expect(screen.getByText(/project\.probeBadge/)).toBeTruthy()
      expect(screen.getByText('project.rebindProbeHint')).toBeTruthy()
      const textarea = screen.getByLabelText('message.textLabel') as HTMLTextAreaElement
      expect(textarea.value).toBe('')
    })

    const checkboxes = screen.getAllByRole('checkbox', { name: 'history.candidate' })
    fireEvent.click(checkboxes[0]!)
    fireEvent.click(screen.getByRole('button', { name: /project\.import/ }))
    fireEvent.click(checkboxes[1]!)
    fireEvent.click(screen.getByRole('button', { name: /project\.import/ }))

    const addOps = draft.getSnapshot().ops.filter(op => op.type === 'item.add')
    expect(addOps).toHaveLength(2)
    expect(addOps.map(op => op.item.clientRef)).toEqual(['pm-import-pm-a', 'pm-import-pm-b'])
    await waitFor(() => {
      expect(screen.getAllByText('project.alreadyImported').length).toBeGreaterThanOrEqual(2)
    })
  })

  it('hides redundant empty sections on empty Contract, folds prompt preview, and propagates integrity pills to Contract facts', async () => {
    const empty = mountPane(makeView({ objective: null, items: [], revision: 0 }))
    expect(empty.container.querySelector('#charter-objective')).toBeNull()
    expect(empty.container.querySelector('#charter-invariants')).toBeNull()
    expect(empty.container.querySelector('#charter-deliverables')).toBeNull()
    expect(empty.container.querySelector('#charter-facts')).toBeNull()
    expect(empty.container.querySelector('#charter-context-preview')).toBeNull()
    cleanup()

    const withEv = {
      id: 'dec-ev', kind: 'decision', text: 'Fact with evidence', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1,
      evidence: [{ kind: 'message', sessionId: 'm0-render-session', seq: 3, projectionVersion: 1, digest: 'sha256:' + 'c'.repeat(64), excerpt: 'quote' }],
    } as unknown as CharterItem
    const noEv = {
      id: 'env-noev', kind: 'environment', text: 'Fact without evidence', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 1, createdRevision: 1,
    } as unknown as CharterItem
    const sourceIntegrity = vi.fn(async () => ({
      ok: true as const,
      revision: 1,
      items: [{ itemId: 'dec-ev', integrity: 'intact' as const }],
      batches: [],
    }))
    const rendered = mountPane(makeView({ items: [withEv, noEv] }), { sourceIntegrity })
    // Bottom prompt preview disclosure exists on Contract when non-empty
    expect(rendered.container.querySelector('#charter-context-preview')).toBeTruthy()
    // Run integrity check from Maintenance, then verify badges propagate to Contract facts
    fireEvent.click(screen.getByRole('button', { name: /nav\.diagnostics/ }))
    fireEvent.click(screen.getByRole('button', { name: 'integrity.check' }))
    await waitFor(() => {
      expect(sourceIntegrity).toHaveBeenCalledTimes(1)
    })
    fireEvent.click(screen.getByRole('button', { name: /maintenance\.back/ }))
    await waitFor(() => {
      expect(screen.getByText('integrity.state.intact')).toBeTruthy()
      expect(screen.getByText('integrity.state.none')).toBeTruthy()
    })
  })

  it('shows the guidance strip only when guidance is enabled and toggles the session pause', async () => {
    const diagnostics = (guidance: unknown) => vi.fn(async () => ({
      ok: true,
      stall: { revision: 1, lastProgressRevision: 1, signals: [], pendingBacklog: { count: 0, oldestCreatedRevision: null, overdue: false } },
      readyQueueIds: [],
      unprojectedDecisions: 0,
      readinessEnabled: false,
      historyScan: { enabled: true, modelAvailable: true },
      guidance,
    }))
    const off = {
      protocol: 'off',
      reanchor: { state: 'off', anchors: 0, stepsSinceAnchor: 0, minSteps: 8, minTokens: 16000 },
      completionGuard: { state: 'off', turnNudges: 0, maxNudgesPerTurn: 2, totalNudges: 0 },
    }
    const hidden = mountPane(makeView({ items: [] }), { executionDiagnostics: diagnostics(off) })
    await waitFor(() => expect(hidden.source.executionDiagnostics).toHaveBeenCalled())
    expect(screen.queryByText('guidance.title')).toBeNull()
    cleanup()

    const active = {
      protocol: 'active',
      reanchor: { state: 'active', anchors: 2, stepsSinceAnchor: 1, minSteps: 8, minTokens: 16000 },
      completionGuard: { state: 'active', turnNudges: 1, maxNudgesPerTurn: 2, totalNudges: 3, lastHaltReason: 'no-progress' },
    }
    const setGuidanceControl = vi.fn(async (paused: boolean) => ({
      ok: true,
      guidance: { ...active, completionGuard: { ...active.completionGuard, state: paused ? 'paused' : 'active' } },
    }))
    mountPane(makeView({ items: [] }), { executionDiagnostics: diagnostics(active), setGuidanceControl })
    await waitFor(() => {
      expect(screen.getByText('guidance.title')).toBeTruthy()
      expect(screen.getByText('guidance.reason.no-progress')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'guidance.pause' }))
    await waitFor(() => {
      expect(setGuidanceControl).toHaveBeenCalledWith(true)
      expect(screen.getByRole('button', { name: 'guidance.resume' })).toBeTruthy()
    })
  })
})
