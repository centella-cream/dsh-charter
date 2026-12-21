import { describe, expect, it } from 'vitest'
import {
  CHARTER_RECORD_SCHEMA_VERSION,
  charterRecordSchema,
  charterRecordV2Schema,
  charterItemSchema,
  type CharterRecord,
} from '../../src/core/schemas.js'
import {
  assertRecordConsistency,
  createEmptyRecord,
  migrateRecordV2ToV3,
  commitRecord,
  requestDigestOf,
} from '../../src/core/record.js'
import { applyOps } from '../../src/core/commands.js'
import { buildSnapshotUnchecked, renderCharterPrompt } from '../../src/core/render.js'
import { DEFAULT_CHARTER_LIMITS, type CharterLimits } from '../../src/core/limits.js'
import { stallReport, pendingBacklogOverdue } from '../../src/core/stall.js'
import { assertEditAuthorized } from '../../src/core/authorization.js'
import { readyQueue } from '../../src/core/dependencies.js'
import { forkRecord } from '../../src/core/fork.js'
import { normalizeEditRequest } from '../../src/core/normalize.js'
import { relationCoverage, affectedRelations } from '../../src/core/dependencies.js'

const LIMITS: CharterLimits = DEFAULT_CHARTER_LIMITS

function seedRecord(): CharterRecord {
  let record = createEmptyRecord({ createdAt: 1 }, LIMITS)
  const request = normalizeEditRequest({
    sessionId: 's',
    mutationId: 'seed',
    baseRevision: 0,
    ops: [
      { type: 'objective.initialize', text: 'Ship the release' },
      { type: 'item.add', item: { clientRef: 'inv-1', kind: 'invariant', text: 'Never force-push main', order: 0 } },
      { type: 'item.add', item: { clientRef: 'del-1', kind: 'deliverable', text: 'Publish the artifact', order: 1, progress: 'not-started' } },
    ],
  })
  record = commitRecord({
    record,
    request,
    requestDigest: requestDigestOf(request, record.identity, { kind: 'owner' }),
    ids: { 'inv-1': 'item-inv-1', 'del-1': 'item-del-1' },
    actor: { kind: 'owner' },
    at: 1,
    limits: LIMITS,
  })
  return record
}

describe('record schema v3 / v4', () => {
  it('stamps new records as v4 and strict-parses them', () => {
    const record = createEmptyRecord({ createdAt: 1 }, LIMITS)
    expect(record.recordSchemaVersion).toBe(4)
    expect(CHARTER_RECORD_SCHEMA_VERSION).toBe(4)
    expect(charterRecordSchema.safeParse(record).success).toBe(true)
  })

  it('migrates a v2 record with a pure version re-stamp (bytes and digests unchanged)', () => {
    const v4 = seedRecord()
    // Strip the v3/v4-only fields to obtain a semantically identical v2 record.
    const { deltaWatermarkSeq: _w, deltaScanReceipts: _r, progressProposals: _p, ...v2Shape } = v4
    const v2 = { ...v2Shape, recordSchemaVersion: 2 as const }
    expect(charterRecordV2Schema.safeParse(v2).success).toBe(true)
    const projected = migrateRecordV2ToV3(v2 as never)
    expect(projected.recordSchemaVersion).toBe(3)
    expect(projected.current.promptText).toBe(v2.current.promptText)
    expect(projected.current.stateDigest).toBe(v2.current.stateDigest)
    expect(charterRecordSchema.safeParse({ ...projected, recordSchemaVersion: 4 }).success).toBe(true)
  })

  it('refuses v3-only shapes as v2 (the 0.3.x future-schema fence input)', () => {
    const v3 = seedRecord()
    const withDecision: CharterRecord = {
      ...v3,
      current: {
        ...v3.current,
        items: [...v3.current.items, {
          id: 'item-decision-1',
          kind: 'decision' as const,
          text: 'We chose PostgreSQL over MySQL',
          review: 'accepted' as const,
          lifecycle: 'current' as const,
          verification: { state: 'unchecked' as const },
          origin: 'user' as const,
          order: 2,
          createdRevision: 1,
        }],
      },
    }
    expect(charterRecordV2Schema.safeParse(withDecision).success).toBe(false)
    expect(charterRecordSchema.safeParse(withDecision).success).toBe(true)
    // A legitimately committed decision record passes the semantic validator:
    // the commit path below (see 'adds execution-memory facts') runs
    // assertRecordConsistency inside commitRecord.
  })

  it('keeps a future v4 record out of every known schema', () => {
    const v3 = seedRecord()
    const future = { ...v3, recordSchemaVersion: CHARTER_RECORD_SCHEMA_VERSION + 1 }
    expect(charterRecordSchema.safeParse(future).success).toBe(false)
    expect(charterRecordV2Schema.safeParse(future).success).toBe(false)
  })
})

