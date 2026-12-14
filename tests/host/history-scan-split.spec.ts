import { describe, expect, it } from 'vitest'
import { splitHistoryCandidateText } from '../../src/host/history-scan.js'

describe('history scan candidate decomposition', () => {
  it('splits an aggregated paragraph on explicit sentence/list boundaries', () => {
    expect(splitHistoryCandidateText('必须修复 AE1；必须修复 AE2；并补齐验收测试。')).toEqual([
      '必须修复 AE1；',
      '必须修复 AE2；',
      '并补齐验收测试。',
    ])
  })

  it('strips list markers and preserves one fragment per line', () => {
    expect(splitHistoryCandidateText('- 修复 A\n2. 补齐 B\n- 提交 C')).toEqual(['修复 A', '补齐 B', '提交 C'])
  })

  it('keeps a short atomic candidate unchanged', () => {
    expect(splitHistoryCandidateText('运行时必须是 Node 22。')).toEqual(['运行时必须是 Node 22。'])
  })
})
