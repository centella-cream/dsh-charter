import { describe, expect, it } from 'vitest'
import {
  MAX_PROJECT_MEMORY_ENTRIES,
  createEmptyProjectMemoryRecord,
  normalizeProjectKey,
  projectMemoryRecordSchema,
  removeProjectMemoryEntry,
  upsertProjectMemoryEntry,
} from '../../src/core/project-memory.js'
import { charterRecordSchema, charterRecordV3Schema } from '../../src/core/schemas.js'
import { DEFAULT_CHARTER_LIMITS } from '../../src/core/limits.js'
import { commitRecord, createEmptyRecord } from '../../src/core/record.js'
import { forkRecord } from '../../src/core/fork.js'

describe('project-memory', () => {
  it('derives stable opaque project keys independent of trailing slashes', () => {
    const a = normalizeProjectKey('/Users/dev/repo/')
    const b = normalizeProjectKey('/Users/dev/repo')
    const c = normalizeProjectKey('/Users/dev/other-repo')
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    expect(a).toMatch(/^proj-[a-f0-9]{32}$/u)
    expect(a).not.toContain('dev')
  })

  it('upserts, deduplicates by kind+normalized text, updates agentRole, and removes entries', () => {
    const empty = createEmptyProjectMemoryRecord(normalizeProjectKey('/repo'), 100)
    const first = upsertProjectMemoryEntry(empty, {
      id: 'pm-1',
      kind: 'decision',
      text: 'Use PostgreSQL for persistence',
      sourceSessionId: 's1',
      sourceAgentRole: 'architect',
      now: 101,
    })
    expect(first.deduplicated).toBe(false)
    expect(first.record.entries).toHaveLength(1)

    const dup = upsertProjectMemoryEntry(first.record, {
      id: 'pm-2',
      kind: 'decision',
      text: '  use   postgresql for persistence ',
      sourceSessionId: 's2',
      sourceAgentRole: 'reviewer',
      now: 202,
    })
    expect(dup.deduplicated).toBe(true)
    expect(dup.record.entries).toHaveLength(1)
    expect(dup.entry.id).toBe('pm-1')
    expect(dup.entry.sourceSessionId).toBe('s2')
    expect(dup.entry.sourceAgentRole).toBe('reviewer')

    expect(projectMemoryRecordSchema.safeParse(dup.record).success).toBe(true)

    const removed = removeProjectMemoryEntry(dup.record, 'pm-1', 300)
    expect(removed.removed).toBe(true)
    expect(removed.record.entries).toHaveLength(0)
  })

  it('enforces the entry cap', () => {
    let record = createEmptyProjectMemoryRecord(normalizeProjectKey('/cap'), 1)
    for (let i = 0; i < MAX_PROJECT_MEMORY_ENTRIES; i += 1) {
      record = upsertProjectMemoryEntry(record, {
        id: `pm-${i}`,
        kind: 'invariant',
        text: `Rule number ${i} must always hold`,
        sourceSessionId: 's1',
        now: i + 2,
      }).record
    }
    expect(() => upsertProjectMemoryEntry(record, {
      id: 'pm-overflow',
      kind: 'invariant',
      text: 'Overflow entry',
      sourceSessionId: 's1',
      now: 999,
    })).toThrow(/128/)
  })

  it('carries optional agentRole and originProjectEntryId on v4 items while staying fenced from v3', () => {
    const empty = createEmptyRecord({ createdAt: 1000, cwd: '/repo' }, DEFAULT_CHARTER_LIMITS)
    const ops = [{
      type: 'item.add' as const,
      item: {
        clientRef: 'd1',
        kind: 'decision' as const,
        text: 'Prefer tonal surfaces over nested borders',
        order: 0,
        agentRole: 'designer',
        originProjectEntryId: 'pm-design-1',
      },
    }]
    const v4Record = commitRecord({
      record: empty,
      request: {
        sessionId: 'parent-1',
        mutationId: 'm1',
        baseRevision: 0,
        ops,
      },
      requestDigest: `sha256:${'a'.repeat(64)}`,
      ids: { d1: 'item-d1' },
      actor: { kind: 'owner' },
      at: 1001,
      limits: DEFAULT_CHARTER_LIMITS,
    })
    expect(charterRecordSchema.safeParse(v4Record).success).toBe(true)
    expect(charterRecordV3Schema.safeParse({ ...v4Record, recordSchemaVersion: 3 }).success).toBe(false)

    const forked = forkRecord({
      parentSessionId: 'parent-1',
      parent: v4Record,
      childIdentity: { createdAt: 2000, cwd: '/repo', parentSession: 'parent-1' },
      ids: { 'item-d1': 'item-child-d1' },
      mutationId: 'fork-1',
      at: 2001,
      limits: DEFAULT_CHARTER_LIMITS,
    })
    expect(forked.current.promptDigest).toBe(v4Record.current.promptDigest)
    const item = forked.current.items[0]!
    expect('agentRole' in item && item.agentRole).toBe('designer')
    expect('originProjectEntryId' in item && item.originProjectEntryId).toBe('pm-design-1')
  })

  it('enforces the record byte budget on deduplicating updates', () => {
    let record = createEmptyProjectMemoryRecord(normalizeProjectKey('/bytes'), 1)
    for (let i = 0; i < 120; i += 1) {
      const padding = `${i}-`.padEnd(850, 'x')
      record = upsertProjectMemoryEntry(record, {
        id: `pm-b-${i}`,
        kind: 'decision',
        text: padding,
        sourceSessionId: 's1',
        now: i + 2,
      }).record
    }
    const existing = record.entries[0]!
    expect(() => upsertProjectMemoryEntry(record, {
      id: 'pm-dup-big',
      kind: existing.kind,
      text: existing.text,
      sourceSessionId: 's2',
      evidence: [
        { kind: 'message', sessionId: 's2', seq: 1, projectionVersion: 1, digest: `sha256:${'a'.repeat(64)}`, excerpt: 'e'.repeat(1024) },
        { kind: 'message', sessionId: 's2', seq: 2, projectionVersion: 1, digest: `sha256:${'b'.repeat(64)}`, excerpt: 'e'.repeat(1024) },
      ] as never,
      now: 999,
    })).not.toThrow()

    // Grow until just under 192 KiB, then add evidence that pushes dedupe update past the cap.
    while (Buffer.byteLength(JSON.stringify(record), 'utf8') < 191_000) {
      const idx = record.entries.length
      if (idx >= MAX_PROJECT_MEMORY_ENTRIES) break
      record = upsertProjectMemoryEntry(record, {
        id: `pm-fill-${idx}`,
        kind: 'decision',
        text: `${idx}-`.padEnd(1000, 'y'),
        sourceSessionId: 's1',
        now: idx + 1000,
      }).record
    }
    // Now attach large evidence via a non-dup first? If still room under cap, verify dedupe update rejects oversize.
    const bigProbe = { kind: 'workspace.file-contains' as const, path: 'a'.repeat(200), contains: 'b'.repeat(500) }
    const oversizedRecord = {
      ...record,
      entries: record.entries.map((entry, idx) => idx === 0 ? { ...entry } : { ...entry, probe: bigProbe }),
    }
    const target = oversizedRecord.entries[0]!
    expect(() => upsertProjectMemoryEntry(oversizedRecord, {
      id: 'pm-dup-overflow',
      kind: target.kind,
      text: target.text,
      sourceSessionId: 's9',
      sourceAgentRole: 'r'.repeat(64),
      probe: undefined,
      evidence: Array.from({ length: 4 }, (_, i) => ({
        kind: 'message' as const,
        sessionId: 's9',
        seq: i + 1,
        projectionVersion: 1 as const,
        digest: `sha256:${String(i).repeat(64)}`,
        excerpt: 'z'.repeat(1024),
      })) as never,
      now: 9999,
    })).toThrow(/byte budget/)
  })
})