describe('decision / environment items', () => {
  it('adds execution-memory facts as accepted standing items and renders them', () => {
    let record = seedRecord()
    const request = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'facts',
      baseRevision: record.current.revision,
      ops: [
        { type: 'item.add', item: { clientRef: 'dec-1', kind: 'decision', text: 'Use the 0.4.0 schema', order: 2 } },
        { type: 'item.add', item: { clientRef: 'env-1', kind: 'environment', text: 'Node 22 is the runtime', order: 3 } },
      ],
    })
    record = commitRecord({
      record,
      request,
      requestDigest: requestDigestOf(request, record.identity, { kind: 'owner' }),
      ids: { 'dec-1': 'item-dec-1', 'env-1': 'item-env-1' },
      actor: { kind: 'owner' },
      at: 2,
      limits: LIMITS,
    })
    const kinds = record.current.items.map(item => item.kind)
    expect(kinds).toContain('decision')
    expect(kinds).toContain('environment')
    const prompt = record.current.promptText
    expect(prompt).toContain('"decisions":')
    expect(prompt).toContain('Use the 0.4.0 schema')
    // environment never enters the prompt (E0 Q1).
    expect(prompt).not.toContain('Node 22 is the runtime')
  })

  it('renders byte-identical prompts when no decisions exist', () => {
    const record = seedRecord()
    const legacyShape = renderCharterPrompt(record.current.objective, record.current.items)
    expect(record.current.promptText).toBe(legacyShape)
    expect(record.current.promptText).not.toContain('"decisions"')
  })

  it('caps projected decisions at 16 and keeps facts out of the dependency graph', () => {
    const decisions = Array.from({ length: 18 }, (_, index) => ({
      id: `item-dec-${index}`,
      kind: 'decision' as const,
      text: `Decision ${index}`,
      review: 'accepted' as const,
      lifecycle: 'current' as const,
      verification: { state: 'unchecked' as const },
      origin: 'user' as const,
      order: index,
      createdRevision: 1,
    }))
    const rendered = renderCharterPrompt(undefined, [...decisions])
    expect(rendered.match(/Decision \d+/g)).toHaveLength(16)
    expect(() => charterItemSchema.parse({
      kind: 'decision',
      id: 'x',
      text: 't',
      review: 'accepted',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'user',
      order: 0,
      createdRevision: 1,
      requires: ['y'],
    })).toThrow()
  })

  it('forks facts and resets the delta watermark (E0 Q9)', () => {
    let record = seedRecord()
    record = { ...record, deltaWatermarkSeq: 12, deltaScanReceipts: [{ at: 1, throughSeq: 12, deposited: 0, deduped: 0, empty: true }] }
    const ids = { 'item-inv-1': 'child-inv', 'item-del-1': 'child-del' }
    const child = forkRecord({
      parentSessionId: 'parent',
      parent: record,
      childIdentity: { createdAt: 2, parentSession: 'parent' },
      ids,
      mutationId: 'fork-1',
      at: 3,
      limits: LIMITS,
    })
    expect(child.deltaWatermarkSeq).toBeUndefined()
    expect(child.deltaScanReceipts).toBeUndefined()
    // Facts fork with the charter and keep their kind.
    expect(child.current.items.map(item => item.kind)).toEqual(expect.arrayContaining(['invariant', 'deliverable']))
  })
})

