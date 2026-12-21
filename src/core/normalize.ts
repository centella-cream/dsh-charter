import { charterError } from './errors.js'
import {
  charterEditRequestSchema,
  type CharterEditRequest,
  type CharterOp,
  type NewItemInput,
} from './schemas.js'

const UNSAFE_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u

export type UserTextIssue = 'empty' | 'control' | 'surrogate'

export interface UserTextInspection {
  /** NFC-normalized, CRLF-normalized, trimmed text. */
  readonly value: string
  readonly issue: UserTextIssue | undefined
}

/** Browser-safe validation shared by the Host normalizer and the client editor. */
export function inspectUserText(input: string): UserTextInspection {
  const value = input.replace(/\r\n?/gu, '\n').normalize('NFC').trim()
  if (value.length === 0) return { value, issue: 'empty' }
  if (UNSAFE_CONTROL.test(value)) return { value, issue: 'control' }
  if (hasUnpairedSurrogate(value)) return { value, issue: 'surrogate' }
  return { value, issue: undefined }
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = value.charCodeAt(index + 1)
      if (!(next >= 0xDC00 && next <= 0xDFFF)) return true
      index += 1
      continue
    }
    if (code >= 0xDC00 && code <= 0xDFFF) return true
  }
  return false
}

export function normalizeUserText(input: string, field: string): string {
  const { value, issue } = inspectUserText(input)
  if (issue === 'empty') throw charterError('INVALID_ARGUMENT', `${field} must not be empty`)
  if (issue === 'control') {
    throw charterError('INVALID_ARGUMENT', `${field} contains unsupported control characters`)
  }
  if (issue === 'surrogate') {
    throw charterError('INVALID_ARGUMENT', `${field} contains invalid Unicode`)
  }
  return value
}

function normalizeNewItem(input: NewItemInput): NewItemInput {
  const base = {
    clientRef: input.clientRef,
    text: normalizeUserText(input.text, `item ${input.clientRef}`),
    order: input.order,
    ...(input.origin === undefined ? {} : { origin: input.origin }),
    ...(input.contentModified === true ? { contentModified: true } : {}),
    ...(input.inferred === true ? { inferred: true as const } : {}),
  }
  if (input.kind === 'invariant') {
    return {
      kind: 'invariant',
      ...base,
      ...(input.agentRole === undefined ? {} : { agentRole: input.agentRole }),
      ...(input.originProjectEntryId === undefined ? {} : { originProjectEntryId: input.originProjectEntryId }),
    }
  }
  if (input.kind === 'decision' || input.kind === 'environment') {
    return {
      kind: input.kind,
      ...base,
      ...(input.proposedSupersedes === undefined ? {} : { proposedSupersedes: input.proposedSupersedes }),
      ...(input.agentRole === undefined ? {} : { agentRole: input.agentRole }),
      ...(input.originProjectEntryId === undefined ? {} : { originProjectEntryId: input.originProjectEntryId }),
    }
  }
  return {
    kind: 'deliverable',
    ...base,
    progress: input.progress,
    ...(input.requires === undefined ? {} : { requires: normalizeRequires(input.requires) }),
    ...(input.proposedRequires === undefined ? {} : { proposedRequires: normalizeRequires(input.proposedRequires) }),
  }
}

function normalizeRequires(requires: readonly string[]): string[] {
  if (new Set(requires).size !== requires.length) {
    throw charterError('INVALID_ARGUMENT', 'duplicate prerequisite IDs are not allowed')
  }
  return [...requires].sort()
}

function normalizeOp(op: CharterOp): CharterOp {
  switch (op.type) {
    case 'objective.initialize':
      return {
        type: op.type,
        text: normalizeUserText(op.text, 'objective'),
        ...(op.clientRef === undefined ? {} : { clientRef: op.clientRef }),
      }
    case 'objective.redirect':
      return {
        type: op.type,
        text: normalizeUserText(op.text, 'objective'),
        ...(op.reason === undefined
          ? {}
          : { reason: normalizeUserText(op.reason, 'redirect reason') }),
      }
    case 'objective.propose':
      return { ...op, text: normalizeUserText(op.text, 'objective proposal') }
    case 'objective.accept':
      return {
        ...op,
        ...(op.reason === undefined ? {} : { reason: normalizeUserText(op.reason, 'acceptance reason') }),
      }
    case 'objective.reject':
    case 'objective.purge':
      return op
    case 'item.add':
    case 'item.propose':
      return { type: op.type, item: normalizeNewItem(op.item) }
    case 'item.edit': {
      if (op.text === undefined && op.order === undefined) {
        throw charterError('INVALID_ARGUMENT', `item.edit for ${op.itemId} has no changes`)
      }
      return {
        type: op.type,
        itemId: op.itemId,
        ...(op.text === undefined ? {} : { text: normalizeUserText(op.text, `item ${op.itemId}`) }),
        ...(op.order === undefined ? {} : { order: op.order }),
      }
    }
    case 'item.supersede':
      return {
        type: op.type,
        itemId: op.itemId,
        replacement: normalizeNewItem(op.replacement),
      }
    case 'item.accept':
    case 'item.reject':
    case 'item.archive':
    case 'item.restore':
    case 'item.purge':
    case 'deliverable.progress':
      return op
    case 'deliverable.requires':
      return { ...op, requires: normalizeRequires(op.requires) }
    case 'item.verification.set':
      return op
    case 'item.validity.set':
      return op
    case 'item.attest':
      return op
    case 'deliverable.progressPropose':
      return {
        type: op.type,
        itemId: op.itemId,
        progress: op.progress,
        clientRef: op.clientRef,
      }
    case 'deliverable.progressAccept':
    case 'deliverable.progressReject':
      return op
    case 'deliverable.proposeRequires':
      return { type: op.type, itemId: op.itemId, requires: normalizeRequires(op.requires) }
    case 'deliverable.requiresResolve':
    case 'item.pin':
    case 'item.probe.set':
      return op
  }
}

export function normalizeEditRequest(input: unknown): CharterEditRequest {
  const parsed = charterEditRequestSchema.safeParse(input)
  if (!parsed.success) {
    throw charterError('INVALID_ARGUMENT', `invalid charter edit request: ${parsed.error.message}`)
  }
  return {
    sessionId: parsed.data.sessionId,
    mutationId: parsed.data.mutationId,
    baseRevision: parsed.data.baseRevision,
    ops: parsed.data.ops.map(normalizeOp),
    ...(parsed.data.previewDigest === undefined ? {} : { previewDigest: parsed.data.previewDigest }),
  }
}

export function clientRefsOf(ops: readonly CharterOp[]): readonly string[] {
  const refs: string[] = []
  for (const op of ops) {
    if (op.type === 'item.add') refs.push(op.item.clientRef)
    // A history-import overflow candidate keeps its own clientRef: the Host
    // must mint an id for it exactly like for an active item, otherwise the
    // atomic batch fails with INVALID_REFERENCE.
    if (op.type === 'item.propose') refs.push(op.item.clientRef)
    if (op.type === 'item.supersede') refs.push(op.replacement.clientRef)
    if (op.type === 'objective.propose') refs.push(op.clientRef)
    if (op.type === 'deliverable.progressPropose') refs.push(op.clientRef)
  }
  const unique = new Set(refs)
  if (unique.size !== refs.length) {
    throw charterError('INVALID_ARGUMENT', 'clientRef values must be unique within one edit')
  }
  return refs
}
