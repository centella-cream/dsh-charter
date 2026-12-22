/**
 * Explicit page reading order used by the flex stack. Extracted from the Pane so
 * the two-tab + maintenance utility IA order contract is unit-tested instead of
 * living as inline numbers.
 */
export const PAGE_ORDER = {
  workspace: {
    guidance: 3,
    inbox: 5,
    objective: 10,
    deliverables: 20,
    invariants: 30,
    execution: 35,
    facts: 40,
    contextPreview: 50,
  },
  review: {
    projectMemory: 10,
    extract: 20,
    bootstrap: 25,
    messageProposal: 40,
    archiveHistory: 50,
  },
  diagnostics: {
    header: 0,
    health: 5,
    contextPreview: 10,
    recovery: 20,
    tools: 30,
  },
} as const

export type PageOrder = typeof PAGE_ORDER
