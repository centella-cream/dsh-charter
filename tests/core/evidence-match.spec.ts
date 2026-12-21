import { describe, expect, it } from 'vitest'
import {
  canonicalEvidenceDigest,
  deriveSourceExcerpt,
  isEligibleSourceQuote,
  locateUniqueSourceQuote,
  normalizeEvidenceMatchText,
  normalizeWithOffsetMap,
  stripOuterQuotes,
  truncateUtf8Safe,
} from '../../src/core/evidence-match.js'

describe('0.5.0 evidence-match pure helpers', () => {
  it('normalizes NFC clusters, CRLF, and whitespace runs while mapping offsets back to raw text', () => {
    // Decomposed `e` + combining acute accent (\u0301) has length 2; NFC `é` has length 1.
    const raw = '  Use  cafe\u0301\r\nruntime   v22.19.0  '
    const mapped = normalizeWithOffsetMap(raw)
    expect(mapped.text).toBe('Use café runtime v22.19.0')
    expect(mapped.spans).toHaveLength(mapped.text.length)

    const needle = 'café runtime'
    const idx = mapped.text.indexOf(needle)
    expect(idx).toBeGreaterThan(-1)
    const rawStart = mapped.spans[idx]!.start
    const rawEnd = mapped.spans[idx + needle.length - 1]!.end
    expect(raw.slice(rawStart, rawEnd)).toBe('cafe\u0301\r\nruntime')
  })

  it('strips balanced outer quotes repeatedly', () => {
    expect(stripOuterQuotes('“Node 22 is required”')).toBe('Node 22 is required')
    expect(stripOuterQuotes('「使用 Node 22 运行时」')).toBe('使用 Node 22 运行时')
    expect(stripOuterQuotes('`pnpm run check`')).toBe('pnpm run check')
  })

  it('enforces minimum quote length (ASCII >= 12, CJK >= 6) and <= 512 UTF-8 byte cap', () => {
    expect(isEligibleSourceQuote(normalizeEvidenceMatchText('short'))).toBe(false)
    expect(isEligibleSourceQuote(normalizeEvidenceMatchText('12345678901'))).toBe(false)
    expect(isEligibleSourceQuote(normalizeEvidenceMatchText('123456789012'))).toBe(true)
    expect(isEligibleSourceQuote(normalizeEvidenceMatchText('使用五字'))).toBe(false)
    expect(isEligibleSourceQuote(normalizeEvidenceMatchText('使用二十二版本'))).toBe(true)
    expect(isEligibleSourceQuote('a'.repeat(513))).toBe(false)
  })

  it('truncates UTF-8 safely without splitting surrogate pairs', () => {
    const text = 'hello 😀 world'
    const clipped = truncateUtf8Safe(text, 9) // "hello " (6B) + cannot fit 4B emoji -> "hello "
    expect(clipped).toBe('hello ')
    expect(Buffer.byteLength(clipped, 'utf8')).toBeLessThanOrEqual(9)
    const withEmoji = truncateUtf8Safe(text, 10)
    expect(withEmoji).toBe('hello 😀')
    expect(Buffer.byteLength(withEmoji, 'utf8')).toBe(10)
  })

  it('derives raw bounded excerpts and canonical digests independent of clientRef', () => {
    const raw = 'Decision: adopt PostgreSQL 16\r\nbecause JSONB indexing matters.'
    const excerpt = deriveSourceExcerpt(raw, 0, raw.length)
    expect(excerpt).toBe('Decision: adopt PostgreSQL 16\nbecause JSONB indexing matters.')

    const digestA = canonicalEvidenceDigest({
      kind: 'message',
      sessionId: 's1',
      seq: 7,
      projectionVersion: 1,
      text: 'Use  Node\r\n22.19.0',
    })
    const digestB = canonicalEvidenceDigest({
      kind: 'message',
      sessionId: 's1',
      seq: 7,
      projectionVersion: 1,
      text: 'Use Node 22.19.0',
    })
    expect(digestA).toBe(digestB)
  })

  it('returns matched only on a unique hit and reports invalid/none/ambiguous otherwise', () => {
    const slices = [
      { kind: 'message' as const, seq: 1, text: 'We decided to use PostgreSQL 16\r\nfor transactional writes.' },
      { kind: 'summary' as const, seq: 5, text: 'Runtime is Node 22.19.0 on macOS arm64.' },
    ]
    const matched = locateUniqueSourceQuote(slices, '“PostgreSQL 16 for transactional writes”')
    expect(matched.status).toBe('matched')
    if (matched.status === 'matched') {
      expect(matched.slice.seq).toBe(1)
      expect(matched.excerpt).toBe('PostgreSQL 16\nfor transactional writes')
    }

    expect(locateUniqueSourceQuote(slices, 'too short').status).toBe('invalid')
    expect(locateUniqueSourceQuote(slices, 'nonexistent requirement phrase').status).toBe('none')

    const duplicated = [
      { kind: 'message' as const, seq: 1, text: 'Runtime is Node 22.19.0 here.' },
      { kind: 'message' as const, seq: 2, text: 'Runtime is Node 22.19.0 there.' },
    ]
    expect(locateUniqueSourceQuote(duplicated, 'Runtime is Node 22.19.0').status).toBe('ambiguous')
  })
})