describe('progress proposals (E0 Q3)', () => {
  it('proposes, accepts and rejects progress through pending proposals only', () => {
    let record = seedRecord()
    const propose = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'pp-1',
      baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.progressPropose', itemId: 'item-del-1', progress: 'in-progress', clientRef: 'pp-1' }],
    })
    record = commitRecord({
      record, request: propose,
      requestDigest: requestDigestOf(propose, record.identity, { kind: 'agent-tool' }),
      ids: { 'pp-1': 'pp-1' },
      actor: { kind: 'agent-tool', id: 'tool' },
      at: 2,
      limits: LIMITS,
    })
    expect(record.progressProposals).toHaveLength(1)
    expect(record.progressProposals?.[0]).toMatchObject({ review: 'pending', progress: 'in-progress' })
    // The proposal itself does not move progress.
    expect(record.current.items.find(item => item.id === 'item-del-1')?.kind === 'deliverable'
      ? (record.current.items.find(item => item.id === 'item-del-1') as { progress: string }).progress
      : undefined).toBe('not-started')

    const accept = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'pp-2',
      baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.progressAccept', proposalId: 'pp-1' }],
    })
    record = commitRecord({
      record, request: accept,
      requestDigest: requestDigestOf(accept, record.identity, { kind: 'owner' }),
      ids: {},
      actor: { kind: 'owner' },
      at: 3,
      limits: LIMITS,
    })
    expect((record.current.items.find(item => item.id === 'item-del-1') as { progress: string }).progress).toBe('in-progress')
    expect(record.progressProposals?.[0]).toMatchObject({ review: 'accepted' })
  })

  it('cascades pending progress proposals to rejected when the item is purged', () => {
    let record = seedRecord()
    // Propose while the deliverable is active...
    const propose = normalizeEditRequest({
      sessionId: 's', mutationId: 'pp-3', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.progressPropose', itemId: 'item-del-1', progress: 'blocked', clientRef: 'pp-3' }],
    })
    record = commitRecord({ record, request: propose, requestDigest: requestDigestOf(propose, record.identity, { kind: 'agent-tool' }), ids: { 'pp-3': 'pp-3' }, actor: { kind: 'agent-tool' }, at: 2, limits: LIMITS })
    // ...then archive and purge it; the pending proposal must resolve terminally.
    const archive = normalizeEditRequest({
      sessionId: 's', mutationId: 'arch', baseRevision: record.current.revision,
      ops: [{ type: 'item.archive', itemId: 'item-del-1' }],
    })
    record = commitRecord({ record, request: archive, requestDigest: requestDigestOf(archive, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 3, limits: LIMITS })
    const purge = normalizeEditRequest({
      sessionId: 's', mutationId: 'purge', baseRevision: record.current.revision,
      ops: [{ type: 'item.purge', itemId: 'item-del-1', confirmed: true }],
    })
    record = commitRecord({ record, request: purge, requestDigest: requestDigestOf(purge, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 4, limits: LIMITS })
    expect(record.progressProposals?.[0]).toMatchObject({ review: 'rejected' })
    expect(() => assertRecordConsistency(record, LIMITS)).not.toThrow()
  })
})

