import { sha256Json } from './digest.js'
import { utf8Bytes } from './limits.js'

export const MAX_SOURCE_QUOTE_BYTES = 512
export const MAX_EVIDENCE_EXCERPT_BYTES = 512
export const MIN_SOURCE_QUOTE_ASCII_CHARS = 12
export const MIN_SOURCE_QUOTE_CJK_CHARS = 6

const COMBINING_MARK = /^\p{Mark}$/u
const WHITESPACE = /^\s$/u
const CJK_HAN = /\p{Script=Han}/u
const OUTER_QUOTE_PAIRS: readonly (readonly [string, string])[] = [
  ['"', '"'],
  ["'", "'"],
  ['“', '”'],
  ['‘', '’'],
  ['「', '」'],
  ['『', '』'],
  ['`', '`'],
]

export interface RawSpan {
  readonly start: number
  readonly end: number
}

export interface NormalizedWithOffsets {
  readonly text: string
  /** Parallel to UTF-16 code units of `text`; maps each unit back to its raw slice span. */
  readonly spans: readonly RawSpan[]
}

function readCodePoint(text: string, index: number): { readonly ch: string; readonly next: number } {
  const cp = text.codePointAt(index)
  if (cp === undefined) return { ch: '', next: index }
  const width = cp > 0xffff ? 2 : 1
  return { ch: text.slice(index, index + width), next: index + width }
}

/**
 * Normalize text for deterministic `sourceQuote` matching while preserving a
 * UTF-16 offset map back into the unnormalized original string:
 *   1. unify CRLF/CR to LF
 *   2. group base code point + following combining marks and apply NFC per cluster
 *   3. collapse consecutive whitespace runs to one ASCII space
 *   4. trim leading/trailing whitespace
 */
export function normalizeWithOffsetMap(raw: string): NormalizedWithOffsets {
  const out: string[] = []
  const spans: RawSpan[] = []
  let i = 0
  let pendingSpace: RawSpan | undefined
  while (i < raw.length) {
    const first = readCodePoint(raw, i)
    if (WHITESPACE.test(first.ch)) {
      let runEnd = first.next
      while (runEnd < raw.length) {
        const next = readCodePoint(raw, runEnd)
        if (!WHITESPACE.test(next.ch)) break
        runEnd = next.next
      }
      if (out.length > 0) {
        pendingSpace = pendingSpace === undefined
          ? { start: i, end: runEnd }
          : { start: pendingSpace.start, end: runEnd }
      }
      i = runEnd
      continue
    }
    let clusterEnd = first.next
    while (clusterEnd < raw.length) {
      const next = readCodePoint(raw, clusterEnd)
      if (!COMBINING_MARK.test(next.ch)) break
      clusterEnd = next.next
    }
    if (pendingSpace !== undefined) {
      out.push(' ')
      spans.push(pendingSpace)
      pendingSpace = undefined
    }
    const normalizedCluster = raw.slice(i, clusterEnd).normalize('NFC')
    for (let u = 0; u < normalizedCluster.length; u += 1) {
      out.push(normalizedCluster[u]!)
      spans.push({ start: i, end: clusterEnd })
    }
    i = clusterEnd
  }
  return { text: out.join(''), spans }
}

/** Strip balanced outer quotation marks repeatedly after normalization. */
export function stripOuterQuotes(value: string): string {
  let current = value.trim()
  let changed = true
  while (changed && current.length >= 2) {
    changed = false
    for (const [open, close] of OUTER_QUOTE_PAIRS) {
      if (current.startsWith(open) && current.endsWith(close) && current.length > open.length + close.length) {
        current = current.slice(open.length, current.length - close.length).trim()
        changed = true
        break
      }
    }
  }
  return current
}

/** Shared normalization rule for quotes, history slices, and evidence matching. */
export function normalizeEvidenceMatchText(raw: string): string {
  return stripOuterQuotes(normalizeWithOffsetMap(raw).text)
}

/**
 * Guard against trivially short quotes accidentally producing a unique match.
 * Non-whitespace character count must be >= 6 when CJK Han characters appear,
 * or >= 12 otherwise.
 */
export function isEligibleSourceQuote(normalized: string): boolean {
  if (normalized.length === 0) return false
  if (utf8Bytes(normalized) > MAX_SOURCE_QUOTE_BYTES) return false
  const compact = normalized.replace(/\s+/gu, '')
  const codePointCount = [...compact].length
  return CJK_HAN.test(compact)
    ? codePointCount >= MIN_SOURCE_QUOTE_CJK_CHARS
    : codePointCount >= MIN_SOURCE_QUOTE_ASCII_CHARS
}

