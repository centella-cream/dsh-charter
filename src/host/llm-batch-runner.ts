import { charterError } from '../core/errors.js'
import type { DraftLlmRuntime } from './draft-translation.js'

export interface BatchModelSpec {
  readonly provider: string
  readonly model: string
  readonly effort?: string
}

export interface BatchStreamChunk {
  readonly type: string
  readonly index?: number
  readonly text?: string
  readonly block?: { readonly type?: string; readonly text?: string }
  readonly reason?: { readonly kind?: string }
  readonly usage?: {
    readonly inputTokens?: number
    readonly outputTokens?: number
    readonly reasoningTokens?: number
  }
}

export interface BatchUsage {
  readonly inputBytes: number
  readonly outputTokens?: number
  readonly reasoningTokens?: number
  readonly durationMs: number
}

export interface GenericBatchOptions {
  readonly timeoutMs: number
  readonly runTimeoutMs: number
  readonly maxConcurrency: number
  readonly retrySplitDepth: number
}

export interface GenericBatchResult<TParsed, TItem> {
  readonly ok: boolean
  readonly payload?: TParsed
  readonly failedItems: readonly TItem[]
  readonly usage: BatchUsage
  readonly calls: number
  readonly error?: unknown
}

export interface GenericPreparedBatch<TItem> {
  readonly items: readonly TItem[]
  readonly system: string
  readonly user: string
  readonly maxOutputTokens: number
  readonly inputBytes: number
  readonly temperature?: number
}

export interface BatchRunnerSpec<TItem, TPrepared extends GenericPreparedBatch<TItem>, TParsed> {
  readonly errorPrefix: string
  readonly buildPrepared: (selected: readonly TItem[], truncated: boolean) => TPrepared
  readonly parseResponse: (rawText: string, prepared: TPrepared) => TParsed
  readonly truncatedOf?: (prepared: TPrepared) => boolean
}

export function addBatchUsage(left: BatchUsage, right: BatchUsage): BatchUsage {
  return {
    inputBytes: left.inputBytes + right.inputBytes,
    ...(left.outputTokens === undefined && right.outputTokens === undefined
      ? {}
      : { outputTokens: (left.outputTokens ?? 0) + (right.outputTokens ?? 0) }),
    ...(left.reasoningTokens === undefined && right.reasoningTokens === undefined
      ? {}
      : { reasoningTokens: (left.reasoningTokens ?? 0) + (right.reasoningTokens ?? 0) }),
    durationMs: left.durationMs + right.durationMs,
  }
}

export function assembleBatchText(chunks: readonly BatchStreamChunk[]): string {
  const deltas = new Map<number, string>()
  const finals = new Map<number, string>()
  for (const chunk of chunks) {
    if (chunk.type === 'text-delta' && chunk.index !== undefined && chunk.text !== undefined) {
      deltas.set(chunk.index, (deltas.get(chunk.index) ?? '') + chunk.text)
    }
    if (chunk.type === 'block-end' && chunk.index !== undefined && chunk.block?.type === 'text' && chunk.block.text !== undefined) {
      finals.set(chunk.index, chunk.block.text)
    }
  }
  const source = finals.size > 0 ? finals : deltas
  return [...source.entries()].sort(([left], [right]) => left - right).map(([, value]) => value).join('')
}

/** Run one bounded LLM call without allowing tool calls. */
export async function runOneLlmBatch<TItem, TPrepared extends GenericPreparedBatch<TItem>, TParsed>(
  llm: DraftLlmRuntime,
  model: BatchModelSpec,
  prepared: TPrepared,
  timeoutMs: number,
  parseResponse: (rawText: string, prepared: TPrepared) => TParsed,
  errorPrefix: string,
  signal?: AbortSignal,
): Promise<{ readonly payload: TParsed; readonly usage: BatchUsage; readonly calls: number }> {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort(new Error(`${errorPrefix} timeout`)) }, timeoutMs)
  const relay = (): void => controller.abort(signal?.reason)
  signal?.addEventListener('abort', relay, { once: true })
  const started = Date.now()
  try {
    const options = {
      provider: model.provider,
      model: model.model,
      system: prepared.system,
      messages: [{ role: 'user' as const, content: [{ type: 'text' as const, text: prepared.user }] }],
      temperature: prepared.temperature ?? 0.1,
      ...(model.effort === undefined ? {} : { reasoningEffort: model.effort }),
      maxTokens: prepared.maxOutputTokens,
      signal: controller.signal,
    }
    const chunks: BatchStreamChunk[] = []
    try {
      for await (const chunk of llm.stream(options as never)) {
        if (chunk.type === 'tool-call-delta') {
          throw charterError('CALIBRATION_MALFORMED', `${errorPrefix} returned an unexpected tool call`)
        }
        chunks.push(chunk as BatchStreamChunk)
      }
    } catch (error) {
      if (timedOut || signal?.aborted) {
        throw charterError('CALIBRATION_TIMEOUT', `${errorPrefix} timed out after ${timeoutMs}ms`)
      }
      throw error
    }
    if (timedOut || signal?.aborted) {
      throw charterError('CALIBRATION_TIMEOUT', `${errorPrefix} timed out after ${timeoutMs}ms`)
    }
    const finish = [...chunks].reverse().find(chunk => chunk.type === 'finish')
    if (finish?.type !== 'finish' || finish.reason?.kind !== 'stop') {
      throw charterError(
        'CALIBRATION_MALFORMED',
        `${errorPrefix} finished with ${finish?.type === 'finish' ? finish.reason?.kind : 'no-finish'}`,
      )
    }
    const payload = parseResponse(assembleBatchText(chunks), prepared)
    const usage = [...chunks].reverse().find(chunk => chunk.type === 'usage')
    return {
      payload,
      usage: {
        inputBytes: prepared.inputBytes,
        ...(usage?.usage?.outputTokens === undefined ? {} : { outputTokens: usage.usage.outputTokens }),
        ...(usage?.usage?.reasoningTokens === undefined ? {} : { reasoningTokens: usage.usage.reasoningTokens }),
        durationMs: Date.now() - started,
      },
      calls: 1,
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', relay)
  }
}

