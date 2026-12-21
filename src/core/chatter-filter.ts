/**
 * Deterministic ZH/EN low-signal chatter detector and signal classifier.
 *
 * Used to keep casual confirmations, greetings, and check-in questions (for
 * example "又校对了一遍，看看能开始实施了吗") out of auto-prefilled proposals
 * and noisy history-scan candidates without calling an LLM.
 */

export type SignalHint = 'constraint' | 'decision' | 'deliverable' | 'environment' | 'chatter'

export interface SignalClassification {
  readonly chatter: boolean
  readonly signalHint: SignalHint
  readonly reason?: 'acknowledgement' | 'greeting' | 'check-in' | 'too-short' | 'question-only'
}

const CONSTRAINT_PATTERNS: readonly RegExp[] = [
  /(?:必须|严禁|禁止|不得|不要|不可|务必|只能|需要保证|要求|红线|约束|兼容|向后兼容|不允许|不修改|不删|不推送|不发布|不提交|不要动|绝不)/u,
  /\b(?:must|never|always|do not|don't|cannot|can't|forbidden|disallow(?:ed)?|required|constraint|invariant|strictly|keep compatibility|backward[s]?-compatible|read-?only|owner-?only)\b/iu,
]

const DECISION_PATTERNS: readonly RegExp[] = [
  /(?:决定|确定|选用|采用|改用|统一用|改为|方案|定案|选择|拍板|迁移到|保持使用|不再使用|废弃|替代|默认开启|默认关闭|拆分为|升级为|架构上)/u,
  /\b(?:decided|decision|we will|we'll|chosen|choose|selected|switch to|use .+ instead|adopt(?:ed)?|standardize on|default to|deprecated?|supersed(?:e|ed)|migrated? to|architecture)\b/iu,
]

const ENVIRONMENT_PATTERNS: readonly RegExp[] = [
  /(?:node(?:\.js)?\s*\d+|pnpm|npm|yarn|python\s*\d+|rust|go\s*\d+|postgres(?:ql)?|mysql|redis|sqlite|docker|macos|linux|windows|chrome|chromium|端口|路径|仓库|分支|环境变量|运行时|版本|依赖|配置文件|数据库)/iu,
  /\b(?:port\s+\d+|env(?:ironment)?|runtime|version\s+\d+|repo(?:sitory)?|branch|cwd|workspace|localhost:\d+|typescript|vitest|webpack|vite|react\s*\d+)\b/iu,
]

const DELIVERABLE_PATTERNS: readonly RegExp[] = [
  /(?:交付|实现|新增|重构|重写|补齐|修复|优化|编写|提交|打包|验收|截图|测试|文档|接口|组件|页面|迁移脚本|导出|导入)/u,
  /\b(?:implement|deliver(?:able)?|build|create|add|refactor|rewrite|fix|ship|pack|verify|test|document|endpoint|component|migration|export|import)\b/iu,
]

const ACK_EXACT_PATTERNS: readonly RegExp[] = [
  /^(?:好|好的|行|可以|收到|明白|了解|知道了|没问题|嗯+|哦+|对|对的|是的|继续|开始|开始吧|按这个来|就这么办|搞定|谢谢|多谢|辛苦了|再看看|先这样|先等等|等下|好的谢谢|ok|okay|sure|got it|sounds good|lgtm|yes|yep|yeah|no|nope|thanks|thank you|thx|continue|go ahead|proceed|ship it|looks good|alright|cool|nice|great|done)[!！。.,，~～?\s]*$/iu,
]

const GREETING_PATTERNS: readonly RegExp[] = [
  /^(?:你好|您好|嗨|哈喽|早|早上好|下午好|晚上好|在吗|hello|hi|hey|good morning|good afternoon|good evening)[!！。.,，~～?\s]*$/iu,
]

const CHECK_IN_PATTERNS: readonly RegExp[] = [
  /(?:看看能|能否|能不能|可以开始|开始实施了吗|开始执行了吗|怎么样了|进度如何|好了吗|搞好了吗|看完了吗|校对了一遍|检查了一遍|再确认一下|确认一下吧|先看一下|看一下吧|帮我看下|看下这个|有进展吗|下一步做什么|接下来呢|然后呢)/u,
  /^(?:can we start|ready to (?:start|implement|proceed|go)|shall we (?:start|proceed|begin)|any update|how(?:'s| is) it going|what(?:'s| is) next|double[- ]checked|just checking|checking in|looks ready\?)/iu,
  /(?:怎么看|觉得呢|对吗|是吗|对不对|行不行|好不好|是不是)[?？!！。\s]*$/u,
]

function normalizeForFilter(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

function hasCjk(text: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
}

function nonSpaceLength(text: string): number {
  return text.replace(/[\s\p{P}\p{S}]/gu, '').length
}

function matchesAny(text: string, patterns: readonly RegExp[]): boolean {
  return patterns.some(pattern => pattern.test(text))
}

export function classifySignalHint(raw: string): SignalClassification {
  const text = normalizeForFilter(raw)
  const effectiveLen = nonSpaceLength(text)
  const minLen = hasCjk(text) ? 6 : 12

  if (text.length === 0 || effectiveLen === 0) {
    return { chatter: true, signalHint: 'chatter', reason: 'too-short' }
  }
  if (matchesAny(text, ACK_EXACT_PATTERNS)) {
    return { chatter: true, signalHint: 'chatter', reason: 'acknowledgement' }
  }
  if (matchesAny(text, GREETING_PATTERNS)) {
    return { chatter: true, signalHint: 'chatter', reason: 'greeting' }
  }

  const hasConstraint = matchesAny(text, CONSTRAINT_PATTERNS)
  const hasDecision = matchesAny(text, DECISION_PATTERNS)
  const hasEnvironment = matchesAny(text, ENVIRONMENT_PATTERNS)
  const hasDeliverable = matchesAny(text, DELIVERABLE_PATTERNS)
  const strongDomainSignal = hasConstraint || hasDecision || hasEnvironment

  if (matchesAny(text, CHECK_IN_PATTERNS) && !strongDomainSignal) {
    return { chatter: true, signalHint: 'chatter', reason: 'check-in' }
  }

  if (text.length < 48 && /[?？]$/u.test(text) && !strongDomainSignal && !hasDeliverable) {
    return { chatter: true, signalHint: 'chatter', reason: 'question-only' }
  }

  if (hasConstraint) return { chatter: false, signalHint: 'constraint' }
  if (hasDecision) return { chatter: false, signalHint: 'decision' }
  if (hasEnvironment) return { chatter: false, signalHint: 'environment' }
  if (hasDeliverable) return { chatter: false, signalHint: 'deliverable' }

  if (effectiveLen < minLen) {
    return { chatter: true, signalHint: 'chatter', reason: 'too-short' }
  }

  return { chatter: false, signalHint: 'deliverable' }
}

export function isLowSignalChatter(raw: string): boolean {
  return classifySignalHint(raw).chatter
}
