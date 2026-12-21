import { z } from 'zod'
import { utf8Bytes } from './limits.js'

export const MAX_PROBE_PATH_BYTES = 512
export const MAX_PROBE_CONTAINS_BYTES = 512
export const MAX_SUPERSEDE_CHAIN_DEPTH = 8

export const digestSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/u)

function isSafeRelativeProbePath(value: string): boolean {
  if (value.length === 0 || value.includes('\0')) return false
  if (utf8Bytes(value) > MAX_PROBE_PATH_BYTES) return false
  if (value.startsWith('/') || value.startsWith('\\') || /^[A-Za-z]:/u.test(value)) return false
  const segments = value.split(/[/\\]+/u)
  return segments.every(segment => segment !== '..')
}

export const workspaceRelativePathSchema = z.string().refine(
  isSafeRelativeProbePath,
  'probe path must be a relative workspace path without null bytes or parent traversal (<= 512 UTF-8 bytes)',
)

/** Persistent read-only workspace file probe bound to an environment fact (v4). */
export const validatorSpecSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('workspace.path-exists'),
    path: workspaceRelativePathSchema,
  }).strict(),
  z.object({
    kind: z.literal('workspace.file-digest'),
    path: workspaceRelativePathSchema,
    expectedDigest: digestSchema,
  }).strict(),
  z.object({
    kind: z.literal('workspace.file-contains'),
    path: workspaceRelativePathSchema,
    contains: z.string().min(1).refine(
      value => utf8Bytes(value) <= MAX_PROBE_CONTAINS_BYTES,
      'probe contains text must be <= 512 UTF-8 bytes',
    ),
  }).strict(),
])

export type ValidatorSpecSchema = z.infer<typeof validatorSpecSchema>
export const identifierSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u)
export const clientRefSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u)
export const mutationIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u)

export const charterReviewSchema = z.enum(['pending', 'accepted', 'rejected'])
export const charterLifecycleSchema = z.enum(['current', 'superseded', 'archived'])
export const deliverableProgressSchema = z.enum([
  'not-started',
  'in-progress',
  'blocked',
  'done',
  'cancelled',
])

export const charterVerificationSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unchecked') }).strict(),
  z.object({
    state: z.literal('verified'),
    by: z.enum(['user', 'validator']),
  }).strict(),
  z.object({ state: z.literal('failed'), reason: z.string() }).strict(),
  z.object({ state: z.literal('unavailable'), reason: z.string() }).strict(),
])


export const charterValiditySchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unassessed') }).strict(),
  z.object({ state: z.literal('attested'), atRevision: z.number().int().positive() }).strict(),
  z.object({
    state: z.literal('valid'),
    validator: identifierSchema,
    inputDigest: digestSchema,
    resultDigest: digestSchema.optional(),
    checkedAtRevision: z.number().int().positive(),
  }).strict(),
  z.object({
    state: z.literal('invalid'),
    validator: identifierSchema,
    inputDigest: digestSchema,
    checkedAtRevision: z.number().int().positive(),
    reason: z.string().optional(),
  }).strict(),
  z.object({
    state: z.literal('unknown'),
    validator: identifierSchema,
    inputDigest: digestSchema,
    checkedAtRevision: z.number().int().positive(),
    reason: z.string().optional(),
  }).strict(),
  z.object({
    state: z.literal('stale'),
    previous: z.enum(['attested', 'valid', 'invalid', 'unknown']),
    atRevision: z.number().int().positive(),
  }).strict(),
])

export type CharterValidity = z.infer<typeof charterValiditySchema>
export type CharterEvidence = z.infer<typeof charterEvidenceSchema>

export const charterEvidenceSchema = z.object({
  kind: z.enum(['message', 'compaction-summary', 'workspace-file']),
  sessionId: z.string().max(256).optional(),
  seq: z.number().int().nonnegative().optional(),
  path: z.string().max(1024).optional(),
  projectionVersion: z.number().int().positive(),
  digest: digestSchema,
  excerpt: z.string().optional(),
}).strict()

