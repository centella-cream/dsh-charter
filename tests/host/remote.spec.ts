import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { charterRemoteContribution } from '../../src/remote/contribution.js'
import { charterEditRequestSchema, charterItemSchema } from '../../src/core/schemas.js'
import {
  charterBootstrapResultSchema,
  charterFrameSchema,
  charterInitializeRequestWireSchema,
  charterRecordExportSchema,
  charterRecordOperationResultSchema,
  charterRestoreRequestWireSchema,
  charterViewSchema,
  charterProposalQueryResultSchema,
  charterChangeQueryResultSchema,
  charterCalibrationResponseSchema,
  charterChangeSetPreviewResultSchema,
  charterErrorCodeSchema,
  charterExecutionDiagnosticsResultSchema,
  charterHistoryScanResultSchema,
  charterMessageListSchema,
  charterMessageProposeRequestSchema,
  charterProjectMemoryListResultSchema,
  charterProjectMemoryPromoteResultSchema,
  charterProjectMemoryRemoveResultSchema,
  charterGuidanceControlRequestSchema,
  charterGuidanceControlResultSchema,
} from '../../src/remote/wire.js'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { requireOwnerCalibration, resolveRemoteActor } from '../../src/remote/actor.js'

describe('charter Remote contract', () => {
  it('uses create-based strict codecs and validates the 0.2 wire methods', async () => {
    expect(charterRemoteContribution.package).toBe('dsh-charter')
    expect(charterRemoteContribution.descriptors).toHaveLength(32)
    expect(charterRemoteContribution.descriptors.map(descriptor => descriptor.method))
      .toEqual(['watch', 'watchSummary', 'bootstrap', 'bootstrapDraft', 'scanHistory', 'progressProposals', 'applyHistoryScan', 'executionDiagnostics', 'deltaStatus', 'collectDelta', 'calibrationStatus', 'calibrateBootstrap', 'edit', 'sourceIntegrity', 'runValidators', 'queryMessages', 'listArchives', 'readArchive', 'proposeMessage', 'previewChangeSet', 'applyBootstrap', 'exportRecord', 'initializeRecord', 'restoreRecord', 'summary', 'queryItems', 'queryProposals', 'queryChanges', 'projectMemoryList', 'projectMemoryPromote', 'projectMemoryRemove', 'setGuidanceControl'])
    const ctx = new Context()
    // Import the built artifact dynamically so `tsc --noEmit` stays clean
    // before `npm run build` has produced `lib/` (fresh CI checkout).
    const { CharterRemoteService } = await import(new URL('../../lib/remote.js', import.meta.url).href)
    const markers = remoteMethods(new CharterRemoteService(ctx))
    expect(charterRemoteContribution.descriptors.map(descriptor => descriptor.method).sort())
      .toEqual(markers.map(marker => marker.method).sort())
    for (const descriptor of charterRemoteContribution.descriptors) {
      expect(descriptor.result.mode).toBe('strict')
      if (descriptor.result.mode === 'strict') expect(typeof descriptor.result.create).toBe('function')
      expect(descriptor.id).toContain('dsh-charter#charter/')
    }
    for (const descriptor of charterRemoteContribution.descriptors) {
      if (descriptor.mode === 'stream') expect(descriptor.cancellation).toEqual({ parameter: 'signal' })
    }
    const edit = charterRemoteContribution.descriptors.find(item => item.method === 'edit')
    const bootstrap = charterRemoteContribution.descriptors.find(item => item.method === 'bootstrap')
    expect(bootstrap?.parameters[0]?.name).toBe('sessionId')
    const parameter = edit?.parameters[0]
    if (parameter?.codec.mode === 'strict') {
      const codec = parameter.codec as unknown as {
        create: () => { parse: (value: unknown) => unknown }
      }
      expect(() => codec.create().parse({
        sessionId: 's1',
        mutationId: 'm1',
        baseRevision: 0,
        ops: [{ type: 'item.propose', item: { clientRef: 'p', kind: 'invariant', text: 'x', order: 0 } }],
        proposalSource: { kind: 'manual', actor: 'user', at: 1 },
      })).toThrow()
    }
    expect(parameter?.codec.mode).toBe('strict')
    if (parameter?.codec.mode === 'strict') {
      const codec = parameter.codec
      expect(() => codec.create().parse({})).toThrow()
      expect(codec.create().parse({
        sessionId: 's1',
        mutationId: 'm1',
        baseRevision: 0,
        ops: [{
          type: 'item.add',
          item: { clientRef: 'c1', kind: 'invariant', text: 'Run tests', order: 0 },
        }],
      })).toEqual(expect.objectContaining({ sessionId: 's1' }))
    }
    expect(charterEditRequestSchema.safeParse({
      sessionId: 's1',
      mutationId: 'm1',
      baseRevision: 0,
      ops: [{
        type: 'item.add',
        item: { clientRef: 'c1', kind: 'invariant', text: 'Run tests', order: 0 },
      }],
    }).success).toBe(true)
    expect(charterItemSchema.safeParse({
      id: 'i1',
      kind: 'invariant',
      text: 'Run tests',
      review: 'accepted',
      lifecycle: 'current',
      verification: { state: 'unchecked' },
      origin: 'user',
      order: 0,
      createdRevision: 1,
    }).success).toBe(true)
  })

  it('accepts v8 batch diagnostics and conflicts on the wire', () => {
    const parsed = charterCalibrationResponseSchema.safeParse({
      runId: 'run-1',
      pending: false,
      cached: false,
      joined: false,
      promptVersion: 2,
      resolved: { provider: 'p', model: 'm' },
      candidates: [],
      batchCount: 2,
      completedBatches: 2,
      failedBatches: 0,
      partial: false,
      excludedRefs: [{ ref: 'd-inv-0', reason: 'non-contract' }],
      conflicts: [{ refs: ['c-0', 'c-1'], reason: 'objective' }],
      truncated: false,
      inputTruncated: false,
      usage: { inputBytes: 10, durationMs: 20, calls: 2 },
    })
    expect(parsed.success).toBe(true)
  })

  it('accepts a classified calibration failure as a domain result', () => {
    const parsed = charterCalibrationResponseSchema.safeParse({
      ok: false,
      code: 'CALIBRATION_EFFORT_UNSUPPORTED',
      message: 'reasoning effort is not available',
    })
    expect(parsed.success).toBe(true)
    expect(charterCalibrationResponseSchema.safeParse({ ok: false }).success).toBe(false)
  })

  it('reads a view emitted by a Host that predates the storage-limit fields', () => {
    const parsed = charterFrameSchema.safeParse({
      type: 'snapshot',
      value: {
        status: 'ready',
        sessionId: 's1',
        revision: 1,
        objective: null,
        items: [],
        promptText: '',
        promptDigest: '',
        limits: {
          maxPromptBytes: 8_192,
          maxObjectiveBytes: 4_096,
          maxItemBytes: 1_024,
          maxOps: 64,
          maxActiveInvariants: 24,
          maxActiveDeliverables: 16,
        },
      },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.value.limits.maxItems).toBe(512)
      expect(parsed.data.value.limits.maxPendingItems).toBe(512)
    }
  })

  it('accepts a Host view with proposals disabled', () => {
    const parsed = charterFrameSchema.safeParse({
      type: 'snapshot',
      value: {
        status: 'ready',
        sessionId: 's1',
        revision: 1,
        objective: null,
        items: [],
        promptText: '',
        promptDigest: '',
        limits: {
          maxPromptBytes: 8_192,
          maxObjectiveBytes: 4_096,
          maxItemBytes: 1_024,
          maxItems: 512,
          maxPendingItems: 0,
          maxOps: 1024,
        },
      },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.value.limits.maxPendingItems).toBe(0)
    expect(charterViewSchema.safeParse({
      status: 'ready',
      sessionId: 's1',
      revision: 0,
      objective: null,
      items: [],
      promptText: '',
      promptDigest: '',
      limits: {
        maxPromptBytes: 8_192,
        maxObjectiveBytes: 4_096,
        maxItemBytes: 1_024,
        maxItems: 512,
        maxPendingItems: -1,
        maxOps: 1024,
      },
    }).success).toBe(false)
  })

  it('accepts tombstone candidates, proposal pages, and change pages on the wire', () => {
    const base = {
      status: 'ready',
      sessionId: 's1',
      revision: 1,
      objective: null,
      items: [],
      promptText: '',
      promptDigest: 'sha256:' + '0'.repeat(64),
      limits: {
        maxPromptBytes: 8192, maxObjectiveBytes: 4096, maxItemBytes: 1024,
        maxItems: 512, maxPendingItems: 512, maxOps: 1024,
        maxRecordBytes: 1_048_576, maintenanceLimit: 16, maxRecoveryBytes: 4_194_304,
      },
      overBudget: false,
    }
    expect(charterViewSchema.safeParse({
      ...base,
      proposalBatches: [{
        id: 'batch-1',
        source: { kind: 'manual', actor: 'user', at: 1 },
        capturedAtRevision: 1,
        candidates: [{
          kind: 'tombstone', id: 'p1', candidateKind: 'item', disposition: 'purged', atRevision: 1,
        }],
      }],
    }).success).toBe(true)
    expect(charterProposalQueryResultSchema.safeParse({
      ok: true,
      revision: 1,
      batches: [],
      objectiveProposals: [],
      filterDigest: 'sha256:filter',
    }).success).toBe(true)
    expect(charterChangeQueryResultSchema.safeParse({
      ok: true,
      revision: 1,
      changes: [],
      filterDigest: 'sha256:filter',
    }).success).toBe(true)
    for (const code of ['INVALID_CHANGE_SET', 'STALE_REVISION', 'LIMIT_EXCEEDED', 'INVALID_CURSOR', 'OUTCOME_UNKNOWN']) {
      expect(charterErrorCodeSchema.safeParse(code).success).toBe(true)
    }
  })

  it('keeps frame schema strict and discriminated', () => {
    expect(charterFrameSchema.safeParse({
      type: 'snapshot',
      value: {
        status: 'ready',
        sessionId: 's1',
        revision: 1,
        objective: null,
        items: [],
        promptText: '',
        promptDigest: '',
        limits: {
          maxPromptBytes: 8_192,
          maxObjectiveBytes: 4_096,
          maxItemBytes: 1_024,
          maxItems: 512,
          maxPendingItems: 512,
          maxOps: 1024,
        },
      },
    }).success).toBe(true)
    expect(charterFrameSchema.safeParse({ type: 'unknown', value: {} }).success).toBe(false)
    expect(charterBootstrapResultSchema.safeParse({
      available: true,
      proposal: {
        objective: 'Ship it',
        invariants: ['Do not break the API'],
        deliverables: [],
        source: { summarySeq: 3, at: 4, shadowedTokens: 5 },
      },
    }).success).toBe(true)
    expect(charterBootstrapResultSchema.safeParse({ available: false, reason: 'no-summary' }).success).toBe(true)
  })

  it('describes Session resources, strict codecs, and the outer restore contract', () => {
    for (const descriptor of charterRemoteContribution.descriptors) {
      // Session resources are declared on the Host method decorators (checked by
      // the composition/remote service tests); every client descriptor carries
      // at least one strictly decoded parameter and a strict result codec.
      expect(descriptor.invocation.kind).toBe('direct')
      expect(descriptor.service).toBe('charterRemote')
      expect(descriptor.namespace).toBe('charter')
      expect(descriptor.parameters.length).toBeGreaterThan(0)
      expect(descriptor.parameters.every(parameter => (parameter.codec as { mode: string }).mode === 'strict')).toBe(true)
      expect(descriptor.result.mode).toBe('strict')
    }
    const restore = charterRemoteContribution.descriptors.find(item => item.method === 'restoreRecord')
    const parameter = restore?.parameters[0]
    expect(parameter?.codec.mode).toBe('strict')
    if (parameter?.codec.mode !== 'strict') throw new Error('expected strict restore codec')
    const schema = parameter.codec.create() as unknown as { safeParse: (value: unknown) => { success: boolean } }
    const outer = {
      sessionId: 's1',
      operationId: 'op-1',
      expectedLifecycle: 'life-1',
      expectedTarget: { kind: 'absent-unconfirmed' },
      archive: { format: 'dsh-charter-record', formatVersion: 1, record: {} },
    }
    expect(schema.safeParse(outer).success).toBe(true)
    expect(schema.safeParse({ ...outer, unexpected: true }).success).toBe(false)
    expect(schema.safeParse({ ...outer, archive: undefined }).success).toBe(false)
  })

  it('encodes future-schema record state as non-recoverable and rejects a recoverable form', async () => {
    const { charterRecordStateSchema } = await import('../../src/remote/wire.js')
    expect(charterRecordStateSchema.safeParse({
      kind: 'invalid',
      reason: 'future-schema',
      recordDigest: `sha256:${'a'.repeat(64)}`,
      recoverable: false,
    }).success).toBe(true)
    expect(charterRecordStateSchema.safeParse({
      kind: 'invalid',
      reason: 'future-schema',
      recordDigest: `sha256:${'a'.repeat(64)}`,
      recoverable: true,
    }).success).toBe(false)
  })

  it('round-trips new error codes and maintenance result/export codecs', () => {
    const view = {
      status: 'unavailable',
      sessionId: 's1',
      revision: 0,
      objective: null,
      items: [],
      promptText: '',
      promptDigest: 'sha256:' + '0'.repeat(64),
      limits: {
        maxPromptBytes: 8192,
        maxObjectiveBytes: 4096,
        maxItemBytes: 1024,
        maxItems: 512,
        maxPendingItems: 512,
        maxOps: 1024,
        maxRecordBytes: 1_048_576,
        maintenanceLimit: 16,
        maxRecoveryBytes: 4_194_304,
      },
      overBudget: false,
      recordState: { kind: 'absent-unconfirmed', source: 'resume' },
      capabilities: { recordMaintenance: true },
    }
    expect(charterViewSchema.safeParse(view).success).toBe(true)
    for (const code of ['INITIALIZATION_REQUIRED', 'INVALID_ARCHIVE', 'RECORD_CONFLICT', 'OPERATION_ID_REUSED', 'RECOVERY_UNSUPPORTED']) {
      expect(charterRecordOperationResultSchema.safeParse({ ok: false, code, message: 'x' }).success).toBe(true)
    }
    expect(charterRecordExportSchema.safeParse({
      ok: true,
      filename: 'a.json',
      archive: {
        format: 'dsh-charter-record',
        formatVersion: 1,
        exportedAt: 1,
        source: {
          domain: 'dsh_charter_v1',
          domainVersion: 1,
          sessionId: 's1',
          lifecycle: 'life-1',
          health: 'healthy',
          revision: 0,
          recordDigest: 'sha256:' + '0'.repeat(64),
        },
        record: {},
        payloadDigest: 'sha256:' + '0'.repeat(64),
      },
    }).success).toBe(true)
    expect(charterInitializeRequestWireSchema.safeParse({
      sessionId: 's1',
      operationId: 'op-1',
      expectedLifecycle: 'life-1',
    }).success).toBe(true)
    expect(charterRestoreRequestWireSchema.safeParse({
      sessionId: 's1',
      operationId: 'op-1',
      expectedLifecycle: 'life-1',
      expectedTarget: { kind: 'invalid', reason: 'schema', recordDigest: 'sha256:' + '0'.repeat(64) },
      archive: {},
    }).success).toBe(true)
  })

  it('denies calibration to a non-owner Remote peer before spending model budget', () => {
    const actor = resolveRemoteActor({
      invocation: { peer: { principal: { kind: 'guest' } } },
    } as never)
    expect(actor.kind).toBe('user')
    expect(() => requireOwnerCalibration(actor)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }))
    expect(() => requireOwnerCalibration({ kind: 'owner' })).not.toThrow()
  })

  it('classifies Remote failures by stable code, never message or instanceof', async () => {
    const { classifyRemoteFailure } = await import('../../src/client/remote-error.js')
    for (const code of ['gateway/bad-request', 'gateway/arguments-invalid', 'remote-access/denied'] as const) {
      expect(classifyRemoteFailure(new RemoteError(code as never, 'm', {} as never))).toEqual({ kind: 'known', code })
    }
    for (const code of ['gateway/internal', 'gateway/cancelled'] as const) {
      expect(classifyRemoteFailure(new RemoteError(code as never, 'm', {} as never))).toEqual({ kind: 'unknown' })
    }
    expect(classifyRemoteFailure(new Error('anything'))).toEqual({ kind: 'unknown' })
    // Structural marker works across copies without instanceof.
    expect(classifyRemoteFailure({ isDSHRemoteError: true, code: 'remote-access/denied' }))
      .toEqual({ kind: 'known', code: 'remote-access/denied' })
  })
})

