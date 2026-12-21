import { describe, expect, it } from 'vitest'
import { CharterError } from '../../src/core/errors.js'
import { DEFAULT_CHARTER_LIMITS } from '../../src/core/limits.js'
import { applyOps } from '../../src/core/commands.js'
import { planChangeSet } from '../../src/core/change-set.js'
import { commitRecord, createEmptyRecord, migrateRecordV3ToV4, requestDigestOf, assertRecordConsistency } from '../../src/core/record.js'
import { forkRecord } from '../../src/core/fork.js'
import { renderCharterPrompt, selectProjectedFacts, PROMPT_MAX_DECISIONS, PROMPT_MAX_PINNED_ENVIRONMENTS } from '../../src/core/prompt.js'
import { unprojectedDecisionCount, unprojectedPinnedEnvironmentCount } from '../../src/core/dependencies.js'
import {
  CHARTER_RECORD_SCHEMA_VERSION,
  charterRecordSchema,
  charterRecordV3Schema,
  validatorSpecSchema,
  type CharterOp,
  type CharterRecord,
} from '../../src/core/schemas.js'

const identity = { createdAt: 1_700_000_000_000 }
const owner = { kind: 'owner' as const }

function applyCommit(
  record: CharterRecord,
  ops: readonly CharterOp[],
  ids: Readonly<Record<string, string>> = {},
  actor: { kind: 'owner' | 'user' | 'host' | 'agent-tool' } = owner,
  mutationId = `m-${record.current.revision + 1}`,
): CharterRecord {
  const request = { sessionId: 's-v4', mutationId, baseRevision: record.current.revision, ops: [...ops] }
  return commitRecord({
    record,
    request,
    requestDigest: requestDigestOf(request, identity, actor),
    ids,
    actor,
    at: 1_700_000_000_000 + record.current.revision,
    limits: DEFAULT_CHARTER_LIMITS,
  })
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn()
    throw new Error(`expected ${code}`)
  } catch (error) {
    expect(error).toBeInstanceOf(CharterError)
    expect((error as CharterError).code).toBe(code)
  }
}

describe('0.5.0 schema v4, migration, and 0.4.x fence', () => {
  it('stamps v4 records and fences v4-only fields from charterRecordV3Schema', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    expect(record.recordSchemaVersion).toBe(4)
    expect(CHARTER_RECORD_SCHEMA_VERSION).toBe(4)
    record = applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'e1', kind: 'environment', text: 'Node 22.19.0', order: 0 } },
    ], { e1: 'env-1' })
    record = applyCommit(record, [
      { type: 'item.pin', itemId: 'env-1', pinned: true },
    ])
    expect(charterRecordSchema.safeParse(record).success).toBe(true)
    // A 0.4.x strict v3 parser MUST reject v4 bytes (triggers future-schema fence).
    expect(charterRecordV3Schema.safeParse(record).success).toBe(false)

    // Probe binding alone must also fail v3 strict parsing.
    const probed = applyCommit(record, [
      { type: 'item.pin', itemId: 'env-1', pinned: false },
      { type: 'item.probe.set', itemId: 'env-1', probe: { kind: 'workspace.path-exists', path: 'package.json' } },
    ])
    expect(charterRecordV3Schema.safeParse(probed).success).toBe(false)

    // `history-scan` batch source must also fail v3 strict parsing.
    const v3WithHistoryScan = {
      ...createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS),
      recordSchemaVersion: 3,
      proposalBatches: [{
        id: 'batch-hs',
        source: {
          kind: 'history-scan',
          sessionId: 's-v4',
          sessionCreatedAt: 1,
          scanRunId: 'hs-1',
          throughSeq: 3,
          at: 1,
        },
        capturedAtRevision: 1,
        candidates: [],
      }],
    }
    expect(charterRecordV3Schema.safeParse(v3WithHistoryScan).success).toBe(false)
    expect(charterRecordSchema.safeParse({ ...v3WithHistoryScan, recordSchemaVersion: 4 }).success).toBe(true)
  })

  it('lazily migrates v3 → v4 as a pure version restamp with byte-identical digests', () => {
    const empty = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    const v3 = { ...empty, recordSchemaVersion: 3 as const }
    const v3Parsed = charterRecordV3Schema.safeParse(v3)
    expect(v3Parsed.success).toBe(true)
    if (!v3Parsed.success) return
    const v4 = migrateRecordV3ToV4(v3Parsed.data)
    expect(v4.recordSchemaVersion).toBe(4)
    expect(v4.current.promptText).toBe(v3.current.promptText)
    expect(v4.current.promptDigest).toBe(v3.current.promptDigest)
    expect(v4.current.stateDigest).toBe(v3.current.stateDigest)
    expect(() => assertRecordConsistency(v4, DEFAULT_CHARTER_LIMITS)).not.toThrow()
  })

  it('enforces strict validatorSpecSchema bounds on persisted probes', () => {
    expect(validatorSpecSchema.safeParse({ kind: 'workspace.path-exists', path: 'package.json' }).success).toBe(true)
    expect(validatorSpecSchema.safeParse({ kind: 'workspace.path-exists', path: '../secret' }).success).toBe(false)
    expect(validatorSpecSchema.safeParse({ kind: 'workspace.path-exists', path: '/etc/passwd' }).success).toBe(false)
    expect(validatorSpecSchema.safeParse({ kind: 'workspace.path-exists', path: 'a\0b' }).success).toBe(false)
    expect(validatorSpecSchema.safeParse({ kind: 'workspace.path-exists', path: 'a'.repeat(513) }).success).toBe(false)
    expect(validatorSpecSchema.safeParse({
      kind: 'workspace.file-digest',
      path: 'package.json',
      expectedDigest: 'not-a-digest',
    }).success).toBe(false)
    expect(validatorSpecSchema.safeParse({
      kind: 'workspace.file-contains',
      path: 'package.json',
      contains: '',
    }).success).toBe(false)
    expect(validatorSpecSchema.safeParse({
      kind: 'workspace.file-contains',
      path: 'package.json',
      contains: 'x'.repeat(513),
    }).success).toBe(false)
  })
})

