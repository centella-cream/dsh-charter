import { z } from 'zod'
import { sha256Text } from './digest.js'
import { utf8Bytes } from './limits.js'
import {
  charterEvidenceSchema,
  identifierSchema,
  validatorSpecSchema,
  type CharterEvidence,
  type ValidatorSpecSchema,
} from './schemas.js'

export const PROJECT_MEMORY_RECORD_VERSION = 1 as const
export const MAX_PROJECT_MEMORY_ENTRIES = 128
export const MAX_PROJECT_MEMORY_RECORD_BYTES = 192 * 1024
export const MAX_PROJECT_MEMORY_TEXT_BYTES = 1024
export const MAX_PROJECT_KEY_LENGTH = 128

export const projectMemoryKindSchema = z.enum(['invariant', 'decision', 'environment'])
export type ProjectMemoryKind = z.infer<typeof projectMemoryKindSchema>

export const projectAgentRoleSchema = z.string().trim().min(1).max(64)

export const projectMemoryEntrySchema = z.object({
  id: identifierSchema,
  kind: projectMemoryKindSchema,
  text: z.string().min(1).refine(
    value => utf8Bytes(value) <= MAX_PROJECT_MEMORY_TEXT_BYTES,
    'project memory text exceeds 1 KiB',
  ),
  evidence: z.array(charterEvidenceSchema).max(4).optional(),
  probe: validatorSpecSchema.optional(),
  sourceSessionId: z.string().min(1).max(256),
  sourceAgentRole: projectAgentRoleSchema.optional(),
  promotedAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

export type CharterProjectMemoryEntry = z.infer<typeof projectMemoryEntrySchema>

export const projectMemoryRecordSchema = z.object({
  schemaVersion: z.literal(PROJECT_MEMORY_RECORD_VERSION),
  projectKey: z.string().min(1).max(MAX_PROJECT_KEY_LENGTH),
  entries: z.array(projectMemoryEntrySchema).max(MAX_PROJECT_MEMORY_ENTRIES),
  updatedAt: z.number().int().nonnegative(),
}).strict()

export type CharterProjectMemoryRecord = z.infer<typeof projectMemoryRecordSchema>

/**
 * Derive a stable opaque key for a canonical project root path.
 * Never returns the raw filesystem path so records stay safe to share/inspect.
 */
export function normalizeProjectKey(canonicalRootPath: string): string {
  const normalized = canonicalRootPath.normalize('NFC').replace(/\\+/gu, '/').replace(/\/+$/u, '') || '/'
  const digest = sha256Text(normalized).slice('sha256:'.length, 'sha256:'.length + 32)
  return `proj-${digest}`
}

export function normalizeProjectMemoryText(text: string): string {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim().toLowerCase()
}

export function createEmptyProjectMemoryRecord(projectKey: string, now: number): CharterProjectMemoryRecord {
  return {
    schemaVersion: PROJECT_MEMORY_RECORD_VERSION,
    projectKey,
    entries: [],
    updatedAt: now,
  }
}

export interface UpsertProjectMemoryInput {
  readonly id: string
  readonly kind: ProjectMemoryKind
  readonly text: string
  readonly evidence?: readonly CharterEvidence[] | undefined
  readonly probe?: ValidatorSpecSchema | undefined
  readonly sourceSessionId: string
  readonly sourceAgentRole?: string | undefined
  readonly now: number
}

export interface UpsertProjectMemoryOutput {
  readonly record: CharterProjectMemoryRecord
  readonly entry: CharterProjectMemoryEntry
  readonly deduplicated: boolean
}

export function upsertProjectMemoryEntry(
  record: CharterProjectMemoryRecord,
  input: UpsertProjectMemoryInput,
): UpsertProjectMemoryOutput {
  const trimmed = input.text.trim()
  if (trimmed.length === 0) {
    throw new Error('project memory entry text must not be empty')
  }
  if (utf8Bytes(trimmed) > MAX_PROJECT_MEMORY_TEXT_BYTES) {
    throw new Error('project memory entry text exceeds 1 KiB')
  }
  const normalizedInput = normalizeProjectMemoryText(trimmed)
  const existingIndex = record.entries.findIndex(entry =>
    entry.kind === input.kind && normalizeProjectMemoryText(entry.text) === normalizedInput)

  const trimmedRole = input.sourceAgentRole?.trim()
  const boundedEvidence = input.evidence === undefined || input.evidence.length === 0
    ? undefined
    : input.evidence.slice(0, 4).map(ev => ({ ...ev }))
  const boundedProbe = input.kind === 'environment' && input.probe !== undefined
    ? { ...input.probe }
    : undefined

  if (existingIndex >= 0) {
    const existing = record.entries[existingIndex]!
    const updated: CharterProjectMemoryEntry = {
      ...existing,
      text: trimmed,
      ...(boundedEvidence !== undefined ? { evidence: boundedEvidence } : existing.evidence !== undefined ? { evidence: existing.evidence } : {}),
      ...(boundedProbe !== undefined ? { probe: boundedProbe } : existing.probe !== undefined ? { probe: existing.probe } : {}),
      ...(trimmedRole ? { sourceAgentRole: trimmedRole } : existing.sourceAgentRole !== undefined ? { sourceAgentRole: existing.sourceAgentRole } : {}),
      sourceSessionId: input.sourceSessionId,
      updatedAt: input.now,
    }
    const nextEntries = [...record.entries]
    nextEntries[existingIndex] = updated
    const nextRecord: CharterProjectMemoryRecord = {
      ...record,
      entries: nextEntries,
      updatedAt: input.now,
    }
    if (utf8Bytes(JSON.stringify(nextRecord)) > MAX_PROJECT_MEMORY_RECORD_BYTES) {
      throw new Error('project memory record exceeds byte budget')
    }
    return {
      record: nextRecord,
      entry: updated,
      deduplicated: true,
    }
  }

  if (record.entries.length >= MAX_PROJECT_MEMORY_ENTRIES) {
    throw new Error(`project memory exceeds ${MAX_PROJECT_MEMORY_ENTRIES} entries`)
  }

  const created: CharterProjectMemoryEntry = {
    id: input.id,
    kind: input.kind,
    text: trimmed,
    ...(boundedEvidence === undefined ? {} : { evidence: boundedEvidence }),
    ...(boundedProbe === undefined ? {} : { probe: boundedProbe }),
    sourceSessionId: input.sourceSessionId,
    ...(trimmedRole ? { sourceAgentRole: trimmedRole } : {}),
    promotedAt: input.now,
    updatedAt: input.now,
  }
  const nextRecord: CharterProjectMemoryRecord = {
    ...record,
    entries: [created, ...record.entries],
    updatedAt: input.now,
  }
  if (utf8Bytes(JSON.stringify(nextRecord)) > MAX_PROJECT_MEMORY_RECORD_BYTES) {
    throw new Error('project memory record exceeds byte budget')
  }
  return {
    record: nextRecord,
    entry: created,
    deduplicated: false,
  }
}

export function removeProjectMemoryEntry(
  record: CharterProjectMemoryRecord,
  entryId: string,
  now: number,
): { readonly record: CharterProjectMemoryRecord; readonly removed: boolean } {
  const nextEntries = record.entries.filter(entry => entry.id !== entryId)
  if (nextEntries.length === record.entries.length) {
    return { record, removed: false }
  }
  return {
    record: {
      ...record,
      entries: nextEntries,
      updatedAt: now,
    },
    removed: true,
  }
}