describe('§6.5 preview wire compatibility', () => {
  const base = {
    ok: true as const,
    previewDigest: 'sha256:' + 'a'.repeat(64),
    before: { revision: 0, promptBytes: 10, items: 1, pendingItems: 0 },
    after: { revision: 1, promptBytes: 12, items: 2, pendingItems: 0 },
    changes: [],
    promptChanged: true,
    metadataOnly: false,
  }

  it('still decodes a preview frame from a Host that predates the conflict report', () => {
    expect(charterChangeSetPreviewResultSchema.parse(base)).toMatchObject({ ok: true })
  })

  it('decodes the conflict report when the Host sends it', () => {
    const decoded = charterChangeSetPreviewResultSchema.parse({
      ...base,
      dependencyConflicts: {
        added: [{ itemId: 'item-b', before: 'absent', after: 'dependency-conflict', beforeConflicts: 0, afterConflicts: 1 }],
        worsened: [],
      },
    })
    if (!decoded.ok) throw new Error('decode failed')
    expect(decoded.dependencyConflicts?.added).toHaveLength(1)
  })

  it('rejects an unknown conflict field instead of silently dropping it', () => {
    expect(() => charterChangeSetPreviewResultSchema.parse({
      ...base,
      dependencyConflicts: { added: [], worsened: [], surprise: 1 },
    })).toThrow()
  })
})