const itemBase = {
  id: identifierSchema,
  text: z.string(),
  review: charterReviewSchema,
  lifecycle: charterLifecycleSchema,
  verification: charterVerificationSchema,
  validity: charterValiditySchema.optional(),
  evidence: z.array(charterEvidenceSchema).optional(),
  origin: z.enum(['user', 'agent', 'fork']),
  order: z.number().int().nonnegative(),
  createdRevision: z.number().int().positive(),
  supersedes: identifierSchema.optional(),
  supersededBy: identifierSchema.optional(),
  proposalBatchId: identifierSchema.optional(),
  proposedRequires: z.array(identifierSchema).optional(),
  reviewedAtRevision: z.number().int().positive().optional(),
  contentModified: z.boolean().optional(),
}

/**
 * Execution-memory facts (0.4.0 `decision`/`environment`) never participate in
 * the dependency graph: they carry no relation fields at all.
 */
const { proposedRequires: _omittedRelationField, ...factItemBase } = itemBase

/** v3-only marker: the text is a bounded inference, not a verbatim quote. */
const inferredField = { inferred: z.literal(true).optional() } as const

export const invariantItemSchema = z.object({
  kind: z.literal('invariant'),
  ...itemBase,
}).strict()

export const deliverableItemSchema = z.object({
  kind: z.literal('deliverable'),
  ...itemBase,
  progress: deliverableProgressSchema,
  /** Accepted/current prerequisites; see the 0.2 dependency rules. */
  requires: z.array(identifierSchema).optional(),
}).strict()

export const decisionItemSchema = z.object({
  kind: z.literal('decision'),
  ...factItemBase,
  ...inferredField,
}).strict()

export const environmentItemSchema = z.object({
  kind: z.literal('environment'),
  ...factItemBase,
  ...inferredField,
}).strict()

export const agentRoleSchema = z.string().trim().min(1).max(64)

/** v4 fact item variants carrying optional user-pinned, probe, proposedSupersedes, agentRole, and originProjectEntryId fields. */
export const invariantItemV4Schema = z.object({
  kind: z.literal('invariant'),
  ...itemBase,
  inferred: z.literal(true).optional(),
  agentRole: agentRoleSchema.optional(),
  originProjectEntryId: identifierSchema.optional(),
}).strict()

export const decisionItemV4Schema = z.object({
  kind: z.literal('decision'),
  ...factItemBase,
  ...inferredField,
  pinned: z.literal(true).optional(),
  proposedSupersedes: identifierSchema.optional(),
  agentRole: agentRoleSchema.optional(),
  originProjectEntryId: identifierSchema.optional(),
}).strict()

export const environmentItemV4Schema = z.object({
  kind: z.literal('environment'),
  ...factItemBase,
  ...inferredField,
  pinned: z.literal(true).optional(),
  probe: validatorSpecSchema.optional(),
  proposedSupersedes: identifierSchema.optional(),
  agentRole: agentRoleSchema.optional(),
  originProjectEntryId: identifierSchema.optional(),
}).strict()

/**
 * v3-only item variants carrying the `inferred` marker. Kept separate from the
 * v2 schemas so a v3 record can never strict-parse as v2 (the 0.3.x fence
 * input) — the v2 union below must stay inferred-free.
 */
export const invariantItemV3Schema = z.object({
  kind: z.literal('invariant'),
  ...itemBase,
  inferred: z.literal(true).optional(),
}).strict()

export const deliverableItemV3Schema = z.object({
  kind: z.literal('deliverable'),
  ...itemBase,
  inferred: z.literal(true).optional(),
  progress: deliverableProgressSchema,
  requires: z.array(identifierSchema).optional(),
}).strict()

/**
 * The v3 strict item union. Kept separate from the v4 union so a v4 record
 * (`pinned`, `probe`, `proposedSupersedes`) can never strict-parse as v3 —
 * that exact failure drives the 0.4.x future-schema fence.
 */
export const charterItemV3Schema = z.discriminatedUnion('kind', [
  invariantItemV3Schema,
  deliverableItemV3Schema,
  decisionItemSchema,
  environmentItemSchema,
])

export const charterItemSchema = z.discriminatedUnion('kind', [
  invariantItemV4Schema,
  deliverableItemV3Schema,
  decisionItemV4Schema,
  environmentItemV4Schema,
])

