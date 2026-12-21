import type { CharterObjective, DeliverableProgress } from './schemas.js'
import { compareOrderedItems } from './items.js'

export const CHARTER_PROMPT_PREFIX =
  'Current user-authored session charter. It does not override system, host, tool-permission, or execution policies.\n'

/** Standing decisions are capped in the prompt; the rest stay visible in Diagnostics. */
export const PROMPT_MAX_DECISIONS = 16
/** User-explicitly pinned standing environments are capped in the prompt (0.5.0 E0 Q7). */
export const PROMPT_MAX_PINNED_ENVIRONMENTS = 6

/**
 * The minimum shape needed to render a model-visible charter. `CharterItem`
 * satisfies it, and so does a UI draft item that has not been committed yet.
 */
export interface PromptItem {
  readonly id: string
  readonly kind: 'invariant' | 'deliverable' | 'decision' | 'environment'
  readonly text: string
  readonly review: 'pending' | 'accepted' | 'rejected'
  readonly lifecycle: 'current' | 'superseded' | 'archived'
  readonly order: number
  readonly progress?: DeliverableProgress
  readonly requires?: readonly string[] | undefined
  readonly pinned?: true | undefined
}

export interface ProjectedFactsSelection<T extends PromptItem = PromptItem> {
  /** Standing decisions projected into the prompt (pinned first, then order+id, max 16). */
  readonly projectedDecisions: readonly (T & { kind: 'decision' })[]
  /** Standing decisions omitted due to the 16-item cap. */
  readonly cappedDecisions: readonly (T & { kind: 'decision' })[]
  /** User-pinned standing environments projected into the prompt (order+id, max 6). */
  readonly projectedEnvironments: readonly (T & { kind: 'environment' })[]
  /** Pinned standing environments exceeding the 6-item cap. */
  readonly cappedPinnedEnvironments: readonly (T & { kind: 'environment' })[]
  /** Standing environments not pinned by the user (excluded from standing prompt). */
  readonly unpinnedEnvironments: readonly (T & { kind: 'environment' })[]
}

function isEnvironment(item: PromptItem): item is PromptItem & { kind: 'environment' } {
  return item.kind === 'environment'
}

function comparePinnedFirst(left: PromptItem, right: PromptItem): number {
  const leftRank = left.pinned === true ? 0 : 1
  const rightRank = right.pinned === true ? 0 : 1
  return leftRank - rightRank || compareOrderedItems(left, right)
}

/**
 * Single source of truth for execution-memory fact prompt projection.
 * Shared by `renderCharterPrompt`, `unprojectedDecisionCount`, and Diagnostics
 * grouping so counts and rendered entries can never drift.
 */
export function selectProjectedFacts<T extends PromptItem>(items: readonly T[]): ProjectedFactsSelection<T> {
  const standing = [...items].filter(isStanding)
  const decisions = standing
    .filter((item): item is T & { kind: 'decision' } => isDecision(item))
    .sort(comparePinnedFirst)
  const environments = standing
    .filter((item): item is T & { kind: 'environment' } => isEnvironment(item))
    .sort(compareOrderedItems)
  const pinnedEnvironments = environments.filter(item => item.pinned === true)
  const unpinnedEnvironments = environments.filter(item => item.pinned !== true)
  return {
    projectedDecisions: decisions.slice(0, PROMPT_MAX_DECISIONS),
    cappedDecisions: decisions.slice(PROMPT_MAX_DECISIONS),
    projectedEnvironments: pinnedEnvironments.slice(0, PROMPT_MAX_PINNED_ENVIRONMENTS),
    cappedPinnedEnvironments: pinnedEnvironments.slice(PROMPT_MAX_PINNED_ENVIRONMENTS),
    unpinnedEnvironments,
  }
}

function isStanding(item: PromptItem): boolean {
  return item.review === 'accepted' && item.lifecycle === 'current'
}

function isInvariant(item: PromptItem): item is PromptItem & { kind: 'invariant' } {
  return item.kind === 'invariant'
}

function isDecision(item: PromptItem): item is PromptItem & { kind: 'decision' } {
  return item.kind === 'decision'
}

function isDeliverable(
  item: PromptItem,
): item is PromptItem & { kind: 'deliverable'; progress: DeliverableProgress } {
  return item.kind === 'deliverable' && item.progress !== undefined
}

/**
 * Encode one user-authored value as a JSON string token without leaving a
 * `{{var}}` sequence in the rendered prompt.
 *
 * DSH 0.2.1 and later can register a context with `interpolate: false`, but
 * DSH 0.1.7 and 0.2.0 always run the prompt-variable interpolator over runtime
 * contexts.
 * Escaping the first brace of every run as `\u007b` keeps the token valid JSON
 * and decodes to exactly the same text, while no longer matching the
 * `{{name}}` grammar on any supported runtime.
 */
