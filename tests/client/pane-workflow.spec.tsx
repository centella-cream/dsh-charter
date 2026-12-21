import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { CharterClientState, CharterSessionSource } from '../../src/client/store.js'
import type { CharterView } from '../../src/host/types.js'
import type { CharterItem } from '../../src/core/schemas.js'
import { CharterDraft } from '../../src/client/draft-store.js'
import { CharterPane } from '../../src/client/CharterPane.js'
import { PAGE_ORDER } from '../../src/client/page-order.js'

const sessionId = SessionId('pane-workflow-session')
const lifecycle = JSON.stringify({ createdAt: 1_700_000_000_000, cwd: '/work', parentSession: null })
const trees: ReactTestRenderer[] = []

function view(overrides: Partial<CharterView> = {}): CharterView {
  return {
    status: 'ready',
    sessionId,
    lifecycle,
    revision: 1,
    objective: null,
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

function source(initial: CharterView, bootstrap?: () => Promise<unknown>): CharterSessionSource {
  const snapshot: CharterClientState = { status: 'ready', view: initial, error: null }
  return {
    sessionId,
    connectionGeneration: 1,
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
    edit: async () => ({ ok: false, code: 'UNAVAILABLE', message: 'unused' }),
    bootstrap: bootstrap ?? (async () => ({ available: false, reason: 'unavailable' })),
    accept: () => undefined,
    retry: () => undefined,
  } as unknown as CharterSessionSource
}

function textOf(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : textOf(child)).join('')
}

function button(tree: ReactTestRenderer, label: string): ReactTestInstance {
  const found = tree.root.findAll(node => node.type === 'button' && textOf(node) === label)[0]
  if (found === undefined) throw new Error(`no button ${label}: ${tree.root.findAll(n => n.type === 'button').map(textOf).join(' | ')}`)
  return found
}

function mount(sourceValue: CharterSessionSource, draft: CharterDraft): ReactTestRenderer {
  const Pane = CharterPane as unknown as React.ComponentType<Record<string, unknown>>
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<Pane source={sourceValue} draft={draft} release={() => undefined} t={(key: string) => key} />)
  })
  if (tree === undefined) throw new Error('pane did not render')
  trees.push(tree)
  return tree
}

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  for (const tree of trees) act(() => tree.unmount())
  trees.length = 0
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

describe('rc.5 pane workflow acceptance', () => {
  it('keeps the empty welcome card visible with disabled actions on an unavailable empty Charter', () => {
    const unavailable = view({
      status: 'unavailable',
      recordState: { kind: 'absent-unconfirmed', source: 'resume' },
    })
    const draft = new CharterDraft(sessionId, () => source(unavailable))
    draft.bindLifecycle(lifecycle)
    const tree = mount(source(unavailable), draft)
    expect(textOf(tree.root)).toContain('header.version')
    expect(button(tree, 'objective.set').props.disabled).toBe(true)
    expect(button(tree, 'composer.addInvariant').props.disabled).toBe(true)
    expect(tree.root.findAll(node => node.type === 'section' && node.props.id === 'charter-objective')).toHaveLength(0)
    expect(tree.root.findAll(node => node.type === 'section' && node.props.id === 'charter-invariants')).toHaveLength(0)
  })

  it('renders one progress control and no duplicated byte/status copy in a deliverable row', () => {
    const item = {
      id: 'deliverable-1',
      clientRef: 'deliverable-1',
      kind: 'deliverable',
      text: 'Ship the redesign',
      order: 0,
      review: 'accepted',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      progress: 'not-started',
      origin: 'user',
      createdRevision: 0,
    } as unknown as CharterItem
    const src = source(view({ items: [item] }))
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    const progressSelects = tree.root.findAll(node => node.type === 'select' && String(node.props['aria-label'] ?? '').startsWith('progress.label'))
    expect(progressSelects).toHaveLength(1)
    expect(tree.root.findAll(node => typeof node.props.className === 'string' && node.props.className.includes('charter-item__bytes'))).toHaveLength(0)
    expect((textOf(tree.root).match(/progress\.not-started/g) ?? []).length).toBe(1)
  })

  it('shows projected counts in the dirty action bar and Change Set panel', () => {
    const committed = {
      id: 'host-invariant',
      clientRef: 'host-invariant',
      kind: 'invariant',
      text: 'Committed invariant',
      order: 0,
      review: 'accepted',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'user',
      createdRevision: 0,
    } as unknown as CharterItem
    const ready = view({ items: [committed] })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, {
      type: 'item.add',
      item: { clientRef: 'staged', kind: 'invariant', text: 'Staged invariant', order: 1 },
    })
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('footer.one')
    expect(textOf(tree.root)).toContain('changeset.itemsShort')
  })

  it('uses the bootstrap apply hint and associates it with the Apply button', async () => {
    const empty = view({ revision: 0 })
    const src = source(empty, async () => ({
      available: true,
      proposal: {
        objective: 'Reviewed objective',
        invariants: ['Reviewed invariant'],
        deliverables: [],
        source: { summarySeq: 1, at: 1 },
      },
    }))
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.ensureBootstrap(empty, true)
    for (let i = 0; i < 20; i += 1) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      if (draft.getSnapshot().bootstrapPhase === 'draft') break
    }
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('bootstrap.applyHint')
    const apply = button(tree, 'bootstrap.apply')
    const describedBy = apply.props['aria-describedby'] as string | undefined
    expect(describedBy).toBeDefined()
    expect(tree.root.findAll(node => node.props.id === describedBy).length).toBe(1)
    const objective = tree.root.findAll(node => node.type === 'textarea' && node.props['aria-label'] === 'bootstrap.objective')[0]
    expect(objective?.props['aria-invalid']).toBe(false)
    expect(objective?.props['aria-describedby']).toBeDefined()
    const candidateText = tree.root.findAll(node => node.type === 'textarea' && node.props.id?.includes('-text-'))[0]
    expect(candidateText?.props['aria-invalid']).toBe(false)
    expect(candidateText?.props['aria-describedby']).toBeDefined()
  })
})