describe('0.5.0 redesign wire contracts', () => {
  it('accepts all four kinds on proposeMessage strict input codec', () => {
    const desc = charterRemoteContribution.descriptors.find(item => item.method === 'proposeMessage')
    expect(desc).toBeDefined()
    for (const kind of ['invariant', 'deliverable', 'decision', 'environment'] as const) {
      expect(charterMessageProposeRequestSchema.safeParse({
        sessionId: 's1',
        seq: 12,
        kind,
        text: 'Keep API compatible',
      }).success).toBe(true)
    }
    expect(charterMessageProposeRequestSchema.safeParse({
      sessionId: 's1',
      seq: 12,
      kind: 'unknown',
    }).success).toBe(false)
  })

  it('decodes 0.5.0 messageList, scanHistory, executionDiagnostics, and projectMemory payloads', () => {
    expect(charterMessageListSchema.safeParse({
      ok: true,
      messages: [{
        seq: 7,
        role: 'user',
        excerpt: '好的，继续',
        text: '好的，继续',
        length: 5,
        chatter: true,
        signalHint: 'chatter',
      }],
    }).success).toBe(true)

    expect(charterHistoryScanResultSchema.safeParse({
      ok: true,
      scanRunId: 'hs-123',
      candidates: [{
        ref: 'f-0',
        kind: 'decision',
        text: 'Use Node 22',
        inferred: true,
        uncertain: false,
        proposedSupersedes: 'item-old',
        source: { kind: 'message', seq: 3, excerpt: 'Use Node 22' },
      }, {
        ref: 'f-1',
        kind: 'environment',
        text: 'macOS arm64',
        inferred: false,
        uncertain: false,
        source: { kind: 'summary', seq: 10, excerpt: 'macOS arm64' },
      }],
      coverage: {
        scannedMessages: 12,
        scannedAssistantMessages: 4,
        scannedSummaries: 2,
        filteredChatter: 5,
        truncated: false,
        deduped: 1,
      },
      degraded: 'fact extraction failed: timeout',
      expiresAt: 123456,
    }).success).toBe(true)

    expect(charterExecutionDiagnosticsResultSchema.safeParse({
      ok: true,
      stall: {
        revision: 2,
        lastProgressRevision: 1,
        signals: [],
        pendingBacklog: { count: 0, oldestCreatedRevision: null, overdue: false },
      },
      readyQueueIds: [],
      unprojectedDecisions: 0,
      memorySummary: {
        decisionsProjected: 2,
        decisionsCapped: 1,
        environmentsPinned: 1,
        environmentsUnpinned: 3,
        invalidProbes: 0,
      },
      readinessEnabled: false,
      historyScan: { enabled: true, modelAvailable: true },
    }).success).toBe(true)

    const sampleEntry = {
      id: 'pm-1',
      kind: 'decision' as const,
      text: 'Shared choice',
      sourceSessionId: 's1',
      sourceAgentRole: 'architect',
      promotedAt: 1,
      updatedAt: 2,
    }
    expect(charterProjectMemoryListResultSchema.safeParse({
      ok: true,
      available: true,
      projectKey: 'proj-abc',
      entries: [sampleEntry],
      limit: 128,
    }).success).toBe(true)
    expect(charterProjectMemoryPromoteResultSchema.safeParse({
      ok: true,
      projectKey: 'proj-abc',
      entry: sampleEntry,
      deduplicated: false,
    }).success).toBe(true)
    expect(charterProjectMemoryRemoveResultSchema.safeParse({
      ok: true,
      projectKey: 'proj-abc',
      removed: true,
    }).success).toBe(true)
  })
})

