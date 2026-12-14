import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session'

declare module '@deepseek-ai/dsh-session' {
  interface SessionStore {
    /**
     * Test-only convenience retained across the DSH 0.2 → 0.3 store split.
     * Production code never calls this; see installSessionStore below.
     */
    create(id: SessionId, options?: {
      readonly meta?: unknown
      readonly seed?: readonly SessionEvent[]
      readonly inheritedEventCount?: number
    }): Session
  }
}

type CreateOptions = {
  readonly meta?: unknown
  readonly seed?: readonly SessionEvent[]
  readonly inheritedEventCount?: number
}

interface NewSessionModules {
  readonly buildSessionHeader: (id: SessionId, meta?: unknown) => unknown
  readonly checkSessionLog: (
    id: SessionId,
    header: unknown,
    seed: readonly SessionEvent[] | undefined,
    inheritedEventCount: number | undefined,
    mode: 'create',
  ) => {
    readonly header: unknown
    readonly events: readonly SessionEvent[]
    readonly inheritedEventCount: number
    readonly eventState: unknown
  }
}

function announceStartup(ctx: Context, session: Session): void {
  ctx.emit('agent/created', {
    agent: { id: session.id, session } as never,
    source: 'startup',
    signal: new AbortController().signal,
  } as never)
}

/**
 * Mount the Session store for the installed DSH line and normalize the test
 * convenience `ctx.sessions.create`.
 *
 * DSH 0.2 exposes a synchronous `SessionStore.create`; DSH 0.3 moved creation
 * to `ctx.sessionData` and requires Store prepare/enter/announce. Tests use the
 * same synchronous call site on both lines. The DSH 0.3 path mounts the
 * testkit MemorySessionDataService and builds the data synchronously through
 * its `replayDecodedLog`, so no test has to become asynchronous.
 */
export async function mountSessionStore(
  ctx: Context,
  options: { readonly emitAgent?: boolean } = {},
): Promise<void> {
  const emitAgent = options.emitAgent ?? true
  let storePlugin: unknown
  try {
    // Use a runtime specifier so the old-DSH compatibility matrix can compile
    // this file without the 0.3-only package being installed.
    const storeSpecifier = '@deepseek-ai/dsh-session-store'
    storePlugin = (await import(storeSpecifier)).default
  } catch {
    const legacySpecifier = '@deepseek-ai/dsh-session'
    storePlugin = (await import(legacySpecifier)).default
  }
  await (ctx.plugin as unknown as (plugin: unknown) => Promise<unknown>)(storePlugin)

  const sessions = ctx.sessions as unknown as {
    create?: (id: SessionId, options?: CreateOptions) => Session
    prepare?: (data: unknown, options: { readonly mode: 'create' }) => Session
    enter?: (session: Session) => () => void
    announce?: (session: Session) => void
  }
  if (typeof sessions.create === 'function') {
    if (!emitAgent) return
    const nativeCreate = sessions.create.bind(sessions)
    sessions.create = (id, createOptions) => {
      const session = nativeCreate(id, createOptions)
      announceStartup(ctx, session)
      return session
    }
    return
  }

  const testkitSpecifier = '@deepseek-ai/dsh-agent-loop-testkit'
  const testkit = await import(testkitSpecifier)
  await (ctx.plugin as unknown as (plugin: unknown) => Promise<unknown>)(testkit.MemorySessionDataService)
  const sessionSpecifier = '@deepseek-ai/dsh-session'
  const sessionModule = (await import(sessionSpecifier)) as unknown as NewSessionModules
  const sessionData = (ctx as unknown as {
    sessionData: {
      replayDecodedLog(log: {
        readonly header: unknown
        readonly events: readonly SessionEvent[]
        readonly inheritedEventCount: number
        readonly eventState: unknown
      }): unknown
    }
  }).sessionData

  sessions.create = (id, createOptions) => {
    const header = sessionModule.buildSessionHeader(id, createOptions?.meta)
    const log = sessionModule.checkSessionLog(
      id,
      header,
      createOptions?.seed,
      createOptions?.inheritedEventCount,
      'create',
    )
    const data = sessionData.replayDecodedLog({
      header: log.header,
      events: log.events,
      inheritedEventCount: log.inheritedEventCount,
      eventState: log.eventState,
    })
    const session = sessions.prepare!(data, { mode: 'create' })
    sessions.enter!(session)
    sessions.announce!(session)
    if (emitAgent) announceStartup(ctx, session)
    return session
  }
}