describe('0.2 workspace and dependency plan', () => {
  it('renders the dependency plan and editable prerequisite selector', () => {
    const a = {
      id: 'item-a', kind: 'deliverable', text: 'Build', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1, progress: 'done',
    } as unknown as CharterItem
    const b = {
      id: 'item-b', kind: 'deliverable', text: 'Release', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 1, createdRevision: 1,
      progress: 'not-started', requires: ['item-a'],
    } as unknown as CharterItem
    const ready = view({ items: [a, b] })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('deps.executionPath')
    expect(textOf(tree.root)).toContain('D2')
    const editButtons = tree.root.findAll(node => node.type === 'button' && textOf(node) === 'deps.editRequires')
    expect(editButtons).toHaveLength(2)
    act(() => { editButtons[1]!.props.onClick() })
    const checkboxes = tree.root.findAll(node => node.type === 'input' && node.props.type === 'checkbox')
    expect(checkboxes.length).toBeGreaterThanOrEqual(2)
    expect(checkboxes.some(node => node.props.checked === true)).toBe(true)
  })

  it('stages objective proposal acceptance from Review Center', () => {
    const ready = view({
      revision: 0,
      objectiveProposals: [{
        id: 'objective-proposal-1',
        text: 'Ship the workspace',
        origin: 'user',
        review: 'pending',
        createdRevision: 1,
      }],
    })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    act(() => tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    const accept = tree.root.findAll(node => node.type === 'button' && textOf(node) === 'review.acceptObjective')[0]
    expect(accept).toBeDefined()
    act(() => accept!.props.onClick())
    expect(draft.getSnapshot().ops).toContainEqual({
      type: 'objective.accept',
      proposalId: 'objective-proposal-1',
    })
  })

  it('lays out the message proposal as a clear form outside the card heading', async () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    ;(src as unknown as { queryMessages: () => Promise<{ ok: true; messages: readonly unknown[] }> }).queryMessages = async () => ({
      ok: true,
      messages: [{ seq: 1, role: 'user', excerpt: 'Keep the API stable', text: 'Keep the API stable', length: 20 }],
    })
    ;(src as unknown as { proposeMessage: (options: unknown) => Promise<unknown> }).proposeMessage = async () => ({
      ok: false,
      code: 'UNAVAILABLE',
      message: 'not used',
    })
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    act(() => tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    const form = tree.root.findAll(node => node.props.className === 'charter-messageproposal__form')[0]
    expect(form).toBeDefined()
    const picker = tree.root.findAll(node => node.type === 'button' && node.props['aria-label'] === 'message.pick')
    expect(picker).toHaveLength(1)
    expect(picker[0]?.props['aria-haspopup']).toBe('listbox')
    act(() => picker[0]!.props.onClick())
    expect(tree.root.findAll(node => node.props.role === 'listbox')).toHaveLength(1)
    expect(tree.root.findAll(node => node.props.role === 'option')).toHaveLength(1)
    const textarea = tree.root.findAll(node => node.type === 'textarea' && node.props['aria-label'] === 'message.textLabel')[0]
    expect(textarea?.props.value).toBe('')
    expect(tree.root.findAll(node => node.type === 'button' && node.props['aria-pressed'] === true)).toHaveLength(1)
    expect(tree.root.findAll(node => node.type === 'details' && String(node.props.className ?? '').includes('charter-messageproposal'))).toHaveLength(1)
  })

  it('clears the message proposal draft when the Session changes', async () => {
    const first = view({ revision: 0 })
    const second = view({ revision: 0, sessionId: SessionId('pane-other-session') })
    const base = source(first)
    let current = first
    let snapshot: CharterClientState = { status: 'ready', view: current, error: null }
    const listeners = new Set<() => void>()
    const src = {
      ...base,
      getSnapshot: () => snapshot,
      subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) },
      queryMessages: async () => {
        const text = current.sessionId === sessionId ? 'Session A text' : 'Session B text'
        return { ok: true as const, messages: [{ seq: 1, role: 'user' as const, excerpt: text, text, length: text.length }] }
      },
      proposeMessage: async () => ({ ok: true as const, replayed: false, committedRevision: 1, ids: {}, view: current }),
    } as unknown as CharterSessionSource
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    act(() => tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(tree.root.findAll(node => node.type === 'textarea' && node.props['aria-label'] === 'message.textLabel')[0]?.props.value)
      .toBe('')
    const picker = tree.root.findAll(node => node.type === 'button' && node.props['aria-label'] === 'message.pick')[0]!
    act(() => picker.props.onClick())
    const option = tree.root.findAll(node => node.type === 'button' && node.props.role === 'option')[0]!
    act(() => option.props.onClick())
    expect(tree.root.findAll(node => node.type === 'textarea' && node.props['aria-label'] === 'message.textLabel')[0]?.props.value)
      .toBe('Session A text')
    act(() => {
      current = second
      snapshot = { status: 'ready', view: current, error: null }
      for (const listener of [...listeners]) listener()
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(tree.root.findAll(node => node.type === 'textarea' && node.props['aria-label'] === 'message.textLabel')[0]?.props.value)
      .toBe('')
  })

  it('stages a manual item proposal instead of an accepted item', async () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    const add = tree.root.findAll(node => node.type === 'button' && textOf(node).includes('composer.addInvariant'))[0]
    expect(add).toBeDefined()
    act(() => add!.props.onClick())
    const composer = tree.root.findAll(node => node.type === 'textarea' && node.props['aria-label'] === 'composer.invariantAria')[0]
    expect(composer).toBeDefined()
    act(() => composer!.props.onChange({ target: { value: 'Review this constraint' } }))
    const propose = tree.root.findAll(node => node.type === 'button' && textOf(node) === 'composer.proposeInvariant')[0]
    expect(propose).toBeDefined()
    act(() => propose!.props.onClick())
    expect(draft.getSnapshot().ops).toContainEqual({
      type: 'item.propose',
      item: expect.objectContaining({ kind: 'invariant', text: 'Review this constraint' }),
    })
  })

  it('keeps pending item proposals out of Workspace and reviewable in Review Center', () => {
    const pending = {
      id: 'item-p', kind: 'invariant', text: 'Pending only', review: 'pending', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'agent', order: 0, createdRevision: 1,
    } as unknown as CharterItem
    const ready = view({
      items: [pending],
      proposalBatches: [{
        id: 'batch-p',
        source: { kind: 'manual', actor: 'user', at: 1 },
        capturedAtRevision: 1,
        candidates: [{ kind: 'item', id: 'item-p' }],
      }],
    })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    expect(textOf(tree.root)).not.toContain('Pending only')
    act(() => tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    expect(textOf(tree.root)).toContain('review.itemProposals')
    expect(textOf(tree.root)).toContain('Pending only')
    const accept = tree.root.findAll(node => node.type === 'button' && textOf(node) === 'item.accept')[0]
    act(() => accept!.props.onClick())
    expect(draft.getSnapshot().ops).toContainEqual({ type: 'item.accept', itemId: 'item-p' })
  })

  it('reports a staged dependency cycle instead of crashing the Pane', () => {
    const a = {
      id: 'item-a', kind: 'deliverable', text: 'A', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1,
      progress: 'not-started', requires: ['item-b'],
    } as unknown as CharterItem
    const b = {
      id: 'item-b', kind: 'deliverable', text: 'B', review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 1, createdRevision: 1,
      progress: 'not-started',
    } as unknown as CharterItem
    const ready = view({ items: [a, b] })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, { type: 'deliverable.requires', itemId: 'item-b', requires: ['item-a'] })
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('deps.conflict')
    expect(textOf(tree.root)).toContain('apply.block.dependency-conflict')
    const apply = tree.root.findAll(node => node.type === 'button' && textOf(node) === 'footer.apply')[0]
    expect(apply?.props.disabled).toBe(true)
  })

  it('moves rejected and archived items out of Workspace into Review Center', () => {
    const rejected = {
      id: 'item-r', kind: 'invariant', text: 'Rejected', review: 'rejected', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1,
    } as unknown as CharterItem
    const archived = {
      id: 'item-a', kind: 'invariant', text: 'Archived', review: 'accepted', lifecycle: 'archived',
      verification: { state: 'unchecked' }, origin: 'user', order: 1, createdRevision: 1,
    } as unknown as CharterItem
    const ready = view({ items: [rejected, archived] })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    expect(textOf(tree.root)).not.toContain('review.inactiveItems')
    act(() => tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    expect(textOf(tree.root)).toContain('review.inactiveItems')
    expect(textOf(tree.root)).toContain('Rejected')
    expect(textOf(tree.root)).toContain('Archived')
  })

  it('keeps history-scan candidates when the view unmounts and returns', () => {
    const item = {
      id: 'deliverable-scan', clientRef: 'deliverable-scan', kind: 'deliverable',
      text: 'Ship it', order: 0, review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, progress: 'in-progress', origin: 'user', createdRevision: 0,
    } as unknown as CharterItem
    const src = source(view({ items: [item] }))
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.setHistoryScanDraft({
      scanRunId: 'hs-pane',
      candidates: [{
        ref: 'c1', kind: 'invariant', text: 'Retain the scan candidate', inferred: false, uncertain: false,
        source: { kind: 'message', seq: 3, excerpt: 'Retain the scan candidate' },
      }],
      coverage: { scannedMessages: 1, scannedSummaries: 0, truncated: false, deduped: 0 },
      selected: ['c1'],
      expiresAt: Date.now() + 60_000,
    })
    const first = mount(src, draft)
    act(() => first.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    expect(textOf(first.root)).toContain('Retain the scan candidate')
    act(() => first.unmount())
    trees.splice(trees.indexOf(first), 1)
    const second = mount(src, draft)
    act(() => second.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    expect(textOf(second.root)).toContain('Retain the scan candidate')
    expect(textOf(second.root)).toContain('history.apply')
  })

  it('does not offer a history recheck for a non-empty Charter and disables a disabled scan', async () => {
    const item = {
      id: 'deliverable-review', clientRef: 'deliverable-review', kind: 'deliverable',
      text: 'Ship it', order: 0, review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, progress: 'in-progress', origin: 'user', createdRevision: 0,
    } as unknown as CharterItem
    const src = source(view({ items: [item] })) as CharterSessionSource & {
      executionDiagnostics: () => Promise<unknown>
    }
    src.executionDiagnostics = async () => ({
      ok: true,
      stall: { revision: 1, lastProgressRevision: 0, signals: [], pendingBacklog: { count: 0, oldestCreatedRevision: null, overdue: false } },
      readyQueueIds: [],
      unprojectedDecisions: 0,
      relationCoverage: { connected: 0, isolated: 0, ratio: 1 },
      readinessEnabled: false,
      historyScan: { enabled: false, modelAvailable: false },
    })
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    act(() => tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    await act(async () => { await Promise.resolve() })
    expect(textOf(tree.root)).not.toContain('bootstrap.checkAgain')
    const scan = tree.root.findAll(node => node.type === 'button' && textOf(node) === 'history.scan')[0]
    expect(scan?.props.disabled).toBe(true)
    expect(textOf(tree.root)).toContain('history.disabledHint')
  })

  it('shows proposal batch provenance in Review Center', () => {
    const pending = {
      id: 'item-p', kind: 'invariant', text: 'Pending', review: 'pending', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'agent', order: 0, createdRevision: 1,
    } as unknown as CharterItem
    const ready = view({
      items: [pending],
      proposalBatches: [{
        id: 'batch-1',
        source: { kind: 'manual', actor: 'user', at: 1 },
        capturedAtRevision: 1,
        candidates: [{ kind: 'item', id: 'item-p' }],
      }],
    })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    act(() => tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.review'))[0]!.props.onClick())
    expect(textOf(tree.root)).toContain('review.title')
    expect(textOf(tree.root)).toContain('review.source.manual')
  })
})

describe('rc.5 pane workflow Apply/objective acceptance', () => {
  it('renders the Change Set region and opens/closes the narrow sheet', async () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, {
      type: 'item.add',
      item: { clientRef: 'staged', kind: 'invariant', text: 'Staged invariant', order: 0 },
    })
    const tree = mount(src, draft)
    expect(tree.root.findAll(node => node.props?.role === 'complementary')).toHaveLength(1)
    expect(textOf(tree.root)).toContain('changeset.title')
    const trigger = tree.root.findAll(node => node.type === 'button' && textOf(node).includes('changeset.open'))[0]
    if (trigger === undefined) throw new Error('no Change Set trigger')
    await act(async () => { trigger.props.onClick() })
    expect(tree.root.findAll(node => node.props?.role === 'dialog')).toHaveLength(1)
    const close = tree.root.findAll(node => node.type === 'button' && textOf(node).includes('changeset.close'))[0]
    if (close === undefined) throw new Error('no Change Set close button')
    await act(async () => { close.props.onClick() })
    expect(tree.root.findAll(node => node.props?.role === 'dialog')).toHaveLength(0)
  })

  it('lists staged operations and unstages one from the Change Set panel', () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, {
      type: 'item.add',
      item: { clientRef: 'staged', kind: 'invariant', text: 'Staged invariant', order: 0 },
    })
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('changeset.op.item')
    const unstage = tree.root.findAll(node => node.type === 'button' && textOf(node) === 'changeset.unstage')[0]
    if (unstage === undefined) throw new Error('no per-op unstage button')
    act(() => unstage.props.onClick())
    expect(tree.root.findAll(node => node.type === 'button' && textOf(node) === 'changeset.unstage')).toHaveLength(0)
    expect(textOf(tree.root)).not.toContain('changeset.title')
  })

  it('uses the shared page-order constants for workspace sections', () => {
    const src = source(view({
      objective: { original: { text: 'Goal', setAtRevision: 1 }, current: { text: 'Goal', setAtRevision: 1 } },
    }))
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    const orderOf = (id: string): number | undefined => tree.root
      .findAll(node => node.type === 'section' && node.props.id === id)[0]?.props.style?.order
    expect(orderOf('charter-objective')).toBe(PAGE_ORDER.workspace.objective)
    expect(orderOf('charter-deliverables')).toBe(PAGE_ORDER.workspace.deliverables)
    expect(orderOf('charter-invariants')).toBe(PAGE_ORDER.workspace.invariants)
    expect(orderOf('charter-facts')).toBe(PAGE_ORDER.workspace.facts)
    expect(PAGE_ORDER.workspace.deliverables).toBeLessThan(PAGE_ORDER.workspace.invariants)
    expect(PAGE_ORDER.workspace.invariants).toBeLessThan(PAGE_ORDER.workspace.facts)
  })

  it('shows and clears the objective staged tag', () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, { type: 'objective.redirect', text: 'New objective', reason: 'Accepted scope' })
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('tag.staged')
    const unstage = button(tree, 'discard.unstageObjective')
    act(() => unstage.props.onClick())
    expect(textOf(tree.root)).not.toContain('tag.staged')
    expect(tree.root.findAll(node => node.type === 'button' && textOf(node) === 'discard.unstageObjective')).toHaveLength(0)
  })

  it('keeps the action bar out of a clean Pane instead of showing a disabled Apply', () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    expect(textOf(tree.root)).not.toContain('footer.apply')
    expect(tree.root.findAll(node => node.type === 'button' && textOf(node) === 'footer.apply')).toHaveLength(0)
  })
})

