import type { Session } from '@deepseek-ai/dsh-session'
import { compactionSummaryEvent } from '../core/bootstrap.js'
import {
  canonicalEvidenceDigest,
  locateUniqueSourceQuote,
  truncateUtf8Safe,
  type MatchableSourceSlice,
} from '../core/evidence-match.js'
import { utf8Bytes } from '../core/limits.js'
import type { CharterEvidence } from '../core/schemas.js'
import { readSessionEvents } from './session-events.js'

/** Per-slice byte caps frozen by 0.5.0 E0 (#2). */
export const USER_SLICE_MAX_BYTES = 8 * 1_024
export const ASSISTANT_SLICE_MAX_BYTES = 4 * 1_024
export const SUMMARY_SLICE_MAX_BYTES = 4 * 1_024

export interface SessionSourceSlice extends MatchableSourceSlice {
  readonly ref: string
  readonly kind: 'message' | 'summary'
  readonly role: 'user' | 'assistant' | 'summary'
  readonly seq: number
  readonly text: string
}

export interface SessionSourceSliceResult {
  readonly slices: readonly SessionSourceSlice[]
  readonly scannedMessages: number
  readonly scannedAssistantMessages: number
  readonly scannedSummaries: number
  readonly truncated: boolean
  readonly degraded?: string
}

export interface SessionSourceSliceOptions {
  readonly maxMessages: number
  readonly maxTotalBytes: number
  readonly includeAssistantText: boolean
  readonly sourceFilter?: 'messages' | 'summaries' | 'both'
}

