import { describe, expect, it } from 'vitest'
import { classifySignalHint, isLowSignalChatter } from '../../src/core/chatter-filter.js'

describe('chatter-filter', () => {
  it('flags casual check-ins, greetings, and acknowledgements in Chinese and English', () => {
    const noisy = [
      '又校对了一遍，看看能开始实施了吗',
      '好的',
      '收到，谢谢',
      '继续吧',
      '你好',
      'ok',
      'LGTM!',
      'sounds good',
      'Ready to start?',
      'Any update?',
      '下一步做什么？',
    ]
    for (const line of noisy) {
      expect(isLowSignalChatter(line), `expected chatter: ${line}`).toBe(true)
      expect(classifySignalHint(line).signalHint).toBe('chatter')
    }
  })

  it('keeps genuine constraints, decisions, environment facts, and deliverables', () => {
    expect(classifySignalHint('严禁修改 main 分支或推送远程仓库')).toMatchObject({
      chatter: false,
      signalHint: 'constraint',
    })
    expect(classifySignalHint('Keep the API backward-compatible with 0.4.x')).toMatchObject({
      chatter: false,
      signalHint: 'constraint',
    })
    expect(classifySignalHint('我们决定采用 PostgreSQL 作为主数据库')).toMatchObject({
      chatter: false,
      signalHint: 'decision',
    })
    expect(classifySignalHint('We decided to use Node 22 for this runtime')).toMatchObject({
      chatter: false,
      signalHint: 'decision',
    })
    expect(classifySignalHint('运行时是 Node 22，端口 3000')).toMatchObject({
      chatter: false,
      signalHint: 'environment',
    })
    expect(classifySignalHint('重写 src/client/charter.css 并补齐多主题截图')).toMatchObject({
      chatter: false,
      signalHint: 'deliverable',
    })
  })

  it('does not discard a check-in sentence that also states a hard rule', () => {
    const mixed = '再确认一下吧，发布前必须通过全部 17 个版本的兼容测试'
    expect(isLowSignalChatter(mixed)).toBe(false)
    expect(classifySignalHint(mixed).signalHint).toBe('constraint')
  })
})
