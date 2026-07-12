// Pixel-accurate pagination using @evenrealities/pretext — the same glyph
// metrics LVGL uses on the G2 firmware. Adapted from the official text-heavy
// template. Line height is fixed at 27px in EvenHub's LVGL build.

import { measureTextWrap } from '@evenrealities/pretext'

const LINE_HEIGHT = 27

export interface PaginateBox {
  width: number
  height: number
}

export function paginate(source: string, box: PaginateBox): string[] {
  const maxLines = Math.max(1, Math.floor(box.height / LINE_HEIGHT))
  const paragraphs = source.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
  if (paragraphs.length === 0) return ['']

  const pages: string[] = []
  let buffer: string[] = []
  let bufferLines = 0

  const flush = () => {
    if (!buffer.length) return
    pages.push(buffer.join('\n\n'))
    buffer = []
    bufferLines = 0
  }

  for (const para of paragraphs) {
    const paraLines = measureLines(para, box.width)

    if (paraLines > maxLines) {
      flush()
      pages.push(...splitParagraph(para, box.width, maxLines))
      continue
    }

    // +1 line for the blank between two paragraphs on the same page.
    const cost = paraLines + (buffer.length ? 1 : 0)
    if (bufferLines + cost > maxLines) {
      flush()
      buffer.push(para)
      bufferLines = paraLines
    } else {
      buffer.push(para)
      bufferLines += cost
    }
  }
  flush()
  return pages.length ? pages : ['']
}

function measureLines(text: string, width: number): number {
  // measureTextWrap counts wrapped lines for a single paragraph; explicit
  // newlines inside the paragraph must be measured per physical line.
  return text
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, measureTextWrap(line, width).lineCount), 0)
}

function splitParagraph(text: string, width: number, maxLines: number): string[] {
  const tokens = text.split(/(\s+)/)
  const chunks: string[] = []
  let current = ''

  for (const token of tokens) {
    const candidate = current + token
    if (measureLines(candidate, width) > maxLines && current.trim()) {
      chunks.push(current.trim())
      current = token.replace(/^\s+/, '')
    } else {
      current = candidate
    }
  }
  if (current.trim()) chunks.push(current.trim())
  return chunks
}
