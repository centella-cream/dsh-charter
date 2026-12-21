import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { charterRecordSchema, charterRecordV2Schema } from '../../src/core/schemas.js'
import { migrateRecordV2ToV3 } from '../../src/core/record.js'

interface LegacyFixture {
  readonly schemaVersion: number
  readonly record: unknown
}

function load(version: string): LegacyFixture {
  return JSON.parse(readFileSync(new URL(`../fixtures/record-${version}.json`, import.meta.url), 'utf8')) as LegacyFixture
}

describe('0.3.2 / 0.3.3 record downgrade compatibility', () => {
  for (const version of ['0.3.2', '0.3.3'] as const) {
    it(`reads an actual ${version}-produced v2 record without migration`, () => {
      const fixture = load(version)
      expect(fixture.schemaVersion).toBe(2)
      // The published v2 bytes still strict-parse as v2...
      const v2 = charterRecordV2Schema.safeParse(fixture.record)
      expect(v2.success).toBe(true)
      if (!v2.success) return
      expect(v2.data.recordSchemaVersion).toBe(2)
      expect(v2.data.current.items).toHaveLength(2)
      // ...and 0.4.0 reads them through the read-only v3 projection, which is
      // a pure version re-stamp: snapshot bytes and digests are unchanged.
      const projected = migrateRecordV2ToV3(v2.data)
      expect(projected.recordSchemaVersion).toBe(3)
      expect(projected.current.promptText).toBe(v2.data.current.promptText)
      expect(projected.current.stateDigest).toBe(v2.data.current.stateDigest)
      expect(charterRecordSchema.safeParse({ ...projected, recordSchemaVersion: 4 }).success).toBe(true)
      // The stored v2 shape itself must stay unreadable as v4 bytes: that
      // strict-parse failure is what fences older plugins.
      expect(charterRecordSchema.safeParse(fixture.record).success).toBe(false)
    })
  }
})