describe('pending relation proposals (E0 Q13)', () => {
  it('proposes requires on an accepted deliverable and resolves them atomically', () => {
    let record = seedRecord()
    const addSecond = normalizeEditRequest({
      sessionId: 's', mutationId: 'del-2', baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'del-2', kind: 'deliverable', text: 'Write the notes', order: 2, progress: 'not-started' } }],
    })
    record = commitRecord({ record, request: addSecond, requestDigest: requestDigestOf(addSecond, record.identity, { kind: 'owner' }), ids: { 'del-2': 'item-del-2' }, actor: { kind: 'owner' }, at: 2, limits: LIMITS })

    const propose = normalizeEditRequest({
      sessionId: 's', mutationId: 'rel-1', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.proposeRequires', itemId: 'item-del-2', requires: ['item-del-1'] }],
    })
    record = commitRecord({ record, request: propose, requestDigest: requestDigestOf(propose, record.identity, { kind: 'agent-tool' }), ids: {}, actor: { kind: 'agent-tool' }, at: 3, limits: LIMITS })
    const pending = record.current.items.find(item => item.id === 'item-del-2')
    const pendingDel = pending?.kind === 'deliverable' ? pending : undefined
    expect(pendingDel?.proposedRequires).toEqual(['item-del-1'])
    expect(pendingDel?.requires).toBeUndefined()

    const resolve = normalizeEditRequest({
      sessionId: 's', mutationId: 'rel-2', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.requiresResolve', itemId: 'item-del-2', accept: true }],
    })
    record = commitRecord({ record, request: resolve, requestDigest: requestDigestOf(resolve, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 4, limits: LIMITS })
    const resolved = record.current.items.find(item => item.id === 'item-del-2')
    const resolvedDel = resolved?.kind === 'deliverable' ? resolved : undefined
    expect(resolvedDel?.requires).toEqual(['item-del-1'])
    expect(resolvedDel?.proposedRequires).toBeUndefined()
    // The accepted edge enters the projection.
    expect(readyQueue(record.current.items)).toHaveLength(1)
  })

  it('rejects dangling or self-referential relation proposals', () => {
    const record = seedRecord()
    expect(() => applyOps({
      snapshot: record.current,
      ops: [{ type: 'deliverable.proposeRequires', itemId: 'item-del-1', requires: ['item-missing'] }],
      ids: {}, nextRevision: record.current.revision + 1, limits: LIMITS,
    })).toThrow(/non-deliverable proposed prerequisite|dangling|missing/)
    expect(() => applyOps({
      snapshot: record.current,
      ops: [{ type: 'deliverable.proposeRequires', itemId: 'item-del-1', requires: ['item-del-1'] }],
      ids: {}, nextRevision: record.current.revision + 1, limits: LIMITS,
    })).toThrow(/cannot require itself/)
  })

  it('clears a pending relation proposal on rejection', () => {
    let record = seedRecord()
    // Invariant endpoints are illegal: propose between deliverables instead (see below).
    const addSecond = normalizeEditRequest({
      sessionId: 's', mutationId: 'del-3', baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'del-3', kind: 'deliverable', text: 'Retire the old flow', order: 2, progress: 'not-started' } }],
    })
    record = commitRecord({ record, request: addSecond, requestDigest: requestDigestOf(addSecond, record.identity, { kind: 'owner' }), ids: { 'del-3': 'item-del-3' }, actor: { kind: 'owner' }, at: 2, limits: LIMITS })
    const proposeEdge = normalizeEditRequest({
      sessionId: 's', mutationId: 'rel-r2', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.proposeRequires', itemId: 'item-del-1', requires: ['item-del-3'] }],
    })
    record = commitRecord({ record, request: proposeEdge, requestDigest: requestDigestOf(proposeEdge, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 3, limits: LIMITS })
    const reject = normalizeEditRequest({
      sessionId: 's', mutationId: 'rel-r3', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.requiresResolve', itemId: 'item-del-1', accept: false }],
    })
    record = commitRecord({ record, request: reject, requestDigest: requestDigestOf(reject, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 4, limits: LIMITS })
    const cleared = record.current.items.find(item => item.id === 'item-del-1')
    const clearedDel = cleared?.kind === 'deliverable' ? cleared : undefined
    expect(clearedDel?.proposedRequires).toBeUndefined()
  })

  it('rejects invariant endpoints for relation proposals', () => {
    const record = seedRecord()
    expect(() => applyOps({
      snapshot: record.current,
      ops: [{ type: 'deliverable.proposeRequires', itemId: 'item-del-1', requires: ['item-inv-1'] }],
      ids: {}, nextRevision: record.current.revision + 1, limits: LIMITS,
    })).toThrow(/non-deliverable proposed prerequisite/)
  })
})

describe('authorization (E0 §1)', () => {
  const proposeOp = { type: 'deliverable.progressPropose', itemId: 'i', progress: 'done', clientRef: 'c' } as const
  it('allows host deposits only for pending proposal ops', () => {
    expect(() => assertEditAuthorized({ kind: 'host' }, [{ type: 'item.propose', item: { clientRef: 'c', kind: 'invariant', text: 't', order: 0 } }])).not.toThrow()
    expect(() => assertEditAuthorized({ kind: 'host' }, [proposeOp])).not.toThrow()
    expect(() => assertEditAuthorized({ kind: 'host' }, [{ type: 'item.add', item: { clientRef: 'c', kind: 'invariant', text: 't', order: 0 } }])).toThrow(/pending-proposal deposits/)
    expect(() => assertEditAuthorized({ kind: 'host' }, [{ type: 'deliverable.progress', itemId: 'i', progress: 'done' }])).toThrow()
  })
  it('extends agent-tool to progress and relation proposals only', () => {
    expect(() => assertEditAuthorized({ kind: 'agent-tool' }, [proposeOp])).not.toThrow()
    expect(() => assertEditAuthorized({ kind: 'agent-tool' }, [{ type: 'deliverable.proposeRequires', itemId: 'i', requires: ['j'] }])).not.toThrow()
    expect(() => assertEditAuthorized({ kind: 'agent-tool' }, [{ type: 'deliverable.progress', itemId: 'i', progress: 'done' }])).toThrow(/pending proposals/)
  })
})

