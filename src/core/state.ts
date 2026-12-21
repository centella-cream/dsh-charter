import { charterError } from './errors.js'
import { utf8Bytes, type CharterLimits } from './limits.js'
import { normalizeUserText } from './normalize.js'
import { validateDependencyGraph } from './dependencies.js'
import {
  MAX_SUPERSEDE_CHAIN_DEPTH,
  type CharterItem,
  type CharterObjective,
  type CharterSnapshot,
} from './schemas.js'

export {
  canonicalItems,
  compareCodeUnits,
  compareOrderedItems as compareItems,
  isDeliverable,
  isInvariant,
  isStandingItem,
} from './items.js'

function assertCanonicalText(value: string, field: string): void {
  try {
    if (normalizeUserText(value, field) !== value) {
      throw charterError('CORRUPT_STATE', `${field} is not in canonical text form`)
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'CORRUPT_STATE') throw error
    throw charterError('CORRUPT_STATE', `${field} is not in canonical text form`)
  }
}

/** Number of predecessor `supersedes` hops behind `itemId` (root = 0). */
export function supersedeChainDepth(items: ReadonlyMap<string, CharterItem>, itemId: string): number {
  let depth = 0
  const seen = new Set<string>([itemId])
  let cursor = items.get(itemId)
  while (cursor?.supersedes !== undefined) {
    if (seen.has(cursor.supersedes)) break
    seen.add(cursor.supersedes)
    const predecessor = items.get(cursor.supersedes)
    if (predecessor === undefined) break
    depth += 1
    cursor = predecessor
  }
  return depth
}

