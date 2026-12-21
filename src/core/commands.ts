import { charterError } from './errors.js'
import {
  MAX_SUPERSEDE_CHAIN_DEPTH,
  type CharterChange,
  type CharterItem,
  type CharterOp,
  type CharterSnapshot,
  type NewItemInput,
  type ObjectiveProposal,
  type ProgressProposal,
  type CharterEvidence,
} from './schemas.js'
import { buildSnapshotUnchecked } from './render.js'
import { PROMPT_MAX_DECISIONS, PROMPT_MAX_PINNED_ENVIRONMENTS } from './prompt.js'
import { supersedeChainDepth, validateState } from './state.js'
import { validateDependencyGraph, canonicalRequires } from './dependencies.js'
import { isStandingItem } from './items.js'
import type { CharterLimits } from './limits.js'
import { sha256Text } from './digest.js'

export interface ApplyOpsInput {
  readonly snapshot: CharterSnapshot
  readonly ops: readonly CharterOp[]
  readonly ids: Readonly<Record<string, string>>
  readonly nextRevision: number
  readonly limits: CharterLimits
  readonly origin?: 'user' | 'agent'
  readonly objectiveProposals?: readonly ObjectiveProposal[]
  readonly progressProposals?: readonly ProgressProposal[]
  readonly proposalBatchId?: string
  readonly activeProposalBatchId?: string
  /** Host-only provenance attachments; never accepted from the wire. */
  readonly hostAttachments?: {
    readonly evidenceByClientRef?: Readonly<Record<string, readonly CharterEvidence[]>>
  }
}

export interface ApplyOpsOutput {
  readonly snapshot: CharterSnapshot
  readonly changes: readonly CharterChange[]
  readonly objectiveProposals: readonly ObjectiveProposal[]
  readonly progressProposals: readonly ProgressProposal[]
}

function copyItem(item: CharterItem): CharterItem {
  return item.kind === 'deliverable' ? { ...item, progress: item.progress } : { ...item }
}

/** Core callers may pass an explicit origin; Host edits overwrite it from provenance. */
function itemFromInput(
  input: NewItemInput,
  id: string,
  revision: number,
  origin: 'user' | 'agent',
  links?: { readonly supersedes?: string; readonly proposalBatchId?: string },
  evidence?: readonly CharterEvidence[],
): CharterItem {
  const common = {
    id,
    text: input.text,
    review: origin === 'user' ? 'accepted' as const : 'pending' as const,
    lifecycle: 'current' as const,
    verification: { state: 'unchecked' as const },
    validity: { state: 'unassessed' as const },
    origin: input.origin ?? origin,
    order: input.order,
    createdRevision: revision,
    ...(evidence === undefined || evidence.length === 0 ? {} : { evidence: [...evidence] }),
    ...links?.supersedes === undefined ? {} : { supersedes: links.supersedes },
    ...links?.proposalBatchId === undefined ? {} : { proposalBatchId: links.proposalBatchId },
    ...(input.contentModified === true ? { contentModified: true } : {}),
    ...(input.inferred === true ? { inferred: true as const } : {}),
  }
  if (input.kind === 'invariant') {
    return {
      kind: 'invariant',
      ...common,
      ...(input.agentRole === undefined ? {} : { agentRole: input.agentRole }),
      ...(input.originProjectEntryId === undefined ? {} : { originProjectEntryId: input.originProjectEntryId }),
    }
  }
  if (input.kind === 'decision' || input.kind === 'environment') {
    return {
      kind: input.kind,
      ...common,
      ...(input.proposedSupersedes === undefined ? {} : { proposedSupersedes: input.proposedSupersedes }),
      ...(input.agentRole === undefined ? {} : { agentRole: input.agentRole }),
      ...(input.originProjectEntryId === undefined ? {} : { originProjectEntryId: input.originProjectEntryId }),
    }
  }
  return {
    kind: 'deliverable',
    ...common,
    progress: input.progress,
    ...(input.requires === undefined ? {} : { requires: [...input.requires] }),
    ...(input.proposedRequires === undefined ? {} : { proposedRequires: [...input.proposedRequires] }),
  }
}

function requireItem(items: Map<string, CharterItem>, id: string): CharterItem {
  const item = items.get(id)
  if (item === undefined) throw charterError('NOT_FOUND', `charter item ${id} does not exist`)
  return item
}

function requireMappedId(ids: Readonly<Record<string, string>>, clientRef: string): string {
  const id = ids[clientRef]
  if (id === undefined) {
    throw charterError('INVALID_REFERENCE', `no host id was minted for clientRef ${clientRef}`)
  }
  return id
}