/**
 * The v2 strict item union. Kept separate from the v3 union so a v3 record
 * (decision/environment kinds, `inferred`) can never parse as v2 — that exact
 * failure is what drives the 0.3.x future-schema fence.
 */
export const charterItemV2Schema = z.discriminatedUnion('kind', [
  invariantItemSchema,
  deliverableItemSchema,
])

export const charterObjectiveSchema = z.object({
  original: z.object({
    text: z.string(),
    setAtRevision: z.number().int().positive(),
  }).strict(),
  current: z.object({
    text: z.string(),
    setAtRevision: z.number().int().positive(),
    reason: z.string().optional(),
  }).strict(),
}).strict()

export const objectiveProposalSchema = z.object({
  id: identifierSchema,
  text: z.string(),
  origin: z.enum(['user', 'agent', 'fork']),
  review: z.enum(['pending', 'accepted', 'rejected', 'purged']),
  createdRevision: z.number().int().positive(),
  reviewedAtRevision: z.number().int().positive().optional(),
  appliedRevision: z.number().int().positive().optional(),
  textDigest: digestSchema.optional(),
}).strict()

export type ObjectiveProposal = z.infer<typeof objectiveProposalSchema>

export const charterSnapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  objective: charterObjectiveSchema.optional(),
  items: z.array(charterItemSchema),
  promptText: z.string(),
  promptDigest: digestSchema,
  stateDigest: digestSchema,
}).strict()

export const invariantInputSchema = z.object({
  clientRef: clientRefSchema,
  kind: z.literal('invariant'),
  text: z.string(),
  order: z.number().int().nonnegative(),
  origin: z.enum(['user', 'agent', 'fork']).optional(),
  contentModified: z.boolean().optional(),
  inferred: z.literal(true).optional(),
  agentRole: agentRoleSchema.optional(),
  originProjectEntryId: identifierSchema.optional(),
}).strict()

export const deliverableInputSchema = z.object({
  clientRef: clientRefSchema,
  kind: z.literal('deliverable'),
  text: z.string(),
  order: z.number().int().nonnegative(),
  progress: deliverableProgressSchema,
  requires: z.array(identifierSchema).optional(),
  proposedRequires: z.array(identifierSchema).optional(),
  origin: z.enum(['user', 'agent', 'fork']).optional(),
  contentModified: z.boolean().optional(),
  inferred: z.literal(true).optional(),
}).strict()

export const decisionInputSchema = z.object({
  clientRef: clientRefSchema,
  kind: z.literal('decision'),
  text: z.string(),
  order: z.number().int().nonnegative(),
  origin: z.enum(['user', 'agent', 'fork']).optional(),
  contentModified: z.boolean().optional(),
  inferred: z.literal(true).optional(),
  proposedSupersedes: identifierSchema.optional(),
  agentRole: agentRoleSchema.optional(),
  originProjectEntryId: identifierSchema.optional(),
}).strict()

export const environmentInputSchema = z.object({
  clientRef: clientRefSchema,
  kind: z.literal('environment'),
  text: z.string(),
  order: z.number().int().nonnegative(),
  origin: z.enum(['user', 'agent', 'fork']).optional(),
  contentModified: z.boolean().optional(),
  inferred: z.literal(true).optional(),
  proposedSupersedes: identifierSchema.optional(),
  agentRole: agentRoleSchema.optional(),
  originProjectEntryId: identifierSchema.optional(),
}).strict()

export const newItemInputSchema = z.discriminatedUnion('kind', [
  invariantInputSchema,
  deliverableInputSchema,
  decisionInputSchema,
  environmentInputSchema,
])

export const progressProposalSchema = z.object({
  id: identifierSchema,
  itemId: identifierSchema,
  progress: deliverableProgressSchema,
  origin: z.enum(['user', 'agent', 'fork']),
  review: z.enum(['pending', 'accepted', 'rejected']),
  createdRevision: z.number().int().positive(),
  reviewedAtRevision: z.number().int().positive().optional(),
}).strict()

export type ProgressProposal = z.infer<typeof progressProposalSchema>