describe('rc.6 pane help and formatted preview', () => {
  it('gives every navigation section a help affordance', () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    const tabs = tree.root.findAll(node => node.type === 'button' && typeof node.props.className === 'string' && node.props.className === 'charter-tabs__tab')
    expect(tabs).toHaveLength(3)
    expect(tabs.map(node => node.props['aria-describedby'])).toEqual([
      'charter-tab-help-workspace',
      'charter-tab-help-review',
      'charter-tab-help-diagnostics',
    ])
  })

  it('links navigation help through aria-describedby and explains an empty preview', () => {
    const ready = view({ revision: 0 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    const overview = tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.workspace'))[0]
    expect(overview?.props['aria-describedby']).toBe('charter-tab-help-workspace')
    const help = tree.root.findAll(node => node.props.id === 'charter-tab-help-workspace')[0]
    expect(textOf(help!)).toBe('nav.workspaceHelp')
    const context = tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.diagnostics'))[0]
    expect(context).toBeDefined()
    act(() => context!.props.onClick())
    expect(textOf(tree.root)).toContain('preview.emptyHint')
  })

  it('shows the standing envelope estimate on Diagnostics', () => {
    const ready = view({ revision: 1 })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    const context = tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.diagnostics'))[0]
    act(() => context!.props.onClick())
    const text = textOf(tree.root)
    expect(text).toContain('diagnostics.envelopeTitle')
    expect(text).toContain('diagnostics.envelopeUsage')
    expect(text).toContain('diagnostics.envelopeOk')
  })

  it('shows the context preview as formatted JSON by default', () => {
    const ready = view({
      revision: 1,
      objective: {
        original: { text: 'Ship the release', setAtRevision: 1 },
        current: { text: 'Ship the release', setAtRevision: 1 },
      },
      items: [{
        id: 'inv-1',
        clientRef: 'inv-1',
        kind: 'invariant',
        text: 'Keep the public API stable',
        order: 0,
        review: 'accepted',
        lifecycle: 'current',
        verification: { state: 'unchecked' },
        origin: 'user',
        createdRevision: 1,
      } as unknown as CharterItem],
    })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    const tree = mount(src, draft)
    const context = tree.root.findAll(node => node.type === 'button' && textOf(node).includes('nav.diagnostics'))[0]
    if (context === undefined) throw new Error('no context navigation item')
    act(() => context.props.onClick())
    const pre = tree.root.findAll(node => node.type === 'pre')[0]
    expect(pre).toBeDefined()
    expect(textOf(pre!)).toContain('"objective"')
    expect(textOf(pre!)).toContain('\n  "invariants"')
    expect(textOf(pre!)).toContain('"Keep the public API stable"')
  })
})

describe('dependency graph pane surface', () => {
  function graphDeliverable(id: string, order: number, progress: string, requires?: readonly string[]): CharterItem {
    return {
      id, kind: 'deliverable', text: `Task ${id}`, review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order, createdRevision: 1, progress,
      ...(requires === undefined ? {} : { requires: [...requires] }),
    } as unknown as CharterItem
  }

  function mountGraph(): ReactTestRenderer {
    const initial = view({
      revision: 1,
      items: [
        graphDeliverable('a', 0, 'done'),
        graphDeliverable('b', 1, 'in-progress', ['a']),
      ],
    })
    const src = source(initial)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.setSection('deliverables')
    return mount(src, draft)
  }

  it('renders the graph and the semantic list together, and can hide only the graph', () => {
    const tree = mountGraph()
    expect(textOf(tree.root)).toContain('deps.graphTitle')
    expect(textOf(tree.root)).toContain('deps.executionPath')
    expect(tree.root.findAll(node => node.props['id'] === 'charter-dependency-list')).toHaveLength(1)
    expect(tree.root.findAll(node => node.props['aria-label'] === 'deps.graphAria').length).toBeGreaterThan(0)
    expect(tree.root.findAll(node => node.type === 'details')[0]).toBeDefined()
    expect(textOf(tree.root)).toContain('deps.laneExecution')
    expect(tree.root.findAll(node => String(node.props.className ?? '').includes('charter-graph__arrow')).length).toBeGreaterThan(0)
    const edgeHits = tree.root.findAll(node => String(node.props.className ?? '') === 'charter-graph__edgehit')
    expect(edgeHits).toHaveLength(1)
    expect(Number.parseFloat(String(edgeHits[0]!.props.style.width))).toBeGreaterThan(44)
  })

  it('expands the windowed dependency list before locating a graph node', () => {
    const items = Array.from({ length: 60 }, (_, index) => graphDeliverable(
      `item-${index}`,
      index,
      index === 59 ? 'in-progress' : 'not-started',
      index === 0 ? [] : [`item-${index - 1}`],
    ))
    const src = source(view({ revision: 1, items }))
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.setSection('deliverables')
    const tree = mount(src, draft)
    expect(tree.root.findAll(node => node.props['data-dependency-id'] === 'item-59')).toHaveLength(0)

    const graphNode = tree.root.findAll(node => node.props['data-graph-key'] === 'item-59')[0]
    expect(graphNode).toBeDefined()
    act(() => { graphNode!.props.onClick() })
    act(() => { button(tree, 'deps.locateInList').props.onClick() })
    expect(tree.root.findAll(node => node.props['data-dependency-id'] === 'item-59')).toHaveLength(1)
  })

  it('stages the same requires op from the graph inspector and the list select', () => {
    const items = [
      graphDeliverable('a', 0, 'not-started'),
      graphDeliverable('b', 1, 'not-started', ['a']),
      graphDeliverable('c', 2, 'not-started'),
    ]
    const initial = view({ revision: 1, items })
    const graphSource = source(initial)
    const graphDraft = new CharterDraft(sessionId, () => graphSource)
    graphDraft.bindLifecycle(lifecycle)
    graphDraft.setSection('deliverables')
    const graphTree = mount(graphSource, graphDraft)

    const graphNode = graphTree.root.findAll(node => node.props['data-graph-key'] === 'b')[0]
    expect(graphNode).toBeDefined()
    act(() => { graphNode!.props.onClick() })
    const graphSelect = graphTree.root.findAll(node =>
      node.type === 'select' && node.props['aria-label'] === 'deps.addRequires')[0]
    expect(graphSelect).toBeDefined()
    act(() => {
      graphSelect!.props.onChange({ target: { value: 'c' }, currentTarget: { value: '' } })
    })
    const graphOps = graphDraft.getSnapshot().ops
    expect(graphOps).toHaveLength(1)
    expect(graphOps[0]).toMatchObject({ type: 'deliverable.requires', itemId: 'b', requires: ['a', 'c'] })

    const listSource = source(initial)
    const listDraft = new CharterDraft(sessionId, () => listSource)
    listDraft.bindLifecycle(lifecycle)
    listDraft.setSection('deliverables')
    const listTree = mount(listSource, listDraft)
    const bRow = listTree.root.findAll(node => node.props['data-dependency-id'] === 'b')[0]
    const editButtons = bRow!.findAll(node => node.type === 'button' && textOf(node) === 'deps.editRequires')
    expect(editButtons).toHaveLength(1)
    act(() => { editButtons[0]!.props.onClick() })
    const checkboxes = bRow!.findAll(node => node.type === 'input' && node.props.type === 'checkbox')
    const unchecked = checkboxes.find(node => node.props.checked === false)
    expect(unchecked).toBeDefined()
    act(() => { unchecked!.props.onChange({ target: { checked: true } }) })
    expect(listDraft.getSnapshot().ops).toEqual(graphOps)
  })

  it('uses the isolated-specific explanation when the graph is hidden for many unlinked rows', () => {
    const items = Array.from({ length: 21 }, (_, index) => graphDeliverable(`iso-${index}`, index, 'not-started'))
    const src = source(view({ revision: 1, items }))
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.setSection('deliverables')
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('deps.graphIsolatedTooMany')
    expect(textOf(tree.root)).not.toContain('deps.graphTooDense')
  })

  it('marks proposal rows as focusable for graph-to-proposal navigation', () => {
    const pending = {
      id: 'pending-a', kind: 'deliverable', text: 'Pending A', review: 'pending', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order: 0, createdRevision: 1, progress: 'not-started',
    } as unknown as CharterItem
    const initial = view({ revision: 1, items: [pending] })
    const src = source(initial)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.setSection('history')
    const tree = mount(src, draft)
    const row = tree.root.findAll(node => node.props['data-proposal-id'] === 'pending-a')[0]
    expect(row?.props.tabIndex).toBe(-1)
  })

  it('shows an isolated node and an empty hint when no dependency edge exists', () => {
    const isolated = view({ revision: 1, items: [graphDeliverable('a', 0, 'done')] })
    const src = source(isolated)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.setSection('deliverables')
    const tree = mount(src, draft)
    expect(textOf(tree.root)).toContain('deps.graphTitle')
    expect(textOf(tree.root)).toContain('deps.graphEmpty')
  })
})

describe('§6.5 dependency conflict confirmation', () => {
  function countingSource(initial: CharterView, onEdit: () => void): CharterSessionSource {
    const base = source(initial) as unknown as Record<string, unknown>
    return { ...base, edit: async () => { onEdit(); return { ok: true, revision: 1 } } } as unknown as CharterSessionSource
  }

  function deliverable(id: string, order: number, progress: string, requires?: readonly string[]): CharterItem {
    return {
      id, kind: 'deliverable', text: id, review: 'accepted', lifecycle: 'current',
      verification: { state: 'unchecked' }, origin: 'user', order, createdRevision: 1, progress,
      ...(requires === undefined ? {} : { requires: [...requires] }),
    } as unknown as CharterItem
  }

  function mountWithStagedConflict(onEdit: () => void): ReactTestRenderer {
    const ready = view({ revision: 0, items: [deliverable('item-a', 0, 'not-started')] })
    const src = countingSource(ready, onEdit)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, {
      type: 'item.add',
      item: { clientRef: 'b', kind: 'deliverable', text: 'Release', order: 1, progress: 'in-progress', requires: ['item-a'] },
    })
    return mount(src, draft)
  }

  it('needs an explicit second click before applying a batch that introduces a conflict', async () => {
    let edits = 0
    const tree = mountWithStagedConflict(() => { edits += 1 })
    // The Change Set panel names the affected deliverable before Apply is offered.
    expect(textOf(tree.root)).toContain('changeset.conflicts')
    expect(textOf(tree.root)).toContain('changeset.conflictAdded')

    const apply = button(tree, 'footer.apply')
    expect(apply.props.disabled).toBe(false)
    await act(async () => { apply.props.onClick() })
    expect(edits).toBe(0)
    expect(textOf(tree.root)).toContain('changeset.conflictConfirmHint')

    const confirm = button(tree, 'footer.applyConfirmConflicts')
    await act(async () => { confirm.props.onClick() })
    expect(edits).toBe(1)
  })

  it('applies in one click when the batch introduces no conflict', async () => {
    let edits = 0
    const ready = view({ revision: 0, items: [deliverable('item-a', 0, 'done')] })
    const src = countingSource(ready, () => { edits += 1 })
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, {
      type: 'item.add',
      item: { clientRef: 'b', kind: 'deliverable', text: 'Release', order: 1, progress: 'not-started', requires: ['item-a'] },
    })
    const tree = mount(src, draft)
    expect(textOf(tree.root)).not.toContain('changeset.conflicts')
    await act(async () => { button(tree, 'footer.apply').props.onClick() })
    expect(edits).toBe(1)
  })

  it('drops the confirmation when the baseline is rebased', async () => {
    let edits = 0
    const ready = view({ revision: 0, items: [deliverable('item-a', 0, 'not-started')] })
    const src = countingSource(ready, () => { edits += 1 })
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, {
      type: 'item.add',
      item: { clientRef: 'b', kind: 'deliverable', text: 'Release', order: 1, progress: 'in-progress', requires: ['item-a'] },
    })
    const tree = mount(src, draft)
    await act(async () => { button(tree, 'footer.apply').props.onClick() })
    expect(textOf(tree.root)).toContain('footer.applyConfirmConflicts')

    act(() => { draft.rebase(view({ revision: 2, items: ready.items })) })
    expect(textOf(tree.root)).not.toContain('footer.applyConfirmConflicts')
    expect(edits).toBe(0)
  })

  it('drops the confirmation when the staged batch changes', async () => {
    let edits = 0
    const ready = view({ revision: 0, items: [deliverable('item-a', 0, 'not-started')] })
    const src = countingSource(ready, () => { edits += 1 })
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, {
      type: 'item.add',
      item: { clientRef: 'b', kind: 'deliverable', text: 'Release', order: 1, progress: 'in-progress', requires: ['item-a'] },
    })
    const tree = mount(src, draft)
    await act(async () => { button(tree, 'footer.apply').props.onClick() })
    expect(textOf(tree.root)).toContain('footer.applyConfirmConflicts')
    // Unstage everything: the confirmed state must not survive a changed batch.
    act(() => { draft.discardStaged() })
    expect(textOf(tree.root)).not.toContain('footer.applyConfirmConflicts')
    expect(edits).toBe(0)
  })
})