function assertEditable(item: CharterItem): void {
  if (item.lifecycle !== 'current' || (item.review !== 'pending' && item.review !== 'accepted')) {
    throw charterError('INVALID_TRANSITION', `item ${item.id} cannot be edited in its current state`)
  }
}

/**
 * P1-6 escape hatch: a pending or accepted item must never hold proposed
 * prerequisites that reference an item that just left the lifecycle (reject /
 * archive / supersede / purge). Stripping the dangling proposals keeps every
 * lifecycle op available regardless of agent-proposed relations.
 */
function stripProposedReferencesTo(items: Map<string, CharterItem>, removedId: string): void {
  for (const [id, item] of items) {
    if (id === removedId) continue
    if (item.kind === 'deliverable') {
      if (item.proposedRequires === undefined || !item.proposedRequires.includes(removedId)) continue
      const { proposedRequires: _stripped, ...rest } = item
      items.set(id, rest as CharterItem)
      continue
    }
    if ((item.kind === 'decision' || item.kind === 'environment') && item.proposedSupersedes === removedId) {
      const { proposedSupersedes: _stripped, ...rest } = item
      items.set(id, rest as CharterItem)
    }
  }
}

function resolveProposedRequires(
  item: NewItemInput,
  ids: Readonly<Record<string, string>>,
): NewItemInput {
  if (item.kind !== 'deliverable' || item.proposedRequires === undefined) return item
  return {
    ...item,
    proposedRequires: item.proposedRequires.map(id => ids[id] ?? id),
  }
}

function reorderAccepts(
  ops: readonly CharterOp[],
  items: ReadonlyMap<string, CharterItem>,
): CharterOp[] {
  const accepts = ops.filter((op): op is Extract<CharterOp, { type: 'item.accept' }> => op.type === 'item.accept')
  if (accepts.length < 2) return [...ops]
  const acceptIds = new Set(accepts.map(op => op.itemId))
  const dependencies = new Map<string, string[]>()
  for (const op of accepts) {
    const item = items.get(op.itemId)
    const proposed = item?.kind === 'deliverable' ? item.proposedRequires ?? [] : []
    dependencies.set(op.itemId, proposed.filter(id => acceptIds.has(id)))
  }
  const ordered: string[] = []
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string): void => {
    if (visited.has(id)) return
    if (visiting.has(id)) throw charterError('INVALID_CHANGE_SET', 'proposed prerequisite acceptance contains a cycle')
    visiting.add(id)
    for (const dependency of dependencies.get(id) ?? []) visit(dependency)
    visiting.delete(id)
    visited.add(id)
    ordered.push(id)
  }
  for (const op of accepts) visit(op.itemId)
  const byId = new Map(ordered.map((id, index) => [id, index]))
  const sorted = [...accepts].sort((left, right) => byId.get(left.itemId)! - byId.get(right.itemId)!)
  let cursor = 0
  return ops.map(op => op.type === 'item.accept' ? sorted[cursor++]! : op)
}