describe('stall detection (E1)', () => {
  function depositRevision(record: CharterRecord, mutationId: string): CharterRecord {
    const request = normalizeEditRequest({
      sessionId: 's', mutationId, baseRevision: record.current.revision,
      ops: [{ type: 'item.propose', item: { clientRef: mutationId, kind: 'invariant', text: `Deposit ${mutationId}`, order: 9 } }],
    })
    return commitRecord({
      record, request,
      requestDigest: requestDigestOf(request, record.identity, { kind: 'host' }),
      ids: { [mutationId]: `item-${mutationId}` },
      actor: { kind: 'host' },
      at: 99,
      limits: LIMITS,
      proposalSource: { kind: 'compaction-summary', summarySeq: 7, at: 99 },
    })
  }

  it('does not count automatic deposits as progress (E0 Q5)', () => {
    let record = seedRecord()
    for (let index = 0; index < 10; index += 1) {
      record = depositRevision(record, `d${index}`)
    }
    const report = stallReport(record)
    // Deposits advanced the revision 10 times; the stall clock did not move.
    expect(record.current.revision).toBe(11)
    expect(report.lastProgressRevision).toBe(1)
    expect(report.signals.some(signal => signal.kind === 'no-progress')).toBe(true)
    expect(pendingBacklogOverdue(stallReport(record), { revisionThreshold: 4 })).toBe(true)
  })

  it('stays quiet while real progress keeps flowing', () => {
    let record = seedRecord()
    for (let index = 0; index < 10; index += 1) {
      const request = normalizeEditRequest({
        sessionId: 's', mutationId: `p${index}`, baseRevision: record.current.revision,
        ops: [{ type: 'deliverable.progress', itemId: 'item-del-1', progress: index % 2 === 0 ? 'in-progress' : 'not-started' }],
      })
      record = commitRecord({ record, request, requestDigest: requestDigestOf(request, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 5 + index, limits: LIMITS })
    }
    const report = stallReport(record)
    expect(report.signals).toHaveLength(0)
    expect(report.lastProgressRevision).toBe(record.current.revision)
  })

  it('reports an empty ready queue as unstuck and surfaces backlog metadata', () => {
    const report = stallReport(seedRecord())
    expect(report.pendingBacklog.count).toBe(0)
    expect(report.pendingBacklog.oldestCreatedRevision).toBeUndefined()
    expect(report.signals.some(signal => signal.kind === 'ready-queue-stuck')).toBe(false)
  })

  it('guards the threshold configuration', () => {
    expect(() => stallReport(seedRecord(), { revisionThreshold: 0 })).toThrow(/positive integer/)
  })
})

describe('delta scan receipts (E0 Q9 shape)', () => {
  it('accepts a bounded receipt set on the v3 record', () => {
    const record: CharterRecord = {
      ...seedRecord(),
      deltaWatermarkSeq: 4,
      deltaScanReceipts: [
        { at: 1, throughSeq: 4, deposited: 2, deduped: 1, empty: false },
        { at: 2, throughSeq: 4, deposited: 0, deduped: 0, empty: true, reason: 'no new summaries' },
      ],
    }
    expect(charterRecordSchema.safeParse(record).success).toBe(true)
    expect(charterRecordSchema.safeParse({ ...record, deltaScanReceipts: Array.from({ length: 9 }, (_, i) => ({ at: i, throughSeq: i, deposited: 0, deduped: 0, empty: true })) }).success).toBe(false)
    expect(charterRecordSchema.safeParse({ ...record, deltaWatermarkSeq: -1 }).success).toBe(false)
  })
})

describe('0.4.0 review-fix contracts', () => {
  it('strips dangling proposed references when an endpoint leaves the lifecycle (P1-6)', () => {
    let record = seedRecord()
    const addSecond = normalizeEditRequest({
      sessionId: 's', mutationId: 'p1-6', baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'd9', kind: 'deliverable', text: 'Dependent work', order: 2, progress: 'not-started' } }],
    })
    record = commitRecord({ record, request: addSecond, requestDigest: requestDigestOf(addSecond, record.identity, { kind: 'owner' }), ids: { 'd9': 'item-d9' }, actor: { kind: 'owner' }, at: 2, limits: LIMITS })
    const propose = normalizeEditRequest({
      sessionId: 's', mutationId: 'p1-6b', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.proposeRequires', itemId: 'item-d9', requires: ['item-del-1'] }],
    })
    record = commitRecord({ record, request: propose, requestDigest: requestDigestOf(propose, record.identity, { kind: 'agent-tool' }), ids: {}, actor: { kind: 'agent-tool' }, at: 3, limits: LIMITS })
    // The dependent d9 carries a pending relation onto del-1; archiving the
    // prerequisite must cascade-strip it (P1-6 escape hatch).
    const archive = normalizeEditRequest({
      sessionId: 's', mutationId: 'p1-6c', baseRevision: record.current.revision,
      ops: [{ type: 'item.archive', itemId: 'item-del-1' }],
    })
    record = commitRecord({ record, request: archive, requestDigest: requestDigestOf(archive, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 5, limits: LIMITS })
    expect(() => assertRecordConsistency(record, LIMITS)).not.toThrow()
    expect(record.current.items.every(item =>
      item.kind !== 'deliverable' || item.proposedRequires === undefined || item.proposedRequires.length === 0)).toBe(true)
  })

  it('never accepts inferred markers inside a v2 record (fence integrity)', () => {
    const v3 = seedRecord()
    const withInferred: CharterRecord = {
      ...v3,
      current: buildSnapshotUnchecked(
        v3.current.revision,
        v3.current.objective,
        v3.current.items.map(item =>
          item.kind === 'invariant' ? { ...item, inferred: true as const } : item),
      ),
    }
    expect(charterRecordSchema.safeParse(withInferred).success).toBe(true)
    expect(charterRecordV2Schema.safeParse(withInferred).success).toBe(false)
  })

  it('keeps agent progress proposals out of the stall clock (P2)', () => {
    let record = seedRecord()
    const propose = normalizeEditRequest({
      sessionId: 's', mutationId: 'stall-pp', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.progressPropose', itemId: 'item-del-1', progress: 'in-progress', clientRef: 'sp-1' }],
    })
    record = commitRecord({ record, request: propose, requestDigest: requestDigestOf(propose, record.identity, { kind: 'agent-tool' }), ids: { 'sp-1': 'sp-1' }, actor: { kind: 'agent-tool' }, at: 2, limits: LIMITS })
    const report = stallReport(record)
    expect(report.lastProgressRevision).toBe(1)
  })
})

