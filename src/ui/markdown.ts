// Lossy markdown → plain text for the 576x288 monochrome display.
// Regex pass, no library: output has no styling anyway (no bold/size/color),
// so all formatting collapses to text + glyph prefixes.

import type { AgentActivity } from '../linear/types'
import { oneLine, truncate } from '../util/text'

const MAX_CODE_LINES = 10

export function markdownToGlasses(md: string): string {
  let text = md.replace(/\r\n/g, '\n')

  // Fenced code: keep verbatim, truncate long blocks.
  text = text.replace(/```[^\n]*\n([\s\S]*?)```/g, (_m, code: string) => {
    const lines = code.replace(/\n$/, '').split('\n')
    const kept = lines.slice(0, MAX_CODE_LINES)
    const extra = lines.length - kept.length
    return kept.join('\n') + (extra > 0 ? `\n(+${extra} more lines)` : '')
  })

  text = text
    // images before links
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[img]')
    // [text](url) -> text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // headings -> UPPERCASE line
    .replace(/^#{1,6}\s+(.+)$/gm, (_m, h: string) => h.toUpperCase())
    // bold/italic/strikethrough/inline-code markers stripped
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)([^*_\n]+)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    // blockquote
    .replace(/^>\s?/gm, '| ')
    // task lists / bullets normalized
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '- ')
    .replace(/^\s*[-*+]\s+/gm, '- ')
    // horizontal rules
    .replace(/^\s*([-*_]\s*){3,}$/gm, '---')

  // Tables: strip separator rows, join cells with " | ".
  text = text
    .split('\n')
    .filter(line => !/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line))
    .map(line => {
      if (/^\s*\|.*\|\s*$/.test(line)) {
        return line
          .replace(/^\s*\|/, '')
          .replace(/\|\s*$/, '')
          .split('|')
          .map(c => c.trim())
          .join(' | ')
      }
      return line
    })
    .join('\n')

  // Collapse 3+ blank lines.
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * Render one agent activity to plain text with a glyph prefix telling the
 * reader who/what it is at a glance on a monochrome screen.
 */
export function renderActivity(a: AgentActivity, opts: { showThoughts: boolean }): string | null {
  const c = a.content
  switch (c.__typename) {
    case 'AgentActivityPromptContent':
      return `> you: ${markdownToGlasses(c.body ?? '')}`
    case 'AgentActivityResponseContent':
      return markdownToGlasses(c.body ?? '')
    case 'AgentActivityThoughtContent':
      if (!opts.showThoughts) return null
      return `~ ${truncate(oneLine(markdownToGlasses(c.body ?? '')), 120)}`
    case 'AgentActivityActionContent': {
      const param = c.parameter ? ` ${truncate(oneLine(c.parameter), 40)}` : ''
      const result = c.result ? ` -> ${truncate(oneLine(c.result), 60)}` : ''
      return `[${c.action ?? 'action'}]${param}${result}`
    }
    case 'AgentActivityElicitationContent':
      return `? ${markdownToGlasses(c.body ?? '')}`
    case 'AgentActivityErrorContent':
      return `! ${markdownToGlasses(c.body ?? '')}`
    default:
      return null
  }
}

export function renderThread(
  activities: AgentActivity[],
  opts: { showThoughts: boolean },
): string {
  const parts: string[] = []
  for (const a of activities) {
    if (a.ephemeral) continue
    const rendered = renderActivity(a, opts)
    if (rendered && rendered.trim()) parts.push(rendered)
  }
  return parts.join('\n\n')
}

/**
 * Parse enumerable options out of an elicitation body (numbered or bulleted
 * lists) so the user can answer with one click instead of dictating.
 */
export function parseElicitationOptions(body: string): string[] {
  const plain = markdownToGlasses(body)
  const options: string[] = []
  for (const line of plain.split('\n')) {
    const m = line.match(/^\s*(?:\d+[.)]|-)\s+(.+)$/)
    if (m) options.push(m[1].trim())
  }
  // A lone bullet is usually formatting, not a choice set.
  return options.length >= 2 && options.length <= 8 ? options : []
}