export const deltaScanReceiptSchema = z.object({
  at: z.number().int().nonnegative(),
  throughSeq: z.number().int().nonnegative(),
  deposited: z.number().int().nonnegative(),
  deduped: z.number().int().nonnegative(),
  empty: z.boolean(),
  reason: z.string().max(256).optional(),
}).strict()

export type DeltaScanReceipt = z.infer<typeof deltaScanReceiptSchema>

/** Bounded per-record delta-draft scan state; all fields optional for lazily migrated records. */
export const deltaDraftStateSchema = z.object({
  watermarkSeq: z.number().int().nonnegative(),
  receipts: z.array(deltaScanReceiptSchema).max(8).optional(),
}).strict()

export type DeltaDraftState = z.infer<typeof deltaDraftStateSchema>

export const charterOpSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('objective.initialize'), text: z.string(), clientRef: clientRefSchema.optional() }).strict(),
  z.object({
    type: z.literal('objective.redirect'),
    text: z.string(),
    // Optional: a redirect without a recorded reason is valid; clients render a
    // localized fallback instead of persisting UI copy in the record.
    reason: z.string().optional(),
  }).strict(),
  z.object({
    type: z.literal('objective.propose'),
    clientRef: clientRefSchema,
    text: z.string(),
  }).strict(),
  z.object({
    type: z.literal('objective.accept'),
    proposalId: identifierSchema,
    reason: z.string().optional(),
  }).strict(),
  z.object({
    type: z.literal('objective.reject'),
    proposalId: identifierSchema,
  }).strict(),
  z.object({
    type: z.literal('objective.purge'),
    proposalId: identifierSchema,
  }).strict(),
  z.object({ type: z.literal('item.add'), item: newItemInputSchema }).strict(),
  z.object({ type: z.literal('item.propose'), item: newItemInputSchema }).strict(),
  z.object({
    type: z.literal('item.edit'),
    itemId: identifierSchema,
    text: z.string().optional(),
    order: z.number().int().nonnegative().optional(),
  }).strict(),
  z.object({ type: z.literal('item.accept'), itemId: identifierSchema }).strict(),
  z.object({ type: z.literal('item.reject'), itemId: identifierSchema }).strict(),
  z.object({ type: z.literal('item.archive'), itemId: identifierSchema }).strict(),
  z.object({ type: z.literal('item.restore'), itemId: identifierSchema }).strict(),
  z.object({
    type: z.literal('item.supersede'),
    itemId: identifierSchema,
    replacement: newItemInputSchema,
  }).strict(),
  z.object({
    type: z.literal('item.purge'),
    itemId: identifierSchema,
    confirmed: z.literal(true),
  }).strict(),
  z.object({
    type: z.literal('deliverable.progress'),
    itemId: identifierSchema,
    progress: deliverableProgressSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.requires'),
    itemId: identifierSchema,
    requires: z.array(identifierSchema),
  }).strict(),
  z.object({
    type: z.literal('item.verification.set'),
    itemId: identifierSchema,
    verification: z.enum(['unchecked', 'verified']),
  }).strict(),
  z.object({
    type: z.literal('item.validity.set'),
    itemId: identifierSchema,
    validity: charterValiditySchema,
    evidence: z.array(charterEvidenceSchema).optional(),
  }).strict(),
  z.object({
    type: z.literal('item.attest'),
    itemId: identifierSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.progressPropose'),
    itemId: identifierSchema,
    progress: deliverableProgressSchema,
    clientRef: clientRefSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.progressAccept'),
    proposalId: identifierSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.progressReject'),
    proposalId: identifierSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.proposeRequires'),
    itemId: identifierSchema,
    requires: z.array(identifierSchema),
  }).strict(),
  z.object({
    type: z.literal('deliverable.requiresResolve'),
    itemId: identifierSchema,
    accept: z.boolean(),
  }).strict(),
  z.object({
    type: z.literal('item.pin'),
    itemId: identifierSchema,
    pinned: z.boolean(),
  }).strict(),
  z.object({
    type: z.literal('item.probe.set'),
    itemId: identifierSchema,
    probe: validatorSpecSchema.nullable(),
  }).strict(),
])