describe('progress proposal total cap (P1-4)', () => {
  const proposals = Array.from({ length: 64 }, (_, index) => ({
    id: `pp-${index}`,
    itemId: 'item-del-1',
    progress: (index % 2 === 0 ? 'in-progress' : 'blocked') as 'in-progress' | 'blocked',
    origin: 'user' as const,
    review: (index % 2 === 0 ? 'accepted' : 'rejected') as 'accepted' | 'rejected',
    createdRevision: 1,
    reviewedAtRevision: 1,
  }))
  it('prunes oldest settled proposals to make room, but an all-pending array deadlocks', () => {
    let record = seedRecord()
    record = { ...record, progressProposals: proposals }
    expect(() => assertRecordConsistency(record, LIMITS)).not.toThrow()
    // Room is made by pruning the oldest settled entries.
    const next = applyOps({
      snapshot: record.current,
      ops: [{ type: 'deliverable.progressPropose', itemId: 'item-del-1', progress: 'done', clientRef: 'pp-new' }],
      ids: { 'pp-new': 'pp-new' },
      nextRevision: record.current.revision + 1,
      limits: LIMITS,
      progressProposals: proposals,
    })
    expect(next.progressProposals.length).toBe(64)
    expect(next.progressProposals.some(proposal => proposal.id === 'pp-new')).toBe(true)
    // An all-pending array still deadlocks (the pending cap is a real review queue).
    const pending = proposals.map(proposal => ({ ...proposal, review: 'pending' as const, reviewedAtRevision: undefined }))
    expect(() => applyOps({
      snapshot: record.current,
      ops: [{ type: 'deliverable.progressPropose', itemId: 'item-del-1', progress: 'done', clientRef: 'pp-new2' }],
      ids: { 'pp-new2': 'pp-new2' },
      nextRevision: record.current.revision + 1,
      limits: LIMITS,
      progressProposals: pending,
    })).toThrow(/exceeds 64 pending progress proposals/)
  })
})

