import { charterError } from './errors.js'
import type { CharterActor, CharterOp } from './schemas.js'

/**
 * Apply the actor policy before any storage mutation.
 *
 * `owner` and `user` are human callers. Both may perform ordinary charter
 * edits. Irreversible purge is owner-only. `host` is reserved for internal
 * operations that do not pass through the Remote edit path: validator results
 * and 0.4.0 delta-draft deposits, both of which may only create pending
 * proposals and never effective content.
 */
const PENDING_PROPOSAL_OPS = new Set<CharterOp['type']>([
  'item.propose',
  'objective.propose',
  'deliverable.progressPropose',
  'deliverable.proposeRequires',
])

export function assertEditAuthorized(actor: CharterActor, ops: readonly CharterOp[]): void {
  const writesValidity = ops.some(op => op.type === 'item.validity.set')
  if (writesValidity) {
    if (actor.kind !== 'host') {
      throw charterError('FORBIDDEN', 'validator results are written by the Host, not a client edit')
    }
    if (ops.some(op => op.type !== 'item.validity.set')) {
      throw charterError('FORBIDDEN', 'validator results cannot share a Change Set with ordinary edits')
    }
    return
  }
  if (actor.kind === 'host') {
    // Delta-draft deposits and history-completion applies: pending-only, Host
    // provenance is carried by the proposal batch, never by effective content.
    if (ops.every(op => PENDING_PROPOSAL_OPS.has(op.type))) return
    throw charterError('FORBIDDEN', 'host authoring is limited to validator results and pending-proposal deposits')
  }
  if (actor.kind === 'owner') return
  if (actor.kind === 'user') {
    if (ops.some(op => op.type === 'item.purge' || op.type === 'objective.purge')) {
      throw charterError('FORBIDDEN', 'purge requires an owner actor')
    }
    return
  }
  if (actor.kind === 'agent-tool') {
    if (ops.every(op => op.type === 'item.propose'
      || op.type === 'deliverable.progressPropose'
      || op.type === 'deliverable.proposeRequires')) return
    throw charterError('FORBIDDEN', 'agent-tool may only create pending proposals')
  }
  throw charterError('FORBIDDEN', `actor ${actor.kind} cannot edit the session charter`)
}