/** Truncate text safely on UTF-8 byte budget without splitting surrogate pairs. */
export function truncateUtf8Safe(raw: string, maxBytes: number): string {
  if (maxBytes <= 0 || raw.length === 0) return ''
  if (utf8Bytes(raw) <= maxBytes) return raw
  let out = ''
  let bytes = 0
  let i = 0
  while (i < raw.length) {
    const { ch, next } = readCodePoint(raw, i)
    const width = utf8Bytes(ch)
    if (bytes + width > maxBytes) break
    out += ch
    bytes += width
    i = next
  }
  return out
}

/** Sanitize raw matched text into a bounded source excerpt (preserving source wording). */
export function deriveSourceExcerpt(raw: string, start: number, end: number, maxBytes = MAX_EVIDENCE_EXCERPT_BYTES): string {
  const safeStart = Math.max(0, Math.min(raw.length, start))
  const safeEnd = Math.max(safeStart, Math.min(raw.length, end))
  const cleaned = raw
    .slice(safeStart, safeEnd)
    .replace(/\r\n?/gu, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, '')
    .trim()
  if (utf8Bytes(cleaned) <= maxBytes) return cleaned
  const ellipsisBytes = utf8Bytes('…')
  const clipped = truncateUtf8Safe(cleaned, Math.max(0, maxBytes - ellipsisBytes))
  return `${clipped}…`
}

export interface EvidenceDigestInput {
  readonly kind: 'message' | 'compaction-summary'
  readonly sessionId: string
  readonly seq: number
  readonly projectionVersion: 1
  readonly text: string
}

/**
 * Canonical content digest for message and compaction-summary evidence.
 * Deliberately excludes transient clientRefs (`hs-0`, `dd-*`) so read-time
 * integrity checks reproduce the exact digest across requests.
 */
export function canonicalEvidenceDigest(input: EvidenceDigestInput): `sha256:${string}` {
  return sha256Json({
    version: 1,
    kind: input.kind,
    sessionId: input.sessionId,
    seq: input.seq,
    projectionVersion: input.projectionVersion,
    text: normalizeWithOffsetMap(input.text).text,
  })
}

export interface MatchableSourceSlice {
  readonly kind: 'message' | 'summary'
  readonly seq: number
  readonly text: string
}

export type UniqueSourceQuoteMatch<T extends MatchableSourceSlice = MatchableSourceSlice> =
  | {
      readonly status: 'matched'
      readonly slice: T
      readonly rawStart: number
      readonly rawEnd: number
      readonly excerpt: string
    }
  | {
      readonly status: 'invalid' | 'none' | 'ambiguous'
      readonly matches: number
    }

/**
 * Locate `rawQuote` in `slices` using normalized matching and map the unique
 * match back to the raw source span to derive `excerpt`.
 */
export function locateUniqueSourceQuote<T extends MatchableSourceSlice>(
  slices: readonly T[],
  rawQuote: string,
): UniqueSourceQuoteMatch<T> {
  const normalizedQuote = normalizeEvidenceMatchText(rawQuote)
  if (!isEligibleSourceQuote(normalizedQuote)) {
    return { status: 'invalid', matches: 0 }
  }
  const hits: { slice: T; rawStart: number; rawEnd: number; excerpt: string }[] = []
  for (const slice of slices) {
    const mapped = normalizeWithOffsetMap(slice.text)
    const index = mapped.text.indexOf(normalizedQuote)
    if (index === -1) continue
    const endIndex = index + normalizedQuote.length
    const startSpan = mapped.spans[index]
    const endSpan = mapped.spans[endIndex - 1]
    if (startSpan === undefined || endSpan === undefined) continue
    hits.push({
      slice,
      rawStart: startSpan.start,
      rawEnd: endSpan.end,
      excerpt: deriveSourceExcerpt(slice.text, startSpan.start, endSpan.end),
    })
    if (hits.length > 1) {
      return { status: 'ambiguous', matches: hits.length }
    }
  }
  if (hits.length === 0) return { status: 'none', matches: 0 }
  const hit = hits[0]!
  return {
    status: 'matched',
    slice: hit.slice,
    rawStart: hit.rawStart,
    rawEnd: hit.rawEnd,
    excerpt: hit.excerpt,
  }
}