describe('facts evidence contract (E2, narrowed scope)', () => {
  it('preserves evidence on decision facts through apply and fork', () => {
    let record = seedRecord()
    const request = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'fact-ev',
      baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'dec-ev', kind: 'decision', text: 'We chose the staged rollout', order: 2 } }],
    })
    record = commitRecord({
      record,
      request,
      requestDigest: requestDigestOf(request, record.identity, { kind: 'owner' }),
      ids: { 'dec-ev': 'item-dec-ev' },
      actor: { kind: 'owner' },
      at: 2,
      limits: LIMITS,
      hostAttachments: {
        evidenceByClientRef: {
          'dec-ev': [{
            kind: 'compaction-summary',
            sessionId: 's',
            seq: 3,
            projectionVersion: 1,
            digest: 'sha256:' + 'a'.repeat(64),
            excerpt: 'We chose the staged rollout (summary excerpt)',
          }],
        },
      },
    })
    const fact = record.current.items.find(item => item.id === 'item-dec-ev')
    expect(fact?.evidence).toHaveLength(1)
    expect(fact?.evidence?.[0]).toMatchObject({ kind: 'compaction-summary', seq: 3 })
    // Fork carries the fact and its evidence to the child.
    const child = forkRecord({
      parentSessionId: 's',
      parent: record,
      childIdentity: { createdAt: 3, parentSession: 's' },
      ids: { 'item-inv-1': 'c-inv', 'item-del-1': 'c-del', 'item-dec-ev': 'c-dec' },
      mutationId: 'fork-ev',
      at: 4,
      limits: LIMITS,
    })
    const childFact = child.current.items.find(item => item.id === 'c-dec')
    expect(childFact?.evidence?.[0]).toMatchObject({ kind: 'compaction-summary', seq: 3 })
    expect(child.deltaWatermarkSeq).toBeUndefined()
  })
})

describe('facts validity lifecycle (E2)', () => {
  it('supports attest then stale on a decision fact through ordinary edits', () => {
    let record = seedRecord()
    const add = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'fact-stale-0',
      baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'dec-st', kind: 'decision', text: 'We chose staged rollout', order: 2 } }],
    })
    record = commitRecord({
      record,
      request: add,
      requestDigest: requestDigestOf(add, record.identity, { kind: 'owner' }),
      ids: { 'dec-st': 'item-dec-st' },
      actor: { kind: 'owner' },
      at: 2,
      limits: LIMITS,
    })
    // A user can attest a fact like any other item…
    const attest = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'fact-stale-1',
      baseRevision: record.current.revision,
      ops: [{ type: 'item.attest', itemId: 'item-dec-st' }],
    })
    record = commitRecord({
      record,
      request: attest,
      requestDigest: requestDigestOf(attest, record.identity, { kind: 'owner' }),
      ids: {},
      actor: { kind: 'owner' },
      at: 3,
      limits: LIMITS,
    })
    expect(record.current.items.find(item => item.id === 'item-dec-st')?.validity).toMatchObject({ state: 'attested' })
    // …and editing the fact text invalidates the attestation (stale rule).
    const edit = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'fact-stale-2',
      baseRevision: record.current.revision,
      ops: [{ type: 'item.edit', itemId: 'item-dec-st', text: 'We chose staged rollout with canaries' }],
    })
    record = commitRecord({
      record,
      request: edit,
      requestDigest: requestDigestOf(edit, record.identity, { kind: 'owner' }),
      ids: {},
      actor: { kind: 'owner' },
      at: 4,
      limits: LIMITS,
    })
    expect(record.current.items.find(item => item.id === 'item-dec-st')?.validity).toMatchObject({ state: 'stale' })
    // Environment facts behave identically.
    const addEnv = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'fact-stale-3',
      baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'env-st', kind: 'environment', text: 'Node 22 is the runtime', order: 3 } }],
    })
    record = commitRecord({
      record,
      request: addEnv,
      requestDigest: requestDigestOf(addEnv, record.identity, { kind: 'owner' }),
      ids: { 'env-st': 'item-env-st' },
      actor: { kind: 'owner' },
      at: 5,
      limits: LIMITS,
    })
    const attestEnv = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'fact-stale-4',
      baseRevision: record.current.revision,
      ops: [{ type: 'item.attest', itemId: 'item-env-st' }],
    })
    record = commitRecord({
      record,
      request: attestEnv,
      requestDigest: requestDigestOf(attestEnv, record.identity, { kind: 'owner' }),
      ids: {},
      actor: { kind: 'owner' },
      at: 6,
      limits: LIMITS,
    })
    const editEnv = normalizeEditRequest({
      sessionId: 's',
      mutationId: 'fact-stale-5',
      baseRevision: record.current.revision,
      ops: [{ type: 'item.edit', itemId: 'item-env-st', text: 'Node 24 is the runtime' }],
    })
    record = commitRecord({
      record,
      request: editEnv,
      requestDigest: requestDigestOf(editEnv, record.identity, { kind: 'owner' }),
      ids: {},
      actor: { kind: 'owner' },
      at: 7,
      limits: LIMITS,
    })
    expect(record.current.items.find(item => item.id === 'item-env-st')?.validity).toMatchObject({ state: 'stale' })
    expect(() => assertRecordConsistency(record, LIMITS)).not.toThrow()
  })
})