async function runBatchResilient<TItem, TPrepared extends GenericPreparedBatch<TItem>, TParsed>(
  llm: DraftLlmRuntime,
  model: BatchModelSpec,
  prepared: TPrepared,
  spec: BatchRunnerSpec<TItem, TPrepared, TParsed>,
  options: GenericBatchOptions,
  signal: AbortSignal,
  splitsLeft: number,
  out: GenericBatchResult<TParsed, TItem>[],
): Promise<void> {
  try {
    const result = await runOneLlmBatch(
      llm,
      model,
      prepared,
      options.timeoutMs,
      spec.parseResponse,
      spec.errorPrefix,
      signal,
    )
    out.push({
      ok: true,
      payload: result.payload,
      failedItems: [],
      usage: result.usage,
      calls: result.calls,
    })
  } catch (error) {
    if (splitsLeft <= 0 || prepared.items.length <= 1 || signal.aborted) {
      out.push({
        ok: false,
        failedItems: [...prepared.items],
        usage: { inputBytes: prepared.inputBytes, durationMs: 0 },
        calls: 1,
        error,
      })
      return
    }
    const middle = Math.ceil(prepared.items.length / 2)
    if (middle <= 0 || middle >= prepared.items.length) {
      out.push({
        ok: false,
        failedItems: [...prepared.items],
        usage: { inputBytes: prepared.inputBytes, durationMs: 0 },
        calls: 1,
        error,
      })
      return
    }
    // Always rebuild split requests via caller's `spec.buildPrepared`, so
    // custom system prompts (e.g. history scan / fact extraction) are never
    // replaced by calibration defaults on retry.
    const truncated = spec.truncatedOf?.(prepared) ?? false
    const leftPrepared = spec.buildPrepared(prepared.items.slice(0, middle), truncated)
    const rightPrepared = spec.buildPrepared(prepared.items.slice(middle), truncated)
    const leftResults: GenericBatchResult<TParsed, TItem>[] = []
    const rightResults: GenericBatchResult<TParsed, TItem>[] = []
    await Promise.all([
      runBatchResilient(llm, model, leftPrepared, spec, options, signal, splitsLeft - 1, leftResults),
      runBatchResilient(llm, model, rightPrepared, spec, options, signal, splitsLeft - 1, rightResults),
    ])
    out.push(...leftResults, ...rightResults)
  }
}

export async function mapWithConcurrency<T, R>(
  values: readonly T[],
  limit: number,
  fn: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length)
  let next = 0
  const workers = Array.from({ length: Math.min(Math.max(1, limit), values.length) }, async () => {
    while (true) {
      const index = next
      next += 1
      if (index >= values.length) return
      results[index] = await fn(values[index]!, index)
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * Execute planned batches with bounded concurrency, per-batch & global timeout,
 * and split-retry preserving each caller's prompt builder and strict parser.
 */
export async function runGenericBatchPlan<TItem, TPrepared extends GenericPreparedBatch<TItem>, TParsed>(
  llm: DraftLlmRuntime,
  model: BatchModelSpec,
  batches: readonly TPrepared[],
  spec: BatchRunnerSpec<TItem, TPrepared, TParsed>,
  options: GenericBatchOptions,
): Promise<readonly GenericBatchResult<TParsed, TItem>[][]> {
  if (batches.length === 0) return []
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error(`${spec.errorPrefix} run timeout`)), options.runTimeoutMs)
  try {
    return await mapWithConcurrency(batches, options.maxConcurrency, async batch => {
      const collected: GenericBatchResult<TParsed, TItem>[] = []
      await runBatchResilient(llm, model, batch, spec, options, controller.signal, options.retrySplitDepth, collected)
      return collected
    })
  } finally {
    clearTimeout(timer)
  }
}
