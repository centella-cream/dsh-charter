import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { CharterService } from './service.js'

export function defineCharterReadTool(charter: CharterService): ToolDefinition {
  return defineTool({
    name: 'charter_read',
    description:
      'Read the current user-authored session charter (read-only). The standing charter is normally present '
      + 'in runtime context when automatic injection is available; do not call standing merely to restate that '
      + 'context. Call it when the context may be absent or stale, when revision/verification details are '
      + 'needed, or when you need deliverable ids: charter_propose.requires references those ids and the '
      + 'injected context does not expose them. standing fails explicitly with LIMIT_EXCEEDED rather than '
      + 'returning a partial working set; use all with cursor/limit for inactive/history entries '
      + '(64 items / 32 KiB per page).',
    parameters: {
      view: {
        type: 'string',
        enum: ['standing', 'all'],
        description: 'Which charter view to return. Defaults to standing.',
      },
      cursor: {
        type: 'string',
        description: 'Opaque all-view cursor returned by a previous charter_read call.',
      },
      limit: {
        type: 'integer',
        description: 'Maximum all-view items to return (1-64).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          revision: { type: 'integer', required: true },
          objective: {
            required: true,
            oneOf: [{ type: 'string' }, { type: 'null' }],
          },
          items: { type: 'json', required: true },
          truncated: { type: 'integer', required: true },
          objectiveTruncated: { type: 'boolean' },
          nextCursor: { type: 'string' },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: JSON.stringify(value),
      }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const session = exec.agent?.session
      if (session === undefined) throw new Error('charter_read requires a live Agent session')
      const value = charter.readForModel(session, args.view ?? 'standing', {
        ...(args.cursor === undefined ? {} : { cursor: args.cursor }),
        ...(args.limit === undefined ? {} : { limit: args.limit }),
      })
      return {
        revision: value.revision,
        objective: value.objective,
        items: value.items.map(item => {
          const { requires, ...rest } = item
          return requires === undefined ? rest : { ...rest, requires: [...requires] }
        }),
        truncated: value.truncated,
        ...(value.objectiveTruncated === true ? { objectiveTruncated: true } : {}),
        ...(value.nextCursor === undefined ? {} : { nextCursor: value.nextCursor }),
      }
    },
  })
}

export function defineCharterProposeTool(charter: CharterService): ToolDefinition {
  return defineTool({
    name: 'charter_propose',
    description:
      'Create pending proposals for the current Session charter. This tool is not a write path: the user must '
      + 'review and accept proposals in the Review Center. At most 16 entries in total. A deliverable may carry '
      + 'requires: ids of current active deliverables that must finish first, exactly as returned by charter_read. '
      + 'Display keys such as "D1" are labels, not valid references, and items within one call cannot reference '
      + 'each other. requires is stored as pending proposed prerequisites and resolved on acceptance. You may also '
      + 'propose execution-memory facts: decision items (choices already made, with the reason) and environment '
      + 'items (runtime facts such as versions or paths) via kind decision|environment, optionally citing a short '
      + 'verbatim sourceQuote (<= 512 UTF-8 bytes) so the Host can attach verified span evidence when it uniquely '
      + 'matches the session; propose progress for an '
      + 'existing deliverable (progressProposals) or a prerequisite change on an existing deliverable '
      + '(requireProposals). Facts, progress, and prerequisite changes land in the Review Center as pending and '
      + 'never apply themselves. Facts never join the dependency graph.',
    parameters: {
      items: {
        type: 'array',
        description: 'Pending invariant, deliverable, decision, or environment proposals; combined max 16 entries.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { type: 'string', enum: ['invariant', 'deliverable', 'decision', 'environment'], required: true },
            text: { type: 'string', required: true },
            requires: {
              type: 'array',
              description:
                'Optional prerequisite references for a deliverable: the `id` values of current active '
                + 'deliverables exactly as returned by charter_read (ids look like "item-<uuid>"). '
                + 'Not "D1"-style display keys.',
              items: { type: 'string' },
            },
            sourceQuote: {
              type: 'string',
              description:
                'Optional short verbatim quote (<= 512 UTF-8 bytes) for decision/environment facts only. '
                + 'The Host looks it up in the session and attaches canonical span evidence only on a unique match.',
            },
            agentRole: {
              type: 'string',
              description:
                'Optional concise role label (1-64 chars) identifying the agent or sub-agent proposing this item (for example "architect", "reviewer", "debugger").',
            },
          },
        },
      },
      progressProposals: {
        type: 'array',
        description:
          'Optional proposed progress values for existing active deliverables: {itemId, progress}. '
          + 'Pending until the user accepts; never applies itself.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            itemId: { type: 'string', required: true },
            progress: { type: 'string', enum: ['not-started', 'in-progress', 'blocked', 'done', 'cancelled'], required: true },
          },
        },
      },
      requireProposals: {
        type: 'array',
        description:
          'Optional prerequisite changes on existing active deliverables: {itemId, requires} where requires '
          + 'lists active-or-pending deliverable ids. Pending until the user accepts.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            itemId: { type: 'string', required: true },
            requires: { type: 'array', items: { type: 'string' }, required: true },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          revision: { type: 'integer' },
          message: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const session = exec.agent?.session
      if (session === undefined) throw new Error('charter_propose requires a live Agent session')
      const rawItems = Array.isArray(args.items) ? args.items : []
      const rawProgress = Array.isArray(args.progressProposals) ? args.progressProposals : []
      const rawRequires = Array.isArray(args.requireProposals) ? args.requireProposals : []
      if (rawItems.length + rawProgress.length + rawRequires.length === 0) {
        return { ok: false, message: 'at least one proposal is required' }
      }
      if (rawItems.length + rawProgress.length + rawRequires.length > 16) {
        return { ok: false, message: 'charter_propose accepts at most 16 entries' }
      }
      const items = rawItems
      const callId = exec.callId === undefined ? undefined : String(exec.callId)
      return charter.proposeFromAgent(session, items as never, callId, {
        progressProposals: rawProgress as never,
        requireProposals: rawRequires as never,
      })
    },
  })
}