export const charterEditRequestSchema = z.object({
  sessionId: z.string().min(1).max(256),
  mutationId: mutationIdSchema,
  baseRevision: z.number().int().nonnegative(),
  ops: z.array(charterOpSchema).min(1),
  previewDigest: digestSchema.optional(),
}).strict()

export const charterBootstrapApplyRequestSchema = charterEditRequestSchema.extend({
  draftHandle: z.string().min(1).max(256),
  calibrationRunId: z.string().min(1).max(256).optional(),
}).strict()

export type CharterBootstrapApplyRequest = z.infer<typeof charterBootstrapApplyRequestSchema>

export const charterActorSchema = z.object({
  kind: z.enum(['owner', 'user', 'host', 'agent-tool']),
  id: z.string().min(1).max(256).optional(),
}).strict()

export const charterChangeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('objective.initialized') }).strict(),
  z.object({ type: z.literal('objective.redirected') }).strict(),
  z.object({ type: z.literal('item.added'), itemId: identifierSchema }).strict(),
  z.object({
    type: z.literal('item.edited'),
    itemId: identifierSchema,
    fields: z.array(z.enum(['text', 'order'])),
  }).strict(),
  z.object({ type: z.literal('objective.proposed'), proposalId: identifierSchema }).strict(),
  z.object({ type: z.literal('objective.accepted'), proposalId: identifierSchema }).strict(),
  z.object({ type: z.literal('objective.rejected'), proposalId: identifierSchema }).strict(),
  z.object({ type: z.literal('objective.purged'), proposalId: identifierSchema }).strict(),
  z.object({ type: z.literal('item.accepted'), itemId: identifierSchema }).strict(),
  z.object({ type: z.literal('item.rejected'), itemId: identifierSchema }).strict(),
  z.object({ type: z.literal('item.archived'), itemId: identifierSchema }).strict(),
  z.object({ type: z.literal('item.restored'), itemId: identifierSchema }).strict(),
  z.object({
    type: z.literal('item.superseded'),
    itemId: identifierSchema,
    replacementId: identifierSchema,
  }).strict(),
  z.object({ type: z.literal('item.purged'), itemId: identifierSchema }).strict(),
  z.object({
    type: z.literal('deliverable.progressed'),
    itemId: identifierSchema,
    from: deliverableProgressSchema,
    to: deliverableProgressSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.requires.changed'),
    itemId: identifierSchema,
    requires: z.array(identifierSchema),
  }).strict(),
  z.object({
    type: z.literal('item.verification.changed'),
    itemId: identifierSchema,
  }).strict(),
  z.object({
    type: z.literal('item.validity.changed'),
    itemId: identifierSchema,
    state: z.enum(['unassessed', 'attested', 'valid', 'invalid', 'unknown', 'stale']),
  }).strict(),
  z.object({
    type: z.literal('item.attested'),
    itemId: identifierSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.progressProposed'),
    itemId: identifierSchema,
    proposalId: identifierSchema,
    progress: deliverableProgressSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.progressResolved'),
    itemId: identifierSchema,
    proposalId: identifierSchema,
    applied: z.boolean(),
  }).strict(),
  z.object({
    type: z.literal('deliverable.requiresProposed'),
    itemId: identifierSchema,
  }).strict(),
  z.object({
    type: z.literal('deliverable.requiresResolved'),
    itemId: identifierSchema,
    applied: z.boolean(),
  }).strict(),
  z.object({
    type: z.literal('item.pinned'),
    itemId: identifierSchema,
    pinned: z.boolean(),
  }).strict(),
  z.object({
    type: z.literal('item.probe.changed'),
    itemId: identifierSchema,
    bound: z.boolean(),
  }).strict(),
  z.object({ type: z.literal('forked') }).strict(),
])

export const charterReceiptSchema = z.object({
  revision: z.number().int().positive(),
  baseRevision: z.number().int().nonnegative(),
  mutationId: mutationIdSchema,
  requestDigest: digestSchema,
  resultDigest: digestSchema,
  actor: charterActorSchema,
  at: z.number().int().nonnegative(),
  changes: z.array(charterChangeSchema),
}).strict()