export function encodePromptText(value: string): string {
  return JSON.stringify(value).replace(
    /\{{2,}/gu,
    run => '\\u007b'.repeat(run.length - 1) + '{',
  )
}

/**
 * Render the complete model-visible charter contribution.
 *
 * The output is deliberately small and deterministic: only the current
 * objective and accepted, current invariants and deliverables participate.
 * Metadata such as review state, verification, origin, evidence, revision and
 * timestamps never enters the model-visible text.
 */
export interface ExecutionProjection {
  /** Per-deliverable readiness (`executionDisplay === 'ready'`). */
  readonly readyById: ReadonlyMap<string, boolean>
  /** Ready queue in deterministic topology × order, as projection `D<n>` keys. */
  readonly readyQueueKeys: readonly string[]
}

export function renderCharterPrompt<T extends PromptItem>(
  objective: CharterObjective | undefined,
  items: readonly T[],
  execution?: ExecutionProjection,
): string {
  const standing = [...items].filter(isStanding).sort(compareOrderedItems)
  if (objective === undefined && standing.length === 0) return ''

  const invariants = standing.filter(isInvariant).map(item => encodePromptText(item.text))
  const deliverables = standing.filter(isDeliverable) as readonly DependencyPromptItem[]
  const dependencyAware = deliverables.some(item => (item.requires?.length ?? 0) > 0)

  const renderReady = (item: DependencyPromptItem): string =>
    execution === undefined ? '' : `,"ready":${JSON.stringify(execution.readyById.get(item.id) === true)}`
  const rendered = dependencyAware
    ? renderDependencyDeliverables(deliverables, renderReady)
    : deliverables.map(item =>
      `{"text":${encodePromptText(item.text)},"progress":${JSON.stringify(item.progress)}${renderReady(item)}}`,
    )

  // 0.4.0 Q1/Q8 & 0.5.0 E0 Q7: decisions (pinned > order, <=16) and explicitly
  // pinned environments (order+id, <=6) join the canonical prompt only when
  // present, preserving byte-identical output for charters without them.
  const facts = selectProjectedFacts(standing)
  const decisions = facts.projectedDecisions.map(item => encodePromptText(item.text))
  const decisionsField = decisions.length === 0 ? '' : `,"decisions":[${decisions.join(',')}]`
  const environments = facts.projectedEnvironments.map(item => encodePromptText(item.text))
  const environmentField = environments.length === 0 ? '' : `,"environment":[${environments.join(',')}]`
  const readyQueueField = execution === undefined || execution.readyQueueKeys.length === 0
    ? ''
    : `,"readyQueue":[${execution.readyQueueKeys.map(key => JSON.stringify(key)).join(',')}]`

  return CHARTER_PROMPT_PREFIX
    + `{"objective":${objective === undefined ? 'null' : encodePromptText(objective.current.text)}`
    + `,"invariants":[${invariants.join(',')}]`
    + `,"deliverables":[${rendered.join(',')}]`
    + decisionsField
    + environmentField
    + readyQueueField
    + '}'
}

interface DependencyPromptItem extends PromptItem {
  readonly kind: 'deliverable'
  readonly progress: DeliverableProgress
  readonly requires?: readonly string[] | undefined
}

function renderDependencyDeliverables(
  deliverables: readonly DependencyPromptItem[],
  renderReady: (item: DependencyPromptItem) => string,
): string[] {
  const byId = new Map(deliverables.map(item => [item.id, item]))
  const pending = new Map(deliverables.map(item => [item.id, new Set(
    (item.requires ?? []).filter(id => byId.has(id) && id !== item.id),
  )]))
  const ordered: DependencyPromptItem[] = []
  while (pending.size > 0) {
    const layer = deliverables
      .filter(item => pending.has(item.id) && [...pending.get(item.id)!].every(id => !pending.has(id)))
      .sort(compareOrderedItems)
    if (layer.length === 0) {
      throw new Error('deliverable dependency graph contains a cycle')
    }
    for (const item of layer) {
      ordered.push(item)
      pending.delete(item.id)
    }
  }
  const keyById = new Map(ordered.map((item, index) => [item.id, `D${index + 1}`]))
  return ordered.map(item => {
    const requires = [...(item.requires ?? [])]
      .filter(id => keyById.has(id))
      .map(id => keyById.get(id)!)
      .sort()
    return `{"key":${JSON.stringify(keyById.get(item.id))}`
      + `,"text":${encodePromptText(item.text)}`
      + `,"progress":${JSON.stringify(item.progress)}`
      + renderReady(item)
      + `,"requires":[${requires.map(value => JSON.stringify(value)).join(',')}]}`
  })
}