describe('0.4.3 reviewable fact proposals and relation diagnostics', () => {
  it('surfaces pending decision and environment facts in Review Center and counts them in the tab badge', () => {
    const decision = {
      id: 'fact-dec-1',
      kind: 'decision',
      text: 'Use strict wire schemas',
      review: 'pending',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'agent',
      order: 0,
      createdRevision: 1,
      proposalBatchId: 'batch-agent-1',
    } as unknown as CharterItem
    const environment = {
      id: 'fact-env-1',
      kind: 'environment',
      text: 'Node 22.23.1',
      review: 'pending',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'agent',
      order: 1,
      createdRevision: 1,
      proposalBatchId: 'batch-agent-1',
    } as unknown as CharterItem
    const initial = view({
      revision: 1,
      items: [decision, environment],
      proposalBatches: [{
        id: 'batch-agent-1',
        source: { kind: 'agent-tool', toolCallId: 'call-1', at: 1 },
        capturedAtRevision: 1,
        candidates: [
          { kind: 'item', id: 'fact-dec-1' },
          { kind: 'item', id: 'fact-env-1' },
        ],
      }],
    })
    const src = source(initial)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.setSection('history')
    const tree = mount(src, draft)

    const tabCount = tree.root.findAll(node => node.props.className === 'charter-tabs__count')
    expect(tabCount.some(node => textOf(node) === '2')).toBe(true)
    const rows = tree.root.findAll(node => typeof node.props['data-proposal-id'] === 'string')
    expect(rows.map(node => node.props['data-proposal-id'])).toEqual(['fact-dec-1', 'fact-env-1'])
    const rendered = textOf(tree.root)
    expect(rendered).toContain('Use strict wire schemas')
    expect(rendered).toContain('Node 22.23.1')
    expect(rendered).toContain('kinds.decision')
    expect(rendered).toContain('kinds.environment')
  })

  it('shows affected-relation hints in ChangeSetPanel with display keys and clears them once retargeted in the same batch', () => {
    const d1 = {
      id: 'item-build',
      kind: 'deliverable',
      text: 'Build artifact',
      review: 'accepted',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'user',
      order: 0,
      createdRevision: 1,
      progress: 'done',
    } as unknown as CharterItem
    const d2 = {
      id: 'item-publish',
      kind: 'deliverable',
      text: 'Publish release',
      review: 'accepted',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'user',
      order: 1,
      createdRevision: 1,
      progress: 'not-started',
      requires: ['item-build'],
    } as unknown as CharterItem
    const ready = view({ revision: 1, items: [d1, d2] })
    const src = source(ready)
    const draft = new CharterDraft(sessionId, () => src)
    draft.bindLifecycle(lifecycle)
    draft.stage(ready, { type: 'item.archive', itemId: 'item-build' })
    const tree = mount(src, draft)

    const panel = tree.root.find(node => node.props.id === 'charter-changeset')
    const beforeClear = textOf(panel)
    expect(beforeClear).toContain('changeset.affected')
    expect(beforeClear).toContain('changeset.affectedDependent')
    expect(beforeClear).toContain('D1')
    expect(beforeClear).not.toContain('item-build')

    // Clearing D2's accepted dependency in the same Change Set resolves the hint.
    act(() => {
      draft.stage(ready, { type: 'deliverable.requires', itemId: 'item-publish', requires: [] })
    })
    const afterClear = textOf(tree.root.find(node => node.props.id === 'charter-changeset'))
    expect(afterClear).not.toContain('changeset.affectedDependent')
  })

  it('renders relationCoverage inside .charter-execution__meta when deliverables exist and omits it when empty', async () => {
    const withDeliverables = source(view({ revision: 1, items: [] })) as unknown as Record<string, unknown>
    withDeliverables.executionDiagnostics = async () => ({
      ok: true,
      stall: { revision: 1, lastProgressRevision: 1, signals: [], pendingBacklog: { count: 0, oldestCreatedRevision: null, overdue: false } },
      readyQueueIds: [],
      unprojectedDecisions: 0,
      relationCoverage: { connected: 2, isolated: 1, ratio: 2 / 3 },
      readinessEnabled: false,
      historyScan: { enabled: true, modelAvailable: true },
    })
    const draftA = new CharterDraft(sessionId, () => withDeliverables as unknown as CharterSessionSource)
    draftA.bindLifecycle(lifecycle)
    draftA.setSection('diagnostics')
    const treeA = mount(withDeliverables as unknown as CharterSessionSource, draftA)
    await act(async () => { await Promise.resolve() })
    const meta = treeA.root.findAll(node => node.props.className === 'charter-execution__meta')
    expect(meta).toHaveLength(1)
    expect(textOf(meta[0]!)).toContain('diagnostics.relationCoverage')

    const emptyDeliverables = source(view({ revision: 1, items: [] })) as unknown as Record<string, unknown>
    emptyDeliverables.executionDiagnostics = async () => ({
      ok: true,
      stall: { revision: 1, lastProgressRevision: 1, signals: [], pendingBacklog: { count: 0, oldestCreatedRevision: null, overdue: false } },
      readyQueueIds: [],
      unprojectedDecisions: 0,
      relationCoverage: { connected: 0, isolated: 0, ratio: 1 },
      readinessEnabled: false,
      historyScan: { enabled: true, modelAvailable: true },
    })
    const draftB = new CharterDraft(sessionId, () => emptyDeliverables as unknown as CharterSessionSource)
    draftB.bindLifecycle(lifecycle)
    draftB.setSection('diagnostics')
    const treeB = mount(emptyDeliverables as unknown as CharterSessionSource, draftB)
    await act(async () => { await Promise.resolve() })
    expect(textOf(treeB.root)).not.toContain('diagnostics.relationCoverage')
  })
})