export const mutationReceiptSchema = z.object({
  mutationId: mutationIdSchema,
  requestDigest: digestSchema,
  committedRevision: z.number().int().positive(),
  resultDigest: digestSchema,
  ids: z.record(clientRefSchema, identifierSchema),
}).strict()

export const charterIdentitySchema = z.object({
  createdAt: z.number().int().nonnegative(),
  cwd: z.string().optional(),
  parentSession: z.string().optional(),
}).strict()

export const maintenanceKindSchema = z.enum(['initialize', 'restore'])

/**
 * Bounded initialize/restore receipt. Optional in the version-1 record: old
 * records without it stay valid and are never rewritten on startup.
 */
export const charterMaintenanceReceiptSchema = z.object({
  operationId: identifierSchema,
  kind: maintenanceKindSchema,
  requestDigest: digestSchema,
  resultRevision: z.number().int().nonnegative(),
  resultStateDigest: digestSchema,
  sourceRecordDigest: digestSchema.optional(),
  at: z.number().int().nonnegative(),
}).strict()

/** The only record schema version written by this plugin release. */
export const proposalSourceKindSchema = z.enum([
  'manual',
  'message',
  'compaction-summary',
  'agent-tool',
  'history-scan',
  'fork',
  'legacy-unknown',
])

const proposalSourceBaseVariants = [
  z.object({
    kind: z.literal('message'),
    sessionId: z.string().min(1).max(256),
    sessionCreatedAt: z.number().int().nonnegative(),
    projectionVersion: z.number().int().positive(),
    digest: digestSchema,
    seqs: z.array(z.number().int().nonnegative()),
    role: z.enum(['user', 'assistant', 'tool']),
    selection: z.unknown().optional(),
    at: z.number().int().nonnegative().optional(),
  }).strict(),
  z.object({
    kind: z.literal('manual'),
    actor: z.enum(['owner', 'user']),
    at: z.number().int().nonnegative(),
  }).strict(),
  z.object({
    kind: z.literal('compaction-summary'),
    summarySeq: z.number().int().nonnegative(),
    at: z.number().int().nonnegative(),
    sessionId: z.string().max(256).optional(),
    projectionVersion: z.number().int().positive().optional(),
    digest: digestSchema.optional(),
  }).strict(),
  z.object({
    kind: z.literal('agent-tool'),
    toolCallId: identifierSchema,
    projectionVersion: z.number().int().positive().optional(),
    at: z.number().int().nonnegative(),
    digest: digestSchema.optional(),
  }).strict(),
  z.object({
    kind: z.literal('legacy-unknown'),
    originHint: z.enum(['user', 'agent', 'fork']).optional(),
  }).strict(),
  z.object({
    kind: z.literal('fork'),
    parentBatchId: z.string(),
    parentSessionId: z.string().max(256).optional(),
    parentRevision: z.number().int().nonnegative().optional(),
    sourceRefs: z.array(z.object({
      kind: z.enum(['item', 'objective']),
      id: z.string(),
    }).strict()).optional(),
    projectionVersion: z.number().int().positive().optional(),
    digest: digestSchema.optional(),
    at: z.number().int().nonnegative(),
  }).strict(),
] as const

const historyScanProposalSourceSchema = z.object({
  kind: z.literal('history-scan'),
  sessionId: z.string().min(1).max(256),
  sessionCreatedAt: z.number().int().nonnegative(),
  scanRunId: identifierSchema,
  throughSeq: z.number().int().nonnegative(),
  at: z.number().int().nonnegative(),
}).strict()

/** Pre-v4 batch source union (without `history-scan`) for strict v2/v3 parsing. */
export const proposalSourceV3Schema = z.discriminatedUnion('kind', [
  ...proposalSourceBaseVariants,
])

export const proposalSourceSchema = z.discriminatedUnion('kind', [
  ...proposalSourceBaseVariants,
  historyScanProposalSourceSchema,
])

export const proposalCandidateRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('item'), id: identifierSchema }).strict(),
  z.object({ kind: z.literal('objective'), id: identifierSchema }).strict(),
  z.object({
    kind: z.literal('tombstone'),
    candidateKind: z.enum(['item', 'objective']),
    id: identifierSchema,
    disposition: z.enum(['accepted', 'rejected', 'purged']),
    atRevision: z.number().int().positive(),
  }).strict(),
])