export function validateState(
  revision: number,
  objective: CharterObjective | undefined,
  items: readonly CharterItem[],
): void {
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw charterError('CORRUPT_STATE', `invalid charter revision ${String(revision)}`)
  }

  if (objective !== undefined) {
    assertCanonicalText(objective.original.text, 'original objective')
    assertCanonicalText(objective.current.text, 'current objective')
    if (objective.current.reason !== undefined) {
      assertCanonicalText(objective.current.reason, 'objective redirect reason')
    }
    if (objective.original.setAtRevision < 1
      || objective.original.setAtRevision > revision
      || objective.current.setAtRevision < objective.original.setAtRevision
      || objective.current.setAtRevision > revision) {
      throw charterError('CORRUPT_STATE', 'objective revision markers are outside the snapshot revision')
    }
  }

  const byId = new Map<string, CharterItem>()
  for (const item of items) {
    if (byId.has(item.id)) {
      throw charterError('CORRUPT_STATE', `duplicate item id ${item.id}`)
    }
    byId.set(item.id, item)
    assertCanonicalText(item.text, `item ${item.id}`)

    if (item.createdRevision < 1 || item.createdRevision > revision) {
      throw charterError('CORRUPT_STATE', `item ${item.id} has an invalid createdRevision`)
    }

    // Execution-memory facts never participate in the dependency graph; the
    // v3/v4 schema omits the fields, this guards in-memory construction too.
    if (item.kind === 'decision' || item.kind === 'environment') {
      if ('requires' in item || 'proposedRequires' in item || 'progress' in item) {
        throw charterError('CORRUPT_STATE', `fact item ${item.id} cannot carry relation or progress fields`)
      }
      if (item.kind === 'decision' && 'probe' in item) {
        throw charterError('CORRUPT_STATE', `decision item ${item.id} cannot carry a probe binding`)
      }
      if (item.proposedSupersedes !== undefined && item.review !== 'pending') {
        throw charterError('CORRUPT_STATE', `non-pending fact item ${item.id} cannot retain proposedSupersedes`)
      }
    } else if ('pinned' in item || 'probe' in item || 'proposedSupersedes' in item) {
      throw charterError('CORRUPT_STATE', `non-fact item ${item.id} cannot carry fact-only fields`)
    }

    if (item.review !== 'accepted') {
      if (item.lifecycle !== 'current') {
        throw charterError('CORRUPT_STATE', `non-accepted item ${item.id} must remain current`)
      }
      if (item.verification.state !== 'unchecked') {
        throw charterError('CORRUPT_STATE', `non-accepted item ${item.id} must remain unchecked`)
      }
      if (item.supersedes !== undefined || item.supersededBy !== undefined) {
        throw charterError('CORRUPT_STATE', `non-accepted item ${item.id} cannot participate in a replacement chain`)
      }
      if (item.validity !== undefined && item.validity.state !== 'unassessed') {
        throw charterError('CORRUPT_STATE', `non-accepted item ${item.id} cannot carry a validity conclusion`)
      }
    }
    if (item.validity?.state === 'stale') {
      if (item.validity.atRevision > revision) {
        throw charterError('CORRUPT_STATE', `item ${item.id} has an invalid stale validity marker`)
      }
    }
    if (item.validity !== undefined && 'checkedAtRevision' in item.validity
      && item.validity.checkedAtRevision > revision) {
      throw charterError('CORRUPT_STATE', `item ${item.id} validity revision is outside the snapshot`)
    }
    if (item.validity?.state === 'attested' && item.validity.atRevision > revision) {
      throw charterError('CORRUPT_STATE', `item ${item.id} attested revision is outside the snapshot`)
    }

    if (item.lifecycle === 'superseded' && item.supersededBy === undefined) {
      throw charterError('CORRUPT_STATE', `superseded item ${item.id} has no successor`)
    }
    if (item.lifecycle !== 'superseded' && item.supersededBy !== undefined) {
      throw charterError('CORRUPT_STATE', `item ${item.id} has a successor but is not superseded`)
    }
  }

  for (const item of items) {
    if (item.supersedes !== undefined) {
      const previous = byId.get(item.supersedes)
      if (previous === undefined) {
        throw charterError('CORRUPT_STATE', `item ${item.id} references missing predecessor ${item.supersedes}`)
      }
      if (previous.supersededBy !== item.id) {
        throw charterError('CORRUPT_STATE', `item ${item.id} has a one-way predecessor link`)
      }
      if (previous.kind !== item.kind || previous.review !== 'accepted' || item.review !== 'accepted') {
        throw charterError('CORRUPT_STATE', `replacement link ${previous.id} -> ${item.id} is incompatible`)
      }
    }
    if ((item.kind === 'decision' || item.kind === 'environment') && item.proposedSupersedes !== undefined) {
      if (item.proposedSupersedes === item.id) {
        throw charterError('CORRUPT_STATE', `item ${item.id} cannot propose superseding itself`)
      }
      const target = byId.get(item.proposedSupersedes)
      if (target === undefined || target.kind !== item.kind
        || target.review !== 'accepted' || target.lifecycle !== 'current') {
        throw charterError('CORRUPT_STATE', `pending item ${item.id} has an invalid proposedSupersedes target ${item.proposedSupersedes}`)
      }
      if (supersedeChainDepth(byId, target.id) >= MAX_SUPERSEDE_CHAIN_DEPTH) {
        throw charterError('CORRUPT_STATE', `pending item ${item.id} exceeds max supersede chain depth ${MAX_SUPERSEDE_CHAIN_DEPTH}`)
      }
    }
    if (item.supersededBy !== undefined) {
      const next = byId.get(item.supersededBy)
      if (next === undefined || next.supersedes !== item.id) {
        throw charterError('CORRUPT_STATE', `item ${item.id} has a one-way successor link`)
      }
    }
  }

  try {
    validateDependencyGraph(items)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'INVALID_CHANGE_SET') {
      throw charterError('CORRUPT_STATE', error.message)
    }
    throw error
  }

  for (const item of items) {
    const seen = new Set<string>([item.id])
    let cursor = item
    let depth = 0
    while (cursor.supersededBy !== undefined) {
      if (seen.has(cursor.supersededBy)) {
        throw charterError('CORRUPT_STATE', `replacement chain contains a cycle at ${cursor.supersededBy}`)
      }
      depth += 1
      if (depth > MAX_SUPERSEDE_CHAIN_DEPTH) {
        throw charterError('CORRUPT_STATE', `replacement chain exceeds max depth ${MAX_SUPERSEDE_CHAIN_DEPTH} at ${cursor.supersededBy}`)
      }
      seen.add(cursor.supersededBy)
      const next = byId.get(cursor.supersededBy)
      if (next === undefined) break
      cursor = next
    }
  }
}

export function assertStateQuota(snapshot: CharterSnapshot, limits: CharterLimits): void {
  if (snapshot.items.length > limits.maxItems) {
    throw charterError('QUOTA_EXCEEDED', `charter exceeds ${limits.maxItems} items`)
  }

  const pending = snapshot.items.filter(item => item.review === 'pending').length
  if (pending > limits.maxPendingItems) {
    throw charterError('QUOTA_EXCEEDED', `charter exceeds ${limits.maxPendingItems} pending items`)
  }

  if (snapshot.objective !== undefined
    && utf8Bytes(snapshot.objective.current.text) > limits.maxObjectiveBytes) {
    throw charterError('QUOTA_EXCEEDED', `the objective exceeds ${limits.maxObjectiveBytes} UTF-8 bytes`)
  }
  if (snapshot.items.some(item => utf8Bytes(item.text) > limits.maxItemBytes)) {
    throw charterError('QUOTA_EXCEEDED', `an item exceeds ${limits.maxItemBytes} UTF-8 bytes`)
  }
  if (utf8Bytes(snapshot.promptText) > limits.maxPromptBytes) {
    throw charterError('QUOTA_EXCEEDED', `charter prompt exceeds ${limits.maxPromptBytes} UTF-8 bytes`)
  }
}