describe('relation maintenance diagnostics (E3 wrap-up)', () => {
  it('computes coverage: connected vs isolated deliverables', () => {
    let record = seedRecord()
    const addSecond = normalizeEditRequest({
      sessionId: 's', mutationId: 'cov-1', baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'd2', kind: 'deliverable', text: 'Second step', order: 2, progress: 'not-started', requires: [] } }],
    })
    record = commitRecord({ record, request: addSecond, requestDigest: requestDigestOf(addSecond, record.identity, { kind: 'owner' }), ids: { 'd2': 'item-d2' }, actor: { kind: 'owner' }, at: 2, limits: LIMITS })
    const edge = normalizeEditRequest({
      sessionId: 's', mutationId: 'cov-2', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.requires', itemId: 'item-d2', requires: ['item-del-1'] }],
    })
    record = commitRecord({ record, request: edge, requestDigest: requestDigestOf(edge, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 3, limits: LIMITS })
    const cov = relationCoverage(record.current.items)
    expect(cov.connected).toBe(2)
    expect(cov.isolated).toBe(0)
    expect(cov.ratio).toBe(1)
  })

  it('reports isolated deliverables as informational, never a gate', () => {
    const record = seedRecord()
    const cov = relationCoverage(record.current.items)
    expect(cov.isolated).toBe(1)
    expect(() => assertRecordConsistency(record, LIMITS)).not.toThrow()
  })

  it('lists dependents and proposed references for a lifecycle target, and cascade strips them on archive', () => {
    let record = seedRecord()
    const addDep = normalizeEditRequest({
      sessionId: 's', mutationId: 'aff-1', baseRevision: record.current.revision,
      ops: [{ type: 'item.add', item: { clientRef: 'dd', kind: 'deliverable', text: 'Dependent', order: 2, progress: 'not-started' } }],
    })
    record = commitRecord({ record, request: addDep, requestDigest: requestDigestOf(addDep, record.identity, { kind: 'owner' }), ids: { 'dd': 'item-dd' }, actor: { kind: 'owner' }, at: 2, limits: LIMITS })
    const propose = normalizeEditRequest({
      sessionId: 's', mutationId: 'aff-2', baseRevision: record.current.revision,
      ops: [{ type: 'deliverable.proposeRequires', itemId: 'item-dd', requires: ['item-del-1'] }],
    })
    record = commitRecord({ record, request: propose, requestDigest: requestDigestOf(propose, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 3, limits: LIMITS })
    // The proposed edge is pending: listed in proposedReferences, not dependents.
    const before = affectedRelations(record.current.items, 'item-del-1')
    expect(before.dependents).toEqual([])
    expect(before.proposedReferences).toEqual(['item-dd'])
    const archive = normalizeEditRequest({
      sessionId: 's', mutationId: 'aff-3', baseRevision: record.current.revision,
      ops: [{ type: 'item.archive', itemId: 'item-del-1' }],
    })
    record = commitRecord({ record, request: archive, requestDigest: requestDigestOf(archive, record.identity, { kind: 'owner' }), ids: {}, actor: { kind: 'owner' }, at: 4, limits: LIMITS })
    const after = affectedRelations(record.current.items, 'item-del-1')
    expect(after.proposedReferences).toEqual([])
    expect(() => assertRecordConsistency(record, LIMITS)).not.toThrow()
  })
})