export const proposalBatchV3Schema = z.object({
  id: identifierSchema,
  source: proposalSourceV3Schema,
  capturedAtRevision: z.number().int().positive(),
  candidates: z.array(proposalCandidateRefSchema),
})

export const proposalBatchSchema = z.object({
  id: identifierSchema,
  source: proposalSourceSchema,
  capturedAtRevision: z.number().int().positive(),
  candidates: z.array(proposalCandidateRefSchema),
})

export type ProposalSource = z.infer<typeof proposalSourceSchema>
export type ProposalBatch = z.infer<typeof proposalBatchSchema>

export const CHARTER_RECORD_SCHEMA_VERSION = 4 as const

const recordCommon = {
  identity: charterIdentitySchema,
  forkedFrom: z.object({
    sessionId: z.string().min(1),
    revision: z.number().int().nonnegative(),
  }).strict().optional(),
  history: z.array(charterReceiptSchema),
  recentMutations: z.array(mutationReceiptSchema),
  recentMaintenance: z.array(charterMaintenanceReceiptSchema).optional(),
}

/**
 * The v1/v2 snapshot shape (two-kind item union). Kept separate from the v3
 * snapshot so v3-only items fail v1/v2 parsing — that exact strict-parse
 * failure is what triggers the existing future-schema fence in shipped
 * 0.3.x hosts reading a v3 record.
 */
const charterSnapshotPreV3Schema = z.object({
  revision: z.number().int().nonnegative(),
  objective: charterObjectiveSchema.optional(),
  items: z.array(charterItemV2Schema),
  promptText: z.string(),
  promptDigest: digestSchema,
  stateDigest: digestSchema,
}).strict()

/** Read-only v1 shape used to migrate existing records without rewriting them on open. */
export const charterRecordV1Schema = z.object({
  recordSchemaVersion: z.literal(1),
  ...recordCommon,
  current: charterSnapshotPreV3Schema,
}).strict()

/**
 * The published 0.2/0.3.x strict v2 record. Kept as its own schema (with the
 * two-kind v2 item union) so that v3-only shapes fail v2 parsing — that exact
 * strict-parse failure is what triggers the existing future-schema fence in
 * shipped 0.3.x hosts.
 */
export const charterRecordV2Schema = z.object({
  recordSchemaVersion: z.literal(2),
  ...recordCommon,
  current: charterSnapshotPreV3Schema,
  /** Provenance batches and objective proposals are part of the v2 record. */
  proposalBatches: z.array(proposalBatchV3Schema).optional(),
  objectiveProposals: z.array(objectiveProposalSchema).optional(),
}).strict()

export type CharterRecordV2 = z.infer<typeof charterRecordV2Schema>

const charterSnapshotV3Schema = z.object({
  revision: z.number().int().nonnegative(),
  objective: charterObjectiveSchema.optional(),
  items: z.array(charterItemV3Schema),
  promptText: z.string(),
  promptDigest: digestSchema,
  stateDigest: digestSchema,
}).strict()

/**
 * The published 0.4.x strict v3 record. Kept separate from v4 so v4-only
 * fields (`pinned`, `probe`, `proposedSupersedes`, `history-scan`) fail v3
 * parsing and trigger the 0.4.x future-schema read-only fence.
 */
export const charterRecordV3Schema = z.object({
  recordSchemaVersion: z.literal(3),
  ...recordCommon,
  current: charterSnapshotV3Schema,
  proposalBatches: z.array(proposalBatchV3Schema).optional(),
  objectiveProposals: z.array(objectiveProposalSchema).optional(),
  progressProposals: z.array(progressProposalSchema).max(64).optional(),
  deltaWatermarkSeq: z.number().int().nonnegative().optional(),
  deltaScanReceipts: z.array(deltaScanReceiptSchema).max(8).optional(),
}).strict()

export type CharterRecordV3 = z.infer<typeof charterRecordV3Schema>