export function applyOps(input: ApplyOpsInput): ApplyOpsOutput {
  if (input.nextRevision !== input.snapshot.revision + 1) {
    throw charterError('INVALID_ARGUMENT', 'nextRevision must advance exactly once')
  }
  if (input.ops.length === 0 || input.ops.length > input.limits.maxOps) {
    throw charterError('QUOTA_EXCEEDED', `one edit must contain 1-${input.limits.maxOps} operations`)
  }

  let objective = input.snapshot.objective
  const objectiveProposals = new Map((input.objectiveProposals ?? []).map(proposal => [proposal.id, { ...proposal }]))
  const progressProposals = new Map((input.progressProposals ?? []).map(proposal => [proposal.id, { ...proposal }]))
  const items = new Map(input.snapshot.items.map(item => [item.id, copyItem(item)]))
  const originalProposedSupersedes = new Map<string, string>()
  for (const item of items.values()) {
    if ((item.kind === 'decision' || item.kind === 'environment') && item.proposedSupersedes !== undefined) {
      originalProposedSupersedes.set(item.id, item.proposedSupersedes)
    }
  }
  const acceptedSupersedeTargets = new Set<string>()
  const ops = reorderAccepts(input.ops, items)
  const changes: CharterChange[] = []
  const purgeIds = new Set(
    input.ops.filter((op): op is Extract<CharterOp, { type: 'item.purge' }> => op.type === 'item.purge')
      .map(op => op.itemId),
  )
  const nonPurgeTargets = new Set<string>()
  for (const op of input.ops) {
    if ('itemId' in op && op.type !== 'item.purge') nonPurgeTargets.add(op.itemId)
  }
  for (const id of purgeIds) {
    if (nonPurgeTargets.has(id)) {
      throw charterError('INVALID_ARGUMENT', `item ${id} cannot be purged and otherwise edited in one batch`)
    }
  }

  const acceptedObjectiveProposals = input.ops.filter(op => op.type === 'objective.accept')
  if (acceptedObjectiveProposals.length > 1) {
    throw charterError('INVALID_ARGUMENT', 'one Change Set may accept at most one objective proposal')
  }
  if (acceptedObjectiveProposals.length > 0 && input.ops.some(op =>
    op.type === 'objective.initialize' || op.type === 'objective.redirect')) {
    throw charterError('INVALID_ARGUMENT', 'an accepted objective proposal cannot be combined with a direct objective edit')
  }

  const origin = input.origin ?? 'user'
  for (const op of ops) {
    switch (op.type) {
      case 'objective.initialize': {
        if (objective !== undefined) {
          throw charterError('INVALID_TRANSITION', 'the original objective is already initialized')
        }
        objective = {
          original: { text: op.text, setAtRevision: input.nextRevision },
          current: { text: op.text, setAtRevision: input.nextRevision },
        }
        changes.push({ type: 'objective.initialized' })
        break
      }
      case 'objective.redirect': {
        if (objective === undefined) {
          throw charterError('INVALID_TRANSITION', 'the objective must be initialized before it can be redirected')
        }
        if (objective.current.text === op.text) {
          throw charterError('INVALID_TRANSITION', 'the redirected objective is unchanged')
        }
        objective = {
          original: objective.original,
          current: {
            text: op.text,
            setAtRevision: input.nextRevision,
            ...(op.reason === undefined ? {} : { reason: op.reason }),
          },
        }
        changes.push({ type: 'objective.redirected' })
        break
      }
      case 'objective.propose': {
        const id = requireMappedId(input.ids, op.clientRef)
        if (objectiveProposals.has(id)) throw charterError('INVALID_REFERENCE', `minted proposal id ${id} already exists`)
        objectiveProposals.set(id, {
          id,
          text: op.text,
          origin,
          review: 'pending',
          createdRevision: input.nextRevision,
        })
        changes.push({ type: 'objective.proposed', proposalId: id })
        break
      }
      case 'objective.accept': {
        const proposal = objectiveProposals.get(op.proposalId)
        if (proposal === undefined) throw charterError('NOT_FOUND', `objective proposal ${op.proposalId} does not exist`)
        if (proposal.review !== 'pending') {
          throw charterError('INVALID_TRANSITION', `objective proposal ${proposal.id} is not pending`)
        }
        if (objective === undefined) {
          objective = {
            original: { text: proposal.text, setAtRevision: input.nextRevision },
            current: { text: proposal.text, setAtRevision: input.nextRevision },
          }
          changes.push({ type: 'objective.initialized' })
        } else {
          if (op.reason === undefined) {
            throw charterError('INVALID_TRANSITION', 'accepting an objective proposal over an existing objective requires a reason')
          }
          if (objective.current.text === proposal.text) {
            throw charterError('INVALID_TRANSITION', 'the accepted objective proposal is unchanged')
          }
          objective = {
            original: objective.original,
            current: {
              text: proposal.text,
              setAtRevision: input.nextRevision,
              reason: op.reason,
            },
          }
          changes.push({ type: 'objective.redirected' })
        }
        objectiveProposals.set(proposal.id, {
          ...proposal,
          text: '',
          review: 'accepted',
          reviewedAtRevision: input.nextRevision,
          appliedRevision: input.nextRevision,
          textDigest: sha256Text(proposal.text),
        })
        changes.push({ type: 'objective.accepted', proposalId: proposal.id })
        break
      }
      case 'objective.reject': {
        const proposal = objectiveProposals.get(op.proposalId)
        if (proposal === undefined) throw charterError('NOT_FOUND', `objective proposal ${op.proposalId} does not exist`)
        if (proposal.review !== 'pending') {
          throw charterError('INVALID_TRANSITION', `objective proposal ${proposal.id} is not pending`)
        }
        objectiveProposals.set(proposal.id, {
          ...proposal,
          review: 'rejected',
          reviewedAtRevision: input.nextRevision,
        })
        changes.push({ type: 'objective.rejected', proposalId: proposal.id })
        break
      }
      case 'objective.purge': {
        const proposal = objectiveProposals.get(op.proposalId)
        if (proposal === undefined) throw charterError('NOT_FOUND', `objective proposal ${op.proposalId} does not exist`)
        if (proposal.review === 'pending') {
          throw charterError('INVALID_TRANSITION', 'a pending objective proposal must be rejected before purge')
        }
        objectiveProposals.set(proposal.id, {
          ...proposal,
          text: '',
          review: 'purged',
          reviewedAtRevision: input.nextRevision,
          textDigest: proposal.textDigest ?? sha256Text(proposal.text),
        })
        changes.push({ type: 'objective.purged', proposalId: proposal.id })
        break
      }
      case 'item.add': {
        if ((op.item.kind === 'decision' || op.item.kind === 'environment') && op.item.proposedSupersedes !== undefined) {
          throw charterError('INVALID_ARGUMENT', 'proposedSupersedes is only allowed on item.propose')
        }
        const id = requireMappedId(input.ids, op.item.clientRef)
        if (items.has(id)) throw charterError('INVALID_REFERENCE', `minted item id ${id} already exists`)
        items.set(id, itemFromInput(resolveProposedRequires(op.item, input.ids), id, input.nextRevision, origin, {
          ...(input.activeProposalBatchId === undefined ? {} : { proposalBatchId: input.activeProposalBatchId }),
        }, input.hostAttachments?.evidenceByClientRef?.[op.item.clientRef]))
        changes.push({ type: 'item.added', itemId: id })
        break
      }
      case 'item.propose': {
        const id = requireMappedId(input.ids, op.item.clientRef)
        if (items.has(id)) throw charterError('INVALID_REFERENCE', `minted item id ${id} already exists`)
        if ((op.item.kind === 'decision' || op.item.kind === 'environment') && op.item.proposedSupersedes !== undefined) {
          const target = items.get(op.item.proposedSupersedes)
          if (target === undefined || target.kind !== op.item.kind
            || target.review !== 'accepted' || target.lifecycle !== 'current') {
            throw charterError('INVALID_CHANGE_SET', `proposedSupersedes target ${op.item.proposedSupersedes} is not an active same-kind item`)
          }
          if (supersedeChainDepth(items, target.id) >= MAX_SUPERSEDE_CHAIN_DEPTH) {
            throw charterError('INVALID_TRANSITION', `target ${target.id} has reached the max supersede chain depth ${MAX_SUPERSEDE_CHAIN_DEPTH}`)
          }
        }
        // A proposal is always pending, even when a user imported it from history.
        items.set(id, itemFromInput(resolveProposedRequires(op.item, input.ids), id, input.nextRevision, 'agent', {
          ...(input.proposalBatchId === undefined ? {} : { proposalBatchId: input.proposalBatchId }),
        }, input.hostAttachments?.evidenceByClientRef?.[op.item.clientRef]))
        changes.push({ type: 'item.added', itemId: id })
        break
      }
      case 'item.edit': {
        const item = requireItem(items, op.itemId)
        assertEditable(item)
        const nextText = op.text ?? item.text
        const nextOrder = op.order ?? item.order
        if (nextText === item.text && nextOrder === item.order) {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is unchanged`)
        }
        const fields: ('text' | 'order')[] = []
        if (nextText !== item.text) fields.push('text')
        if (nextOrder !== item.order) fields.push('order')
        items.set(item.id, {
          ...item,
          text: nextText,
          order: nextOrder,
          verification: nextText === item.text ? item.verification : { state: 'unchecked' },
          ...(nextText !== item.text && item.validity !== undefined
            && item.validity.state !== 'unassessed' && item.validity.state !== 'stale'
            ? { validity: { state: 'stale' as const, previous: item.validity.state, atRevision: input.nextRevision } }
            : {}),
        })
        changes.push({ type: 'item.edited', itemId: item.id, fields })
        break
      }
      case 'item.accept': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'pending' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not a pending proposal`)
        }
        const originalTarget = originalProposedSupersedes.get(item.id)
        if (originalTarget !== undefined && acceptedSupersedeTargets.has(originalTarget)) {
          throw charterError(
            'INVALID_CHANGE_SET',
            `item ${item.id} competes with another accepted replacement for ${originalTarget} in the same Change Set`,
          )
        }
        if ((item.kind === 'decision' || item.kind === 'environment') && item.proposedSupersedes !== undefined) {
          const targetId = item.proposedSupersedes
          const target = items.get(targetId)
          if (target === undefined || target.kind !== item.kind
            || target.review !== 'accepted' || target.lifecycle !== 'current') {
            throw charterError('INVALID_CHANGE_SET', `item ${item.id} proposedSupersedes target ${targetId} is no longer active`)
          }
          if (supersedeChainDepth(items, target.id) >= MAX_SUPERSEDE_CHAIN_DEPTH) {
            throw charterError('INVALID_TRANSITION', `target ${target.id} has reached the max supersede chain depth ${MAX_SUPERSEDE_CHAIN_DEPTH}`)
          }
          acceptedSupersedeTargets.add(target.id)
          items.set(target.id, { ...target, lifecycle: 'superseded', supersededBy: item.id })
          stripProposedReferencesTo(items, target.id)
          const { proposedSupersedes: _resolved, ...accepted } = item
          items.set(item.id, {
            ...accepted,
            review: 'accepted',
            lifecycle: 'current',
            supersedes: target.id,
            reviewedAtRevision: input.nextRevision,
          })
          changes.push({ type: 'item.accepted', itemId: item.id })
          changes.push({ type: 'item.superseded', itemId: target.id, replacementId: item.id })
          break
        }
        const proposed = item.kind === 'deliverable' ? item.proposedRequires : undefined
        if (proposed !== undefined && proposed.length > 0) {
          for (const prerequisiteId of proposed) {
            const prerequisite = items.get(prerequisiteId)
            if (prerequisite === undefined || prerequisite.kind !== 'deliverable'
              || prerequisite.review !== 'accepted' || prerequisite.lifecycle !== 'current') {
              throw charterError('INVALID_CHANGE_SET', `item ${item.id} has an unresolved proposed prerequisite ${prerequisiteId}`)
            }
          }
          const deliverable = item as Extract<CharterItem, { kind: 'deliverable' }>
          const { proposedRequires: _resolved, ...accepted } = deliverable
          items.set(item.id, {
            ...(accepted as Extract<CharterItem, { kind: 'deliverable' }>),
            requires: [...proposed].sort(),
            review: 'accepted',
            reviewedAtRevision: input.nextRevision,
          })
        } else {
          items.set(item.id, { ...item, review: 'accepted', reviewedAtRevision: input.nextRevision })
        }
        changes.push({ type: 'item.accepted', itemId: item.id })
        break
      }
      case 'item.reject': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'pending' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not a pending proposal`)
        }
        const cleaned = (item.kind === 'decision' || item.kind === 'environment') && item.proposedSupersedes !== undefined
          ? (({ proposedSupersedes: _cleared, ...rest }) => rest)(item)
          : item
        items.set(item.id, {
          ...cleaned,
          review: 'rejected',
          reviewedAtRevision: input.nextRevision,
          verification: { state: 'unchecked' },
          validity: { state: 'unassessed' },
        } as CharterItem)
        stripProposedReferencesTo(items, item.id)
        changes.push({ type: 'item.rejected', itemId: item.id })
        break
      }
      case 'item.archive': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an active accepted item`)
        }
        items.set(item.id, { ...item, lifecycle: 'archived' })
        stripProposedReferencesTo(items, item.id)
        changes.push({ type: 'item.archived', itemId: item.id })
        break
      }
      case 'item.restore': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'accepted' || item.lifecycle !== 'archived') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an archived accepted item`)
        }
        items.set(item.id, { ...item, lifecycle: 'current' })
        changes.push({ type: 'item.restored', itemId: item.id })
        break
      }
      case 'item.supersede': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an active accepted item`)
        }
        if ((op.replacement.kind === 'decision' || op.replacement.kind === 'environment')
          && op.replacement.proposedSupersedes !== undefined) {
          throw charterError('INVALID_ARGUMENT', 'proposedSupersedes is only allowed on item.propose')
        }
        if (supersedeChainDepth(items, item.id) >= MAX_SUPERSEDE_CHAIN_DEPTH) {
          throw charterError(
            'INVALID_TRANSITION',
            `item ${item.id} has reached the max supersede chain depth ${MAX_SUPERSEDE_CHAIN_DEPTH}`,
          )
        }
        if (item.kind !== op.replacement.kind) {
          throw charterError('INVALID_TRANSITION', 'a replacement must have the same item kind')
        }
        const replacementId = requireMappedId(input.ids, op.replacement.clientRef)
        if (items.has(replacementId)) {
          throw charterError('INVALID_REFERENCE', `minted item id ${replacementId} already exists`)
        }
        items.set(item.id, { ...item, lifecycle: 'superseded', supersededBy: replacementId })
        stripProposedReferencesTo(items, item.id)
        items.set(replacementId, itemFromInput(
          resolveProposedRequires(op.replacement, input.ids),
          replacementId,
          input.nextRevision,
          origin,
          { supersedes: item.id },
        ))
        changes.push({ type: 'item.superseded', itemId: item.id, replacementId })
        break
      }
      case 'item.purge':
        break
      case 'deliverable.progress': {
        const item = requireItem(items, op.itemId)
        if (item.kind !== 'deliverable' || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an active deliverable`)
        }
        if (item.progress === op.progress) {
          throw charterError('INVALID_TRANSITION', `deliverable ${item.id} already has progress ${op.progress}`)
        }
        items.set(item.id, { ...item, progress: op.progress })
        changes.push({
          type: 'deliverable.progressed',
          itemId: item.id,
          from: item.progress,
          to: op.progress,
        })
        break
      }
      case 'deliverable.requires': {
        const item = requireItem(items, op.itemId)
        if (item.kind !== 'deliverable' || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an active deliverable`)
        }
        if (new Set(op.requires).size !== op.requires.length) {
          throw charterError('INVALID_ARGUMENT', `deliverable ${item.id} has duplicate prerequisites`)
        }
        const requires = [...op.requires].sort()
        if (JSON.stringify(item.requires ?? []) === JSON.stringify(requires)) {
          throw charterError('INVALID_TRANSITION', `deliverable ${item.id} dependencies are unchanged`)
        }
        items.set(item.id, { ...item, requires })
        changes.push({ type: 'deliverable.requires.changed', itemId: item.id, requires })
        break
      }
      case 'item.verification.set': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an active accepted item`)
        }
        const verification = op.verification === 'verified'
          ? { state: 'verified' as const, by: 'user' as const }
          : { state: 'unchecked' as const }
        if (JSON.stringify(item.verification) === JSON.stringify(verification)) {
          throw charterError('INVALID_TRANSITION', `item ${item.id} verification is unchanged`)
        }
        items.set(item.id, {
          ...item,
          verification,
          validity: op.verification === 'verified'
            ? { state: 'attested', atRevision: input.nextRevision }
            : { state: 'unassessed' },
        })
        changes.push({ type: 'item.verification.changed', itemId: item.id })
        break
      }
      case 'item.validity.set': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an active accepted item`)
        }
        const mergedEvidence = op.evidence === undefined
          ? undefined
          : (() => {
              const preserved = (item.evidence ?? []).filter(ev => ev.kind !== 'workspace-file')
              const incomingWorkspace = op.evidence.filter(ev => ev.kind === 'workspace-file')
              const incomingOther = op.evidence.filter(ev =>
                ev.kind !== 'workspace-file'
                && !preserved.some(prev => prev.kind === ev.kind && prev.digest === ev.digest))
              return [...preserved, ...incomingOther, ...incomingWorkspace]
            })()
        items.set(item.id, {
          ...item,
          validity: op.validity,
          ...(mergedEvidence === undefined ? {} : { evidence: mergedEvidence }),
        })
        changes.push({ type: 'item.validity.changed', itemId: item.id, state: op.validity.state })
        break
      }
      case 'item.attest': {
        const item = requireItem(items, op.itemId)
        if (item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is not an active accepted item`)
        }
        if (item.validity?.state === 'attested') {
          throw charterError('INVALID_TRANSITION', `item ${item.id} is already attested`)
        }
        items.set(item.id, { ...item, validity: { state: 'attested', atRevision: input.nextRevision } })
        changes.push({ type: 'item.attested', itemId: item.id })
        break
      }
      case 'deliverable.progressPropose': {
        const item = requireItem(items, op.itemId)
        if (item.kind !== 'deliverable' || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${op.itemId} is not an active deliverable`)
        }
        if (item.progress === op.progress) {
          throw charterError('INVALID_TRANSITION', `deliverable ${item.id} already has progress ${op.progress}`)
        }
        const duplicated = [...progressProposals.values()].find(
          proposal => proposal.review === 'pending'
            && proposal.itemId === item.id
            && proposal.progress === op.progress,
        )
        if (duplicated !== undefined) {
          throw charterError('INVALID_TRANSITION', `a pending progress proposal for ${item.id} already targets ${op.progress}`)
        }
        // Hard array cap: the v3 strict parser rejects >64 entries, so the
        // total length (any review state) must never exceed it (P1-4). When
        // full, prune the oldest SETTLED proposals to make room; only an
        // all-pending array deadlocks (bounded by the pending cap above).
        if (progressProposals.size >= 64) {
          const settled = [...progressProposals.values()]
            .filter(proposal => proposal.review !== 'pending')
            .sort((left, right) => (left.reviewedAtRevision ?? left.createdRevision)
              - (right.reviewedAtRevision ?? right.createdRevision))
          const prune = Math.min(settled.length, progressProposals.size - 63)
          if (prune === 0) {
            throw charterError('QUOTA_EXCEEDED', 'charter exceeds 64 pending progress proposals')
          }
          for (const proposal of settled.slice(0, prune)) progressProposals.delete(proposal.id)
        }
        const id = requireMappedId(input.ids, op.clientRef)
        if (progressProposals.has(id)) throw charterError('INVALID_REFERENCE', `minted proposal id ${id} already exists`)
        progressProposals.set(id, {
          id,
          itemId: item.id,
          progress: op.progress,
          origin,
          review: 'pending',
          createdRevision: input.nextRevision,
        })
        changes.push({ type: 'deliverable.progressProposed', itemId: item.id, proposalId: id, progress: op.progress })
        break
      }
      case 'deliverable.progressAccept': {
        const proposal = progressProposals.get(op.proposalId)
        if (proposal === undefined) throw charterError('NOT_FOUND', `progress proposal ${op.proposalId} does not exist`)
        if (proposal.review !== 'pending') {
          throw charterError('INVALID_TRANSITION', `progress proposal ${proposal.id} is not pending`)
        }
        const item = requireItem(items, proposal.itemId)
        if (item.kind !== 'deliverable' || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${proposal.itemId} is not an active deliverable`)
        }
        if (item.progress !== proposal.progress) {
          items.set(item.id, { ...item, progress: proposal.progress })
          changes.push({
            type: 'deliverable.progressed',
            itemId: item.id,
            from: item.progress,
            to: proposal.progress,
          })
        }
        progressProposals.set(proposal.id, { ...proposal, review: 'accepted', reviewedAtRevision: input.nextRevision })
        changes.push({ type: 'deliverable.progressResolved', itemId: item.id, proposalId: proposal.id, applied: true })
        break
      }
      case 'deliverable.progressReject': {
        const proposal = progressProposals.get(op.proposalId)
        if (proposal === undefined) throw charterError('NOT_FOUND', `progress proposal ${op.proposalId} does not exist`)
        if (proposal.review !== 'pending') {
          throw charterError('INVALID_TRANSITION', `progress proposal ${proposal.id} is not pending`)
        }
        progressProposals.set(proposal.id, { ...proposal, review: 'rejected', reviewedAtRevision: input.nextRevision })
        changes.push({ type: 'deliverable.progressResolved', itemId: proposal.itemId, proposalId: proposal.id, applied: false })
        break
      }
      case 'deliverable.proposeRequires': {
        const item = requireItem(items, op.itemId)
        if (item.kind !== 'deliverable' || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${op.itemId} is not an active deliverable`)
        }
        const requires = canonicalRequires(op.requires)
        if (requires.includes(item.id)) {
          throw charterError('INVALID_CHANGE_SET', `deliverable ${item.id} cannot require itself`)
        }
        for (const prerequisiteId of requires) {
          const prerequisite = items.get(prerequisiteId)
          if (prerequisite === undefined || prerequisite.kind !== 'deliverable') {
            throw charterError('INVALID_CHANGE_SET', `deliverable ${item.id} has a non-deliverable proposed prerequisite ${prerequisiteId}`)
          }
          if (!isStandingItem(prerequisite)
            && !(prerequisite.review === 'pending' && prerequisite.lifecycle === 'current')) {
            throw charterError('INVALID_CHANGE_SET', `deliverable ${item.id} has an ineligible proposed prerequisite ${prerequisiteId}`)
          }
        }
        const unchanged = requires.length === (item.proposedRequires?.length ?? 0)
          && requires.every((id, index) => item.proposedRequires?.[index] === id)
        if (unchanged) {
          throw charterError('INVALID_TRANSITION', `deliverable ${item.id} proposed prerequisites are unchanged`)
        }
        items.set(item.id, { ...item, proposedRequires: [...requires] })
        changes.push({ type: 'deliverable.requiresProposed', itemId: item.id })
        break
      }
      case 'deliverable.requiresResolve': {
        const item = requireItem(items, op.itemId)
        if (item.kind !== 'deliverable' || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${op.itemId} is not an active deliverable`)
        }
        const proposed = item.proposedRequires ?? []
        if (proposed.length === 0) {
          throw charterError('INVALID_TRANSITION', `deliverable ${item.id} has no pending prerequisite proposal`)
        }
        if (!op.accept) {
          const { proposedRequires: _cleared, ...cleared } = item
          items.set(item.id, cleared as CharterItem)
          changes.push({ type: 'deliverable.requiresResolved', itemId: item.id, applied: false })
          break
        }
        for (const prerequisiteId of proposed) {
          const prerequisite = items.get(prerequisiteId)
          if (prerequisite === undefined || prerequisite.kind !== 'deliverable'
            || prerequisite.review !== 'accepted' || prerequisite.lifecycle !== 'current') {
            throw charterError('INVALID_CHANGE_SET', `item ${item.id} has an unresolved proposed prerequisite ${prerequisiteId}`)
          }
        }
        if (JSON.stringify(item.requires ?? []) === JSON.stringify(proposed)) {
          throw charterError('INVALID_TRANSITION', `deliverable ${item.id} dependencies are unchanged`)
        }
        const { proposedRequires: _resolved, ...resolved } = item
        items.set(item.id, {
          ...(resolved as Extract<CharterItem, { kind: 'deliverable' }>),
          requires: [...proposed].sort(),
        })
        changes.push({ type: 'deliverable.requiresResolved', itemId: item.id, applied: true })
        break
      }
      case 'item.pin': {
        const item = requireItem(items, op.itemId)
        if ((item.kind !== 'decision' && item.kind !== 'environment')
          || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${op.itemId} is not an active decision or environment fact`)
        }
        const alreadyPinned = item.pinned === true
        if (alreadyPinned === op.pinned) {
          throw charterError('INVALID_TRANSITION', `item ${item.id} pinned state is unchanged`)
        }
        if (op.pinned) {
          const cap = item.kind === 'decision' ? PROMPT_MAX_DECISIONS : PROMPT_MAX_PINNED_ENVIRONMENTS
          const currentPinned = [...items.values()].filter(candidate =>
            candidate.kind === item.kind && isStandingItem(candidate) && candidate.pinned === true).length
          if (currentPinned >= cap) {
            throw charterError('QUOTA_EXCEEDED', `at most ${cap} standing ${item.kind} facts may be pinned`)
          }
          items.set(item.id, { ...item, pinned: true })
        } else {
          const { pinned: _removed, ...unpinned } = item
          items.set(item.id, unpinned as CharterItem)
        }
        changes.push({ type: 'item.pinned', itemId: item.id, pinned: op.pinned })
        break
      }
      case 'item.probe.set': {
        const item = requireItem(items, op.itemId)
        if (item.kind !== 'environment' || item.review !== 'accepted' || item.lifecycle !== 'current') {
          throw charterError('INVALID_TRANSITION', `item ${op.itemId} is not an active environment fact`)
        }
        const nextProbe = op.probe ?? undefined
        if (JSON.stringify(item.probe ?? null) === JSON.stringify(nextProbe ?? null)) {
          throw charterError('INVALID_TRANSITION', `environment ${item.id} probe binding is unchanged`)
        }
        const staleValidity = item.validity !== undefined
          && (item.validity.state === 'valid' || item.validity.state === 'invalid' || item.validity.state === 'unknown')
          ? { state: 'stale' as const, previous: item.validity.state, atRevision: input.nextRevision }
          : item.validity
        const { probe: _oldProbe, ...rest } = item
        items.set(item.id, {
          ...rest,
          ...(nextProbe === undefined ? {} : { probe: { ...nextProbe } }),
          ...(staleValidity === undefined ? {} : { validity: staleValidity }),
        } as CharterItem)
        changes.push({ type: 'item.probe.changed', itemId: item.id, bound: nextProbe !== undefined })
        break
      }
    }
  }

  for (const id of purgeIds) requireItem(items, id)
  for (const id of purgeIds) {
    const item = requireItem(items, id)
    if (item.lifecycle !== 'archived'
      && item.lifecycle !== 'superseded'
      && item.review !== 'rejected') {
      throw charterError('INVALID_TRANSITION', `item ${id} is not purgeable in its current lifecycle`)
    }
    // Walk outward past any co-purged nodes to find the surviving neighbors.
    let predId = item.supersedes
    while (predId !== undefined && purgeIds.has(predId)) {
      predId = items.get(predId)?.supersedes
    }
    let succId = item.supersededBy
    while (succId !== undefined && purgeIds.has(succId)) {
      succId = items.get(succId)?.supersededBy
    }
    if (predId !== undefined && succId === undefined) {
      throw charterError(
        'INVALID_TRANSITION',
        `cannot purge ${id} while its predecessor ${predId} has no surviving successor`,
      )
    }
    if (predId !== undefined && succId !== undefined) {
      const pred = requireItem(items, predId)
      const succ = requireItem(items, succId)
      items.set(pred.id, { ...pred, supersededBy: succ.id })
      items.set(succ.id, { ...succ, supersedes: pred.id })
    } else if (predId === undefined && succId !== undefined) {
      const succ = requireItem(items, succId)
      const { supersedes: _removed, ...detached } = succ
      items.set(succ.id, detached as CharterItem)
    }
  }
  for (const id of purgeIds) {
    items.delete(id)
    stripProposedReferencesTo(items, id)
    changes.push({ type: 'item.purged', itemId: id })
  }

  const nextItems = [...items.values()]
  validateDependencyGraph(nextItems)
  validateState(input.nextRevision, objective, nextItems)
  const snapshot = buildSnapshotUnchecked(input.nextRevision, objective, nextItems)
  const nextProposals = [...objectiveProposals.values()]
  const proposalsChanged = JSON.stringify(nextProposals)
    !== JSON.stringify(input.objectiveProposals ?? [])
  const nextProgressProposals = [...progressProposals.values()]
  const progressProposalsChanged = JSON.stringify(nextProgressProposals)
    !== JSON.stringify(input.progressProposals ?? [])
  if (snapshot.stateDigest === input.snapshot.stateDigest && !proposalsChanged && !progressProposalsChanged) {
    throw charterError('INVALID_TRANSITION', 'the edit produces no state change')
  }
  return {
    snapshot,
    changes,
    objectiveProposals: nextProposals,
    progressProposals: nextProgressProposals,
  }
}