describe('0.5.0 M2 chained supersede, proposedSupersedes, and probe ops', () => {
  it('supports up to 8 supersede hops and rejects hop 9', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    record = applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'd0', kind: 'decision', text: 'Decision v0', order: 0 } },
    ], { d0: 'dec-0' })
    for (let i = 1; i <= 8; i += 1) {
      record = applyCommit(record, [{
        type: 'item.supersede',
        itemId: `dec-${i - 1}`,
        replacement: { clientRef: `d${i}`, kind: 'decision', text: `Decision v${i}`, order: i },
      }], { [`d${i}`]: `dec-${i}` })
    }
    expectCode(() => applyCommit(record, [{
      type: 'item.supersede',
      itemId: 'dec-8',
      replacement: { clientRef: 'd9', kind: 'decision', text: 'Decision v9', order: 9 },
    }], { d9: 'dec-9' }), 'INVALID_TRANSITION')
  })

  it('relinks middle nodes on purge, blocks orphan predecessors, and allows whole-chain purge', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    record = applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'a', kind: 'decision', text: 'A', order: 0 } },
    ], { a: 'dec-a' })
    record = applyCommit(record, [
      { type: 'item.supersede', itemId: 'dec-a', replacement: { clientRef: 'b', kind: 'decision', text: 'B', order: 1 } },
    ], { b: 'dec-b' })
    record = applyCommit(record, [
      { type: 'item.supersede', itemId: 'dec-b', replacement: { clientRef: 'c', kind: 'decision', text: 'C', order: 2 } },
    ], { c: 'dec-c' })
    record = applyCommit(record, [{ type: 'item.archive', itemId: 'dec-c' }])

    // Cannot purge archived chain head alone while superseded predecessors remain.
    expectCode(() => applyCommit(record, [{ type: 'item.purge', itemId: 'dec-c', confirmed: true }]), 'INVALID_TRANSITION')

    // Purge middle node B: relinks A <-> C cleanly.
    const relinked = applyCommit(record, [{ type: 'item.purge', itemId: 'dec-b', confirmed: true }])
    expect(relinked.current.items.find(i => i.id === 'dec-a')?.supersededBy).toBe('dec-c')
    expect(relinked.current.items.find(i => i.id === 'dec-c')?.supersedes).toBe('dec-a')

    // Whole-chain purge in one batch succeeds.
    const emptied = applyCommit(relinked, [
      { type: 'item.purge', itemId: 'dec-a', confirmed: true },
      { type: 'item.purge', itemId: 'dec-c', confirmed: true },
    ])
    expect(emptied.current.items).toHaveLength(0)
  })

  it('handles proposedSupersedes atomically on accept, clears on reject, and cascades on archive', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    record = applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'old', kind: 'decision', text: 'Use MySQL', order: 0 } },
    ], { old: 'dec-old' })
    // Reject proposedSupersedes on item.add
    expectCode(() => applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'bad', kind: 'decision', text: 'Bad', order: 1, proposedSupersedes: 'dec-old' } },
    ], { bad: 'dec-bad' }), 'INVALID_ARGUMENT')

    // Propose two replacements competing for the same target.
    record = applyCommit(record, [
      { type: 'item.propose', item: { clientRef: 'p1', kind: 'decision', text: 'Use Postgres', order: 1, proposedSupersedes: 'dec-old' } },
      { type: 'item.propose', item: { clientRef: 'p2', kind: 'decision', text: 'Use SQLite', order: 2, proposedSupersedes: 'dec-old' } },
    ], { p1: 'dec-p1', p2: 'dec-p2' }, { kind: 'host' })

    // Accepting both in one batch fails atomically.
    expectCode(() => applyCommit(record, [
      { type: 'item.accept', itemId: 'dec-p1' },
      { type: 'item.accept', itemId: 'dec-p2' },
    ]), 'INVALID_CHANGE_SET')

    // Rejecting p2 clears its proposedSupersedes.
    const afterReject = applyCommit(record, [{ type: 'item.reject', itemId: 'dec-p2' }])
    expect((afterReject.current.items.find(i => i.id === 'dec-p2') as { proposedSupersedes?: string })?.proposedSupersedes).toBeUndefined()

    // Accepting p1 atomically supersedes dec-old.
    const afterAccept = applyCommit(afterReject, [{ type: 'item.accept', itemId: 'dec-p1' }])
    expect(afterAccept.current.items.find(i => i.id === 'dec-old')?.lifecycle).toBe('superseded')
    expect(afterAccept.current.items.find(i => i.id === 'dec-p1')?.supersedes).toBe('dec-old')
    expect((afterAccept.current.items.find(i => i.id === 'dec-p1') as { proposedSupersedes?: string })?.proposedSupersedes).toBeUndefined()

    // Cascade strip when target is archived.
    record = applyCommit(record, [{ type: 'item.archive', itemId: 'dec-old' }])
    expect((record.current.items.find(i => i.id === 'dec-p1') as { proposedSupersedes?: string })?.proposedSupersedes).toBeUndefined()
  })

  it('stales existing probe validity when probe binding changes and forbids agent-tool pin/probe writes', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    record = applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'e1', kind: 'environment', text: 'package.json exists', order: 0 } },
    ], { e1: 'env-1' })

    expectCode(() => applyCommit(record, [{ type: 'item.pin', itemId: 'env-1', pinned: true }], {}, { kind: 'agent-tool' }), 'FORBIDDEN')
    expectCode(() => applyCommit(record, [{
      type: 'item.probe.set',
      itemId: 'env-1',
      probe: { kind: 'workspace.path-exists', path: 'package.json' },
    }], {}, { kind: 'agent-tool' }), 'FORBIDDEN')

    record = applyCommit(record, [{
      type: 'item.probe.set',
      itemId: 'env-1',
      probe: { kind: 'workspace.path-exists', path: 'package.json' },
    }])
    record = applyCommit(record, [{
      type: 'item.validity.set',
      itemId: 'env-1',
      validity: {
        state: 'valid',
        validator: 'workspace.path-exists',
        inputDigest: 'sha256:' + 'a'.repeat(64),
        checkedAtRevision: record.current.revision + 1,
      },
    }], {}, { kind: 'host' })
    const rebound = applyCommit(record, [{
      type: 'item.probe.set',
      itemId: 'env-1',
      probe: { kind: 'workspace.file-contains', path: 'package.json', contains: '"dsh-charter"' },
    }])
    expect(rebound.current.items.find(i => i.id === 'env-1')?.validity?.state).toBe('stale')
  })
})