export const charterRecordSchema = z.object({
  recordSchemaVersion: z.literal(CHARTER_RECORD_SCHEMA_VERSION),
  ...recordCommon,
  current: charterSnapshotSchema,
  proposalBatches: z.array(proposalBatchSchema).optional(),
  objectiveProposals: z.array(objectiveProposalSchema).optional(),
  /** 0.4.0 execution-memory additions (all optional; lazily migrated). */
  progressProposals: z.array(progressProposalSchema).max(64).optional(),
  deltaWatermarkSeq: z.number().int().nonnegative().optional(),
  deltaScanReceipts: z.array(deltaScanReceiptSchema).max(8).optional(),
}).strict()

export const charterRecordArchiveSourceSchema = z.object({
  domain: z.literal('dsh_charter_v1'),
  domainVersion: z.literal(1),
  sessionId: z.string().min(1).max(256),
  lifecycle: z.string().nullable(),
  health: z.enum(['healthy', 'schema-invalid', 'consistency-invalid', 'lifecycle-mismatch']),
  revision: z.number().int().nonnegative().nullable(),
  recordDigest: digestSchema,
}).strict()

export const charterRecordArchiveSchema = z.object({
  format: z.literal('dsh-charter-record'),
  formatVersion: z.literal(1),
  // JS Date has a finite representable range; a larger value would make
  // `new Date(value).toISOString()` throw RangeError in recovery previews.
  exportedAt: z.number().int().nonnegative().max(8_640_000_000_000_000),
  source: charterRecordArchiveSourceSchema,
  /** Raw stored value; validated after payload-digest verification. */
  record: z.unknown(),
  payloadDigest: digestSchema,
}).strict()

export const charterInitializeRequestSchema = z.object({
  sessionId: z.string().min(1).max(256),
  operationId: mutationIdSchema,
  expectedLifecycle: z.string().min(1),
}).strict()

export const charterRestoreRequestSchema = z.object({
  sessionId: z.string().min(1).max(256),
  operationId: mutationIdSchema,
  expectedLifecycle: z.string().min(1),
  expectedTarget: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('absent-unconfirmed') }).strict(),
    z.object({
      kind: z.literal('invalid'),
      reason: z.enum(['schema', 'consistency']),
      recordDigest: digestSchema,
    }).strict(),
  ]),
  archive: z.unknown(),
}).strict()

export type CharterReview = z.infer<typeof charterReviewSchema>
export type CharterLifecycle = z.infer<typeof charterLifecycleSchema>
export type CharterVerification = z.infer<typeof charterVerificationSchema>
export type DeliverableProgress = z.infer<typeof deliverableProgressSchema>
export type InvariantItem = z.infer<typeof invariantItemSchema>
export type DeliverableItem = z.infer<typeof deliverableItemSchema>
export type CharterItem = z.infer<typeof charterItemSchema>
export type CharterObjective = z.infer<typeof charterObjectiveSchema>
export type CharterSnapshot = z.infer<typeof charterSnapshotSchema>
export type NewItemInput = z.infer<typeof newItemInputSchema>
export type CharterOp = z.infer<typeof charterOpSchema>
export type CharterEditRequest = z.infer<typeof charterEditRequestSchema>
export type CharterActor = z.infer<typeof charterActorSchema>
export type CharterChange = z.infer<typeof charterChangeSchema>
export type CharterReceipt = z.infer<typeof charterReceiptSchema>
export type MutationReceipt = z.infer<typeof mutationReceiptSchema>
export type CharterRecord = z.infer<typeof charterRecordSchema>
export type CharterRecordV1 = z.infer<typeof charterRecordV1Schema>
export type MaintenanceKind = z.infer<typeof maintenanceKindSchema>
export type CharterMaintenanceReceipt = z.infer<typeof charterMaintenanceReceiptSchema>
export type CharterRecordArchiveSource = z.infer<typeof charterRecordArchiveSourceSchema>
export type CharterRecordArchive = z.infer<typeof charterRecordArchiveSchema>
export type CharterInitializeRequest = z.infer<typeof charterInitializeRequestSchema>
export type CharterRestoreRequest = z.infer<typeof charterRestoreRequestSchema>
export type CharterRestoreTarget = CharterRestoreRequest['expectedTarget']