describe('0.5.1 guidance wire contracts', () => {
  const guidance = {
    protocol: 'active',
    reanchor: { state: 'active', anchors: 2, stepsSinceAnchor: 1, minSteps: 8, minTokens: 16000 },
    completionGuard: { state: 'paused', turnNudges: 1, maxNudgesPerTurn: 2, totalNudges: 4, lastHaltReason: 'no-progress' },
  }

  it('decodes setGuidanceControl requests/results and optional diagnostics guidance', () => {
    expect(charterGuidanceControlRequestSchema.safeParse({ sessionId: 's1', paused: true }).success).toBe(true)
    expect(charterGuidanceControlRequestSchema.safeParse({ sessionId: 's1', paused: 'yes' }).success).toBe(false)
    expect(charterGuidanceControlResultSchema.safeParse({ ok: true, guidance }).success).toBe(true)
    expect(charterGuidanceControlResultSchema.safeParse({ ok: false, code: 'FORBIDDEN', message: 'no' }).success).toBe(true)
    expect(charterExecutionDiagnosticsResultSchema.safeParse({
      ok: true,
      stall: { revision: 1, lastProgressRevision: 1, signals: [], pendingBacklog: { count: 0, oldestCreatedRevision: null, overdue: false } },
      readyQueueIds: [],
      unprojectedDecisions: 0,
      readinessEnabled: false,
      historyScan: { enabled: true, modelAvailable: false },
      guidance,
    }).success).toBe(true)
  })
})