function extractTextBlocks(data: unknown): string {
  if (typeof data !== 'object' || data === null) return ''
  const record = data as {
    readonly content?: readonly { readonly type?: string; readonly text?: string }[]
    readonly message?: { readonly content?: readonly { readonly type?: string; readonly text?: string }[] }
  }
  const blocks = Array.isArray(record.content)
    ? record.content
    : Array.isArray(record.message?.content)
      ? record.message.content
      : []
  return blocks
    .filter((block): block is { readonly type: 'text'; readonly text: string } =>
      block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

function clipSliceText(raw: string, maxBytes: number): string {
  if (utf8Bytes(raw) <= maxBytes) return raw
  const ellipsis = '…'
  return `${truncateUtf8Safe(raw, Math.max(0, maxBytes - utf8Bytes(ellipsis)))}${ellipsis}`
}

/**
 * Unified bounded source-slice projector shared by:
 *   - `scanHistory`
 *   - `charter_propose` Host `sourceQuote` reverse lookup
 *   - `evaluateEvidenceIntegrity` read-time verification
 */
export function readSessionSourceSlices(
  session: Session,
  options: SessionSourceSliceOptions,
): SessionSourceSliceResult {
  const cap = Math.max(1, options.maxMessages)
  const byteCap = Math.max(1_024, options.maxTotalBytes)
  const sourceFilter = options.sourceFilter ?? 'both'
  const summarySlices: SessionSourceSlice[] = []
  const messageSlices: SessionSourceSlice[] = []
  let truncated = false
  let bytes = 0
  let degraded: string | undefined
  let scannedMessages = 0
  let scannedAssistantMessages = 0
  let scannedSummaries = 0

  let events: ReturnType<typeof readSessionEvents> = []
  try {
    events = readSessionEvents(session)
  } catch (error) {
    return {
      slices: [],
      scannedMessages: 0,
      scannedAssistantMessages: 0,
      scannedSummaries: 0,
      truncated: false,
      degraded: `session events unavailable: ${error instanceof Error ? error.message : String(error)}`,
    }
  }

  // Compaction summaries (always readable mandatory source; keep the latest `cap`).
  if (sourceFilter !== 'messages') {
    const summaryCandidates: { seq: number; text: string }[] = []
    for (const event of events) {
      const parsed = compactionSummaryEvent({
        type: event.type,
        seq: event.seq,
        time: event.time,
        data: event.data,
      })
      if (parsed === undefined) continue
      summaryCandidates.push({
        seq: event.seq,
        text: clipSliceText(parsed.text, SUMMARY_SLICE_MAX_BYTES),
      })
    }
    const keptSummaries: SessionSourceSlice[] = []
    for (let index = summaryCandidates.length - 1; index >= 0; index -= 1) {
      if (scannedSummaries >= cap) { truncated = true; break }
      const entry = summaryCandidates[index]!
      const size = utf8Bytes(entry.text)
      if (bytes + size > byteCap) { truncated = true; break }
      bytes += size
      keptSummaries.push({
        ref: `s-${entry.seq}`,
        kind: 'summary',
        role: 'summary',
        seq: entry.seq,
        text: entry.text,
      })
      scannedSummaries += 1
    }
    summarySlices.push(...keptSummaries.reverse())
  }

  // User messages (up to 8 KiB each) and optional bounded assistant text (4 KiB each).
  const candidateEvents: { event: (typeof events)[number]; role: 'user' | 'assistant'; text: string }[] = []
  let assistantUnavailable = false
  if (sourceFilter !== 'summaries') {
    for (const event of events) {
      if (event.type === 'user/message') {
        const data = event.data as { source?: { kind?: string } }
        if (data.source?.kind !== 'user') continue
        const text = extractTextBlocks(event.data)
        if (text.length === 0) continue
        candidateEvents.push({ event, role: 'user', text })
        continue
      }
      if (options.includeAssistantText && event.type === 'assistant/message') {
        try {
          const text = extractTextBlocks(event.data)
          if (text.length === 0) continue
          candidateEvents.push({ event, role: 'assistant', text })
        } catch {
          assistantUnavailable = true
        }
      }
    }
  }
  if (assistantUnavailable) {
    degraded = 'assistant message projection unavailable; falling back to user and summary slices'
  }

  if (sourceFilter !== 'summaries') {
    const newest = candidateEvents.slice(-cap)
    if (candidateEvents.length > newest.length) truncated = true
    for (const entry of [...newest].reverse()) {
      if (scannedMessages + scannedAssistantMessages + scannedSummaries >= cap) {
        truncated = true
        break
      }
      const maxBytes = entry.role === 'user' ? USER_SLICE_MAX_BYTES : ASSISTANT_SLICE_MAX_BYTES
      const text = clipSliceText(entry.text, maxBytes)
      const size = utf8Bytes(text)
      if (bytes + size > byteCap) { truncated = true; break }
      bytes += size
      messageSlices.push({
        ref: `${entry.role === 'user' ? 'm' : 'a'}-${entry.event.seq}`,
        kind: 'message',
        role: entry.role,
        seq: entry.event.seq,
        text,
      })
      if (entry.role === 'user') scannedMessages += 1
      else scannedAssistantMessages += 1
    }
  }

  const combined = sourceFilter === 'messages'
    ? messageSlices.reverse()
    : sourceFilter === 'summaries'
      ? summarySlices
      : [...summarySlices, ...messageSlices.reverse()].sort((left, right) => left.seq - right.seq)
  return {
    slices: combined,
    scannedMessages,
    scannedAssistantMessages,
    scannedSummaries,
    truncated,
    ...(degraded === undefined ? {} : { degraded }),
  }
}

export type SourceEvidenceLookup = (
  kind: 'message' | 'compaction-summary',
  seq: number,
) => { readonly text: string; readonly sessionId: string } | undefined

/** Build an O(1) lookup table keyed by `${evidenceKind}:${seq}` for integrity checks. */
export function buildSourceEvidenceLookup(
  sessionId: string,
  slices: readonly SessionSourceSlice[],
): SourceEvidenceLookup {
  const index = new Map<string, string>()
  for (const slice of slices) {
    const keyKind = slice.kind === 'summary' ? 'compaction-summary' : 'message'
    index.set(`${keyKind}:${slice.seq}`, slice.text)
  }
  return (kind, seq) => {
    const text = index.get(`${kind}:${seq}`)
    return text === undefined ? undefined : { text, sessionId }
  }
}

/** Build canonical evidence for a slice (never mixes in transient clientRef). */
export function buildCanonicalEvidenceForSlice(
  sessionId: string,
  slice: Pick<SessionSourceSlice, 'kind' | 'seq' | 'text'>,
  excerpt: string,
): CharterEvidence {
  const evidenceKind: 'message' | 'compaction-summary' = slice.kind === 'summary'
    ? 'compaction-summary'
    : 'message'
  return {
    kind: evidenceKind,
    sessionId,
    seq: slice.seq,
    projectionVersion: 1,
    digest: canonicalEvidenceDigest({
      kind: evidenceKind,
      sessionId,
      seq: slice.seq,
      projectionVersion: 1,
      text: slice.text,
    }),
    excerpt,
  }
}

/** Host-side unique reverse lookup for `charter_propose.items[].sourceQuote`. */
export function resolveUniqueSourceQuoteEvidence(
  session: Session,
  rawQuote: string,
  options: Omit<SessionSourceSliceOptions, 'sourceFilter'>,
): { readonly evidence?: CharterEvidence; readonly status: 'matched' | 'invalid' | 'none' | 'ambiguous'; readonly matches: number } {
  const pool = readSessionSourceSlices(session, { ...options, sourceFilter: 'both' })
  const match = locateUniqueSourceQuote(pool.slices, rawQuote)
  if (match.status !== 'matched') {
    return { status: match.status, matches: match.matches }
  }
  return {
    status: 'matched',
    matches: 1,
    evidence: buildCanonicalEvidenceForSlice(session.id, match.slice, match.excerpt),
  }
}
