import { describe, expect, it } from 'vitest'
import { runGenericBatchPlan, type GenericPreparedBatch } from '../../src/host/llm-batch-runner.js'
import { extractFactsFromSlices, parseFactExtractionResponse, planFactExtractionBatches } from '../../src/host/fact-extraction.js'
import { buildCanonicalEvidenceForSlice, buildSourceEvidenceLookup, readSessionSourceSlices, resolveUniqueSourceQuoteEvidence } from '../../src/host/source-evidence.js'
import { evaluateEvidenceIntegrity } from '../../src/host/validators.js'
import { sha256Text } from '../../src/core/digest.js'
import type { Session } from '@deepseek-ai/dsh-session'

function mockSession(events: readonly Record<string, unknown>[], id = 'session-m1'): Session {
  return {
    id,
    snapshotEvents: () => events,
  } as unknown as Session
}

describe('0.5.0 M1 shared batch runner & fact extraction', () => {
  it('preserves custom system prompt across split retries (regression for 0.4.x calibration overwrite bug)', async () => {
    const seenSystems: string[] = []
    let call = 0
    const llm = {
      async *stream(options: { system: string }) {
        seenSystems.push(options.system)
        call += 1
        if (call === 1) {
          yield { type: 'text-delta', index: 0, text: 'not-json' }
          yield { type: 'finish', reason: { kind: 'stop' } }
          return
        }
        yield { type: 'text-delta', index: 0, text: 'ok' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const items = ['a', 'b']
    const buildPrepared = (selected: readonly string[]): GenericPreparedBatch<string> => ({
      items: selected,
      system: 'CUSTOM-HISTORY-SYSTEM',
      user: selected.join(','),
      maxOutputTokens: 256,
      inputBytes: selected.length,
    })
    const results = await runGenericBatchPlan(
      llm as never,
      { provider: 'p', model: 'm' },
      [buildPrepared(items)],
      {
        errorPrefix: 'test-custom',
        buildPrepared,
        parseResponse: raw => {
          if (raw === 'not-json') throw new Error('force split')
          return raw
        },
      },
      { timeoutMs: 2_000, runTimeoutMs: 5_000, maxConcurrency: 1, retrySplitDepth: 1 },
    )
    expect(seenSystems).toEqual(['CUSTOM-HISTORY-SYSTEM', 'CUSTOM-HISTORY-SYSTEM', 'CUSTOM-HISTORY-SYSTEM'])
    expect(results.flat().every(part => part.ok)).toBe(true)
  })

  it('extracts decision/environment facts strictly and gates supersedesId on contradictionScanEnabled', async () => {
    const slices = [
      { ref: 'm-1', kind: 'message' as const, role: 'user' as const, seq: 1, text: 'Switch database to PostgreSQL 16 because JSONB is required.' },
      { ref: 'a-2', kind: 'message' as const, role: 'assistant' as const, seq: 2, text: 'Confirmed Node 22.19.0 runtime on macOS.' },
    ]
    const optionsOff = {
      targetLanguage: 'en' as const,
      maxOutputTokens: 512,
      maxItemBytes: 1_024,
      batchSlices: 4,
      maxBatchInputBytes: 8_192,
      maxFacts: 6,
      contradictionScanEnabled: false,
      standingFacts: [{ id: 'dec-old', kind: 'decision' as const, text: 'Use MySQL' }],
      batchOptions: { timeoutMs: 2_000, runTimeoutMs: 5_000, maxConcurrency: 1, retrySplitDepth: 0 },
    }
    const batchOff = planFactExtractionBatches(slices, optionsOff)[0]!
    const parsedOff = parseFactExtractionResponse(JSON.stringify([
      { kind: 'decision', text: 'Use PostgreSQL 16 for JSONB support', sourceRef: 'm-1', quote: 'PostgreSQL 16 because JSONB', supersedesId: 'dec-old' },
      { kind: 'environment', text: 'Ignored unknown ref', sourceRef: 'm-999' },
    ]), batchOff)
    expect(parsedOff).toHaveLength(1)
    expect(parsedOff[0]?.supersedesId).toBeUndefined()
    expect(parsedOff[0]?.excerpt).toBe('PostgreSQL 16 because JSONB')

    const optionsOn = { ...optionsOff, contradictionScanEnabled: true }
    const llm = {
      async *stream() {
        yield {
          type: 'text-delta',
          index: 0,
          text: JSON.stringify([
            { kind: 'decision', text: 'Use PostgreSQL 16 for JSONB support', sourceRef: 'm-1', quote: 'PostgreSQL 16', supersedesId: 'dec-old' },
          ]),
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const extracted = await extractFactsFromSlices(llm as never, { provider: 'p', model: 'm' }, slices, optionsOn)
    expect(extracted.candidates).toHaveLength(1)
    expect(extracted.candidates[0]?.supersedesId).toBe('dec-old')
  })

  it('bounds user (8KiB) and assistant (4KiB) slices, resolves unique sourceQuote, and verifies integrity', async () => {
    const longUser = 'U'.repeat(9_000)
    const longAssistant = 'A'.repeat(5_000)
    const session = mockSession([
      { type: 'user/message', seq: 1, time: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: longUser }] } },
      { type: 'assistant/message', seq: 2, time: 2, data: { message: { content: [{ type: 'text', text: 'Runtime is Node 22.19.0 arm64. ' + longAssistant }] } } },
    ], 's-int')
    const pool = readSessionSourceSlices(session, { maxMessages: 20, maxTotalBytes: 64_000, includeAssistantText: true })
    const userSlice = pool.slices.find(slice => slice.seq === 1)!
    const assistantSlice = pool.slices.find(slice => slice.seq === 2)!
    expect(Buffer.byteLength(userSlice.text, 'utf8')).toBeLessThanOrEqual(8 * 1_024)
    expect(Buffer.byteLength(assistantSlice.text, 'utf8')).toBeLessThanOrEqual(4 * 1_024)

    const resolved = resolveUniqueSourceQuoteEvidence(session, 'Node 22.19.0 arm64', {
      maxMessages: 20,
      maxTotalBytes: 64_000,
      includeAssistantText: true,
    })
    expect(resolved.status).toBe('matched')
    expect(resolved.evidence).toBeDefined()

    const lookup = buildSourceEvidenceLookup('s-int', pool.slices)
    expect(await evaluateEvidenceIntegrity({ root: undefined, evidence: resolved.evidence!, sessionId: 's-int', sourceLookup: lookup })).toBe('intact')
    expect(await evaluateEvidenceIntegrity({ root: undefined, evidence: resolved.evidence!, sessionId: 'other-session', sourceLookup: lookup })).toBe('unavailable')

    // Legacy 0.4.x digest mixing in transient `hs-0` clientRef MUST NOT fake `intact`.
    const legacyEvidence = {
      ...resolved.evidence!,
      digest: sha256Text(`hs-0\u0000${resolved.evidence!.excerpt}`),
    }
    expect(await evaluateEvidenceIntegrity({ root: undefined, evidence: legacyEvidence, sessionId: 's-int', sourceLookup: lookup })).toBe('changed')

    // Canonical builder produces matching intact digest for summaries too.
    const summaryEv = buildCanonicalEvidenceForSlice('s-int', { kind: 'summary', seq: 9, text: 'Summary body here' }, 'Summary body')
    const lookupWithSummary = buildSourceEvidenceLookup('s-int', [...pool.slices, { ref: 's-9', kind: 'summary', role: 'summary', seq: 9, text: 'Summary body here' }])
    expect(await evaluateEvidenceIntegrity({ root: undefined, evidence: summaryEv, sessionId: 's-int', sourceLookup: lookupWithSummary })).toBe('intact')
  })

  it('keeps sourceFilter:"messages" isolated from summaries and strips outer quotes in fact excerpts', () => {
    const session = mockSession([
      {
        type: 'compaction/summary',
        seq: 1,
        time: 1,
        data: { compactionId: 'c-1', summary: [{ type: 'text', text: 'Long summary filling cap' }], shadowedRange: { start: 0, end: 0 }, shadowedSeqs: [], shadowedTokenCount: 10, provider: 'p', model: 'm' },
      },
      { type: 'user/message', seq: 2, time: 2, data: { source: { kind: 'user' }, content: [null, { type: 'text', text: 'We chose PostgreSQL 16 because JSONB is required.' }] } },
    ], 's-filter')
    const onlyMessages = readSessionSourceSlices(session, {
      maxMessages: 1,
      maxTotalBytes: 64_000,
      includeAssistantText: false,
      sourceFilter: 'messages',
    })
    expect(onlyMessages.scannedSummaries).toBe(0)
    expect(onlyMessages.scannedMessages).toBe(1)
    expect(onlyMessages.slices.map(slice => slice.seq)).toEqual([2])

    const batch = planFactExtractionBatches(onlyMessages.slices, {
      targetLanguage: 'en',
      maxOutputTokens: 256,
      maxItemBytes: 1_024,
      batchSlices: 2,
      maxBatchInputBytes: 4_096,
      maxFacts: 4,
      contradictionScanEnabled: false,
      batchOptions: { timeoutMs: 2_000, runTimeoutMs: 5_000, maxConcurrency: 1, retrySplitDepth: 0 },
    })[0]!
    const parsed = parseFactExtractionResponse(JSON.stringify([
      { kind: 'decision', text: 'Use PostgreSQL 16 for JSONB', sourceRef: 'm-2', quote: '"PostgreSQL 16 because JSONB"' },
    ]), batch)
    expect(parsed[0]?.excerpt).toBe('PostgreSQL 16 because JSONB')
  })

  it('degrades to user and summary slices when assistant message projection throws', () => {
    const malformedAssistantData: Record<string, unknown> = {}
    Object.defineProperty(malformedAssistantData, 'content', {
      enumerable: true,
      get() {
        throw new Error('incompatible assistant projection')
      },
    })
    const session = mockSession([
      {
        type: 'compaction/summary',
        seq: 1,
        time: 1,
        data: { compactionId: 'c-deg', summary: [{ type: 'text', text: 'Summary survives assistant failure.' }], shadowedRange: { start: 0, end: 0 }, shadowedSeqs: [], shadowedTokenCount: 10, provider: 'p', model: 'm' },
      },
      { type: 'user/message', seq: 2, time: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'User message survives too.' }] } },
      { type: 'assistant/message', seq: 3, time: 3, data: malformedAssistantData },
    ], 's-deg')
    const pool = readSessionSourceSlices(session, {
      maxMessages: 10,
      maxTotalBytes: 64_000,
      includeAssistantText: true,
    })
    expect(pool.scannedSummaries).toBe(1)
    expect(pool.scannedMessages).toBe(1)
    expect(pool.scannedAssistantMessages).toBe(0)
    expect(pool.slices.map(slice => slice.seq)).toEqual([1, 2])
    expect(pool.degraded).toContain('assistant message projection unavailable')
  })
})
