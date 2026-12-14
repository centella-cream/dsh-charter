/**
 * Split one history-scan candidate into reviewable atomic constraints.
 *
 * The history-scan prompt asks the model for atomic candidates, but models
 * routinely return one paragraph that contains several obligations. A single
 * Review Center checkbox for that paragraph cannot be reviewed or applied
 * independently, so split only on explicit list/sentence boundaries and keep
 * every fragment bound to the original source span.
 */
const MAX_ATOMIC_CHARS = 320
const MIN_ATOMIC_CHARS = 4

const BULLET = /^\s*(?:[-*•]|\(?\d+[.)、]|[一二三四五六七八九十]+[、.])\s*/u
const TRAILING_SPACE = /[ \t]+$/u

function cleanFragment(value: string): string {
  return value.replace(BULLET, '').replace(TRAILING_SPACE, '').trim()
}

function splitByPunctuation(value: string): string[] {
  return value.split(/(?<=[；;。])/u)
}

function splitLongFragment(value: string): string[] {
  if (value.length <= MAX_ATOMIC_CHARS) return [value]
  const sentences = splitByPunctuation(value)
  if (sentences.length > 1) return sentences
  // A single unpunctuated paragraph is still preferable to one checkbox for
  // every unrelated requirement. Split on the closest safe boundary available
  // (comma or whitespace) only when the fragment exceeds the reviewable cap.
  const comma = value.split(/(?<=[，,])/u)
  if (comma.length > 1) return comma
  const words = value.split(/(?<=\s)/u)
  const chunks: string[] = []
  let current = ''
  for (const word of words) {
    if (current.length > 0 && current.length + word.length > MAX_ATOMIC_CHARS) {
      chunks.push(current)
      current = ''
    }
    current += word
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

/** Return ordered, non-empty atomic fragments for one candidate. */
export function splitHistoryCandidateText(text: string): string[] {
  const lines = text.replace(/\r\n?/gu, '\n').split('\n')
  const fragments: string[] = []
  for (const line of lines) {
    const clauses = cleanFragment(line).split(/(?<=[；;。])/u)
    for (const clause of clauses) {
      for (const fragment of splitLongFragment(clause)) {
        const cleaned = cleanFragment(fragment)
        if (cleaned.length >= MIN_ATOMIC_CHARS) fragments.push(cleaned)
      }
    }
  }
  return fragments
}