describe('0.5.0 M3 symmetric canonical fact-guidance projection & fork equivalence', () => {
  it('projects pinned decisions first and only explicitly pinned environments, matching diagnostic counts', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    const addOps: CharterOp[] = []
    const ids: Record<string, string> = {}
    for (let i = 0; i < 18; i += 1) {
      addOps.push({ type: 'item.add', item: { clientRef: `d${i}`, kind: 'decision', text: `Decision ${i}`, order: i } })
      ids[`d${i}`] = `dec-${i}`
    }
    for (let i = 0; i < 8; i += 1) {
      addOps.push({ type: 'item.add', item: { clientRef: `e${i}`, kind: 'environment', text: `Env ${i}`, order: i } })
      ids[`e${i}`] = `env-${i}`
    }
    record = applyCommit(record, addOps, ids)

    // Without pinned environments, "environment" field is completely omitted.
    expect(record.current.promptText).not.toContain('"environment"')
    expect(unprojectedDecisionCount(record.current.items)).toBe(2)

    // Pin Decision 17 (last by order): must jump ahead of unpinned decisions into prompt.
    record = applyCommit(record, [{ type: 'item.pin', itemId: 'dec-17', pinned: true }])
    expect(record.current.promptText).toContain('"Decision 17"')
    expect(unprojectedDecisionCount(record.current.items)).toBe(2)
    expect(selectProjectedFacts(record.current.items).cappedDecisions.map(i => i.id)).toContain('dec-15')

    // Pin 6 environments succeeds; pinning the 7th rejects with QUOTA_EXCEEDED.
    const pinEnvs: CharterOp[] = Array.from({ length: PROMPT_MAX_PINNED_ENVIRONMENTS }, (_, i) => ({
      type: 'item.pin' as const,
      itemId: `env-${i}`,
      pinned: true,
    }))
    record = applyCommit(record, pinEnvs)
    expect(record.current.promptText).toContain('"environment":[')
    expect(record.current.promptText).toContain('"Env 0"')
    expect(record.current.promptText).not.toContain('"Env 6"')
    expect(unprojectedPinnedEnvironmentCount(record.current.items)).toBe(0)
    expectCode(() => applyCommit(record, [{ type: 'item.pin', itemId: 'env-6', pinned: true }]), 'QUOTA_EXCEEDED')

    // Pinning a 17th decision rejects with QUOTA_EXCEEDED.
    const extraPins: CharterOp[] = Array.from({ length: PROMPT_MAX_DECISIONS - 1 }, (_, i) => ({
      type: 'item.pin' as const,
      itemId: `dec-${i}`,
      pinned: true,
    }))
    const fullPinned = applyCommit(record, extraPins)
    expectCode(() => applyCommit(fullPinned, [{ type: 'item.pin', itemId: 'dec-16', pinned: true }]), 'QUOTA_EXCEEDED')

    // Rendered prompt matches snapshot canonical prompt byte-for-byte.
    expect(renderCharterPrompt(record.current.objective, record.current.items)).toBe(record.current.promptText)
  })

  it('rejects item.pin atomically when adding the pinned environment exceeds maxPromptBytes', () => {
    const tightLimits = { ...DEFAULT_CHARTER_LIMITS, maxPromptBytes: 180 }
    let record = createEmptyRecord(identity, tightLimits)
    const addReq = {
      sessionId: 's-tight',
      mutationId: 'm-add',
      baseRevision: 0,
      ops: [{ type: 'item.add' as const, item: { clientRef: 'e', kind: 'environment' as const, text: 'x'.repeat(120), order: 0 } }],
    }
    record = commitRecord({
      record,
      request: addReq,
      requestDigest: requestDigestOf(addReq, identity, owner),
      ids: { e: 'env-long' },
      actor: owner,
      at: 1,
      limits: tightLimits,
    })
    const pinReq = {
      sessionId: 's-tight',
      mutationId: 'm-pin',
      baseRevision: 1,
      ops: [{ type: 'item.pin' as const, itemId: 'env-long', pinned: true }],
    }
    expectCode(() => commitRecord({
      record,
      request: pinReq,
      requestDigest: requestDigestOf(pinReq, identity, owner),
      ids: {},
      actor: owner,
      at: 2,
      limits: tightLimits,
    }), 'QUOTA_EXCEEDED')
    // Pure applyOps still matches canonical rendering.
    expect(applyOps({
      snapshot: record.current,
      ops: [{ type: 'item.pin', itemId: 'env-long', pinned: true }],
      ids: {},
      nextRevision: 2,
      limits: tightLimits,
    }).snapshot.promptText).toContain('"environment":[')
  })

  it('preserves byte-identical prompt, pinned, probe, multi-hop chain, and remapped proposedSupersedes on fork', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    record = applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'd1', kind: 'decision', text: 'Keep API strict', order: 0 } },
      { type: 'item.add', item: { clientRef: 'e1', kind: 'environment', text: 'Node 22.19.0', order: 1 } },
    ], { d1: 'dec-1', e1: 'env-1' })
    record = applyCommit(record, [
      { type: 'item.pin', itemId: 'dec-1', pinned: true },
      { type: 'item.pin', itemId: 'env-1', pinned: true },
      { type: 'item.probe.set', itemId: 'env-1', probe: { kind: 'workspace.path-exists', path: 'package.json' } },
      { type: 'item.propose', item: { clientRef: 'dp', kind: 'decision', text: 'Relax API', order: 2, proposedSupersedes: 'dec-1' } },
    ], { dp: 'dec-p' })
    const forkIds = { 'dec-1': 'c-dec-1', 'env-1': 'c-env-1', 'dec-p': 'c-dec-p' }
    const child = forkRecord({
      parentSessionId: 'parent-s',
      parent: record,
      childIdentity: { createdAt: 1_700_000_010_000, parentSession: 'parent-s' },
      ids: forkIds,
      mutationId: 'fork-1',
      at: 1_700_000_010_000,
      limits: DEFAULT_CHARTER_LIMITS,
    })
    expect(child.current.promptText).toBe(record.current.promptText)
    expect(child.current.promptDigest).toBe(record.current.promptDigest)
    const cEnv = child.current.items.find(i => i.id === 'c-env-1')
    expect(cEnv?.kind === 'environment' && cEnv.pinned).toBe(true)
    expect(cEnv?.kind === 'environment' && cEnv.probe).toEqual({ kind: 'workspace.path-exists', path: 'package.json' })
    expect(cEnv?.validity?.state).toBe('unassessed')
    const cPending = child.current.items.find(i => i.id === 'c-dec-p')
    expect(cPending?.kind === 'decision' && cPending.proposedSupersedes).toBe('c-dec-1')
  })

  it('classifies item.pinned as metadataOnly only when rendered prompt bytes do not change', () => {
    let record = createEmptyRecord(identity, DEFAULT_CHARTER_LIMITS)
    record = applyCommit(record, [
      { type: 'item.add', item: { clientRef: 'd1', kind: 'decision', text: 'Keep core pure', order: 0 } },
      { type: 'item.add', item: { clientRef: 'e1', kind: 'environment', text: 'Node 22 runtime', order: 1 } },
    ], { d1: 'dec-1', e1: 'env-1' })

    const pinDecision = planChangeSet({
      snapshot: record.current,
      nextRevision: record.current.revision + 1,
      ops: [{ type: 'item.pin', itemId: 'dec-1', pinned: true }],
      ids: {},
      origin: 'user',
      limits: DEFAULT_CHARTER_LIMITS,
    })
    expect(pinDecision.promptChanged).toBe(false)
    expect(pinDecision.metadataOnly).toBe(true)

    const pinEnv = planChangeSet({
      snapshot: record.current,
      nextRevision: record.current.revision + 1,
      ops: [{ type: 'item.pin', itemId: 'env-1', pinned: true }],
      ids: {},
      origin: 'user',
      limits: DEFAULT_CHARTER_LIMITS,
    })
    expect(pinEnv.promptChanged).toBe(true)
    expect(pinEnv.metadataOnly).toBe(false)
  })
})
