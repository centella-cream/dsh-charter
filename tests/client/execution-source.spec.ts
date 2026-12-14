import { describe, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import { CharterSessionSource } from '../../src/client/store.js'

// The gateway client entry requires `window` on some DSH generations; these
// tests only exercise the source wrapper envelopes, so a structural stub is
// sufficient and portable across the compatibility matrix (mirrors
// tests/client/store.spec.ts).
vi.mock('@deepseek-ai/dsh-api-gateway/client', () => ({}))

/** Minimal ClientContext stand-in: locale only; remote is injected directly. */
function makeCtx(locale: string | undefined): never {
  return {
    locale: { getLocale: () => ({ active: locale }) },
  } as never
}

function makeRemote(probes: {
  collectDelta?: (request: { readonly sessionId: string; readonly targetLanguage?: 'zh' | 'en' }) => Promise<
    | { readonly ok: true; readonly value: { readonly deposited: number; readonly deduped: number; readonly throughSeq: number; readonly revision: number } }
    | { readonly ok: false; readonly error: unknown }
  >
  deltaStatus?: (request: { readonly sessionId: string }) => Promise<
    | { readonly ok: true; readonly value: { readonly latestSummarySeq: number; readonly watermarkSeq: number; readonly pending: boolean; readonly hasSummary: boolean; readonly collectable: boolean } }
    | { readonly ok: false; readonly error: unknown }
  >
  progressProposals?: (request: { readonly sessionId: string }) => Promise<
    | { readonly ok: true; readonly value: { readonly proposals: readonly { id: string }[] } }
    | { readonly ok: false; readonly error: unknown }
  >
}): never {
  return probes as never
}

function makeSource(locale: string | undefined, remote: unknown): CharterSessionSource {
  const source = new CharterSessionSource(makeCtx(locale), SessionId('ui-test') as never)
  ;(source as unknown as { remote: unknown }).remote = remote
  return source
}

describe('0.4.0 client source wrappers', () => {
  it('unwraps the { proposals } envelope from the remote', async () => {
    const remote = makeRemote({
      progressProposals: async () => ({ ok: true, value: { proposals: [{ id: 'p-1' }, { id: 'p-2' }] } }),
    })
    const source = makeSource('zh', remote)
    await expect(source.progressProposals()).resolves.toHaveLength(2)
  })

  it('unwraps the delta status and its collectability flags', async () => {
    const remote = makeRemote({
      deltaStatus: async () => ({
        ok: true,
        value: { latestSummarySeq: 3, watermarkSeq: 2, pending: false, hasSummary: true, collectable: true },
      }),
    })
    const source = makeSource('zh', remote)
    await expect(source.deltaStatus()).resolves.toMatchObject({
      latestSummarySeq: 3, hasSummary: true, collectable: true,
    })
  })

  it('passes the locale-derived target language to manual delta collection', async () => {
    const seen: Array<{ readonly sessionId: string; readonly targetLanguage?: 'zh' | 'en' }> = []
    const remote = makeRemote({
      collectDelta: async request => {
        seen.push(request)
        return { ok: true, value: { deposited: 0, deduped: 0, throughSeq: 1, revision: 1 } }
      },
    })
    const source = makeSource('zh', remote)
    const result = await source.collectDelta()
    expect(result).toMatchObject({ deposited: 0 })
    expect(seen[0]?.targetLanguage).toBe('zh')
  })

  it('omits the target language for unknown locales', async () => {
    const seen: Array<{ readonly sessionId: string; readonly targetLanguage?: 'zh' | 'en' }> = []
    const remote = makeRemote({
      collectDelta: async request => {
        seen.push(request)
        return { ok: true, value: { deposited: 0, deduped: 0, throughSeq: 1, revision: 1 } }
      },
    })
    const source = makeSource('fr', remote)
    await source.collectDelta()
    expect(seen[0]?.targetLanguage).toBeUndefined()
  })
})
