import { createDomParser } from './domFallback.js'

// Optional heavy document dependencies are lazily imported only when converting
// PDF, DOCX, PPTX, XLSX/XLS, or EPUB files. Core text/HTML/XML/CSV/JSON conversion
// works with zero runtime dependencies in both Node.js and browsers.

let cachedPdfjs = null
async function loadPdfjs() {
  if (cachedPdfjs) return cachedPdfjs
  const pdfjsLib = await import('pdfjs-dist')
  if (pdfjsLib.GlobalWorkerOptions) {
    try {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.mjs',
        import.meta.url
      ).toString()
    } catch {
      // Ignore worker URL resolution errors in non-browser runtimes
    }
  }
  cachedPdfjs = pdfjsLib
  return cachedPdfjs
}

async function loadOptionalDependency(pkgName, formatLabel) {
  try {
    return await import(pkgName)
  } catch (err) {
    const wrapped = new Error(
      `Converting ${formatLabel} requires optional peer dependency "${pkgName}". Install it with: npm install ${pkgName}`
    )
    wrapped.code = 'MISSING_OPTIONAL_DEPENDENCY'
    wrapped.cause = err
    throw wrapped
  }
}

// ─── Shared HTML → Markdown utility ─────────────────────────────────
// Inspired by MarkItDown's _CustomMarkdownify, converts HTML to clean Markdown

const DOM_ELEMENT_NODE = 1
const DOM_TEXT_NODE = 3

function htmlToMarkdown(html) {
  const parser = createDomParser()
  const doc = parser.parseFromString(html, 'text/html')
  return nodeToMarkdown(doc.body, 0).replace(/\n{3,}/g, '\n\n').trim()
}

export function nodeToMarkdown(node, listDepth = 0) {
  const textNodeType = typeof Node !== 'undefined' ? Node.TEXT_NODE : DOM_TEXT_NODE
  const elementNodeType = typeof Node !== 'undefined' ? Node.ELEMENT_NODE : DOM_ELEMENT_NODE

  if (node.nodeType === textNodeType) {
    return node.textContent.replace(/\s+/g, ' ')
  }

  if (node.nodeType !== elementNodeType) return ''

  const tag = node.tagName.toLowerCase()

  if (tag === 'li') {
    const isOrdered = node.parentElement?.tagName.toLowerCase() === 'ol'
    const siblings = Array.from(node.parentElement?.children || []).filter(
      el => el.tagName?.toLowerCase() === 'li'
    )
    const startAttr = isOrdered ? parseInt(node.parentElement?.getAttribute?.('start') || '1', 10) : 1
    const start = Number.isFinite(startAttr) && startAttr > 0 ? startAttr : 1
    const rawIdx = siblings.indexOf(node)
    const index = start + (rawIdx >= 0 ? rawIdx : 0)
    const indent = '  '.repeat(Math.max(0, listDepth))
    const prefix = isOrdered ? `${index}. ` : '- '

    const inlineParts = []
    const nestedListParts = []
    for (const child of Array.from(node.childNodes || [])) {
      const childTag = child.nodeType === elementNodeType ? child.tagName.toLowerCase() : ''
      if (childTag === 'ul' || childTag === 'ol') {
        const nested = nodeToMarkdown(child, listDepth + 1).replace(/^\n+|\n+$/g, '')
        if (nested) nestedListParts.push(nested)
      } else {
        inlineParts.push(nodeToMarkdown(child, listDepth))
      }
    }

    const ownText = inlineParts.join('').trim()
    const lines = []
    if (ownText) {
      const ownLines = ownText.split('\n').map(line => line.trim()).filter(Boolean)
      if (ownLines.length > 0) {
        lines.push(`${indent}${prefix}${ownLines[0]}`)
        for (let i = 1; i < ownLines.length; i++) {
          lines.push(`${indent}  ${ownLines[i]}`)
        }
      }
    } else if (nestedListParts.length > 0) {
      lines.push(`${indent}${prefix}`.trimEnd())
    }

    for (const nested of nestedListParts) {
      lines.push(nested)
    }

    return lines.length > 0 ? `${lines.join('\n')}\n` : ''
  }

  const children = Array.from(node.childNodes || [])
    .map(child => nodeToMarkdown(child, listDepth))
    .join('')

  switch (tag) {
    case 'h1': return `\n# ${children.trim()}\n\n`
    case 'h2': return `\n## ${children.trim()}\n\n`
    case 'h3': return `\n### ${children.trim()}\n\n`
    case 'h4': return `\n#### ${children.trim()}\n\n`
    case 'h5': return `\n##### ${children.trim()}\n\n`
    case 'h6': return `\n###### ${children.trim()}\n\n`
    case 'p': return `\n${children.trim()}\n\n`
    case 'br': return '\n'
    case 'hr': return '\n---\n\n'
    case 'strong':
    case 'b': return `**${children.trim()}**`
    case 'em':
    case 'i': return `*${children.trim()}*`
    case 'code': return `\`${children.trim()}\``
    case 'pre': return `\n\`\`\`\n${node.textContent.trim()}\n\`\`\`\n\n`
    case 'blockquote': return `\n> ${children.trim().replace(/\n/g, '\n> ')}\n\n`
    case 'a': {
      const href = node.getAttribute('href') || ''
      return `[${children.trim()}](${href})`
    }
    case 'img': {
      const rawAlt = (node.getAttribute('alt') || '').trim()
      const src = node.getAttribute('src') || ''
      const alt = rawAlt || (/^data:image\//i.test(src) ? '' : 'image')
      return `![${alt}](${src})`
    }
    case 'ul':
    case 'ol': return listDepth === 0 ? `\n${children}\n` : children
    case 'table': return `\n${convertTableElement(node)}\n\n`
    case 'thead':
    case 'tbody':
    case 'tfoot':
    case 'tr':
    case 'td':
    case 'th':
      return children
    case 'div':
    case 'section':
    case 'article':
    case 'main':
    case 'span':
    case 'nav':
    case 'header':
    case 'footer':
      return children
    case 'script':
    case 'style':
    case 'link':
    case 'meta':
      return ''
    default:
      return children
  }
}

function convertTableElement(tableNode) {
  const rows = Array.from(tableNode.querySelectorAll('tr'))
  if (rows.length === 0) return ''

  const matrix = rows.map(row =>
    Array.from(row.querySelectorAll('th, td')).map(cell =>
      cell.textContent.trim().replace(/\|/g, '\\|').replace(/\n/g, ' ')
    )
  )

  // Normalize column count
  const maxCols = Math.max(...matrix.map(r => r.length))
  matrix.forEach(row => {
    while (row.length < maxCols) row.push('')
  })

  if (matrix.length === 0 || maxCols === 0) return ''

  const header = matrix[0]
  const separator = header.map(() => '---')
  const body = matrix.slice(1)

  const lines = [
    '| ' + header.join(' | ') + ' |',
    '| ' + separator.join(' | ') + ' |',
    ...body.map(row => '| ' + row.join(' | ') + ' |')
  ]

  return lines.join('\n')
}

// ─── PDF Converter ───────────────────────────────────────────────────
// Inspired by MarkItDown's PdfConverter: table detection, partial-numbering merge

const PARTIAL_NUMBERING_RE = /^\.\d+$/

const PDF_PAGE_NUMBER_LINE_RE =
  /^(?:[-–—•·|]*\s*)?(?:(?:page|p\.?|pg\.?)\s*\d+(?:\s*(?:of|\/)\s*\d+)?|\d{1,4}(?:\s*(?:\/|of)\s*\d{1,4})?|[ivxlcdm]{1,6})(?:\s*[-–—•·|]*)?$/i

const PDF_DATE_TOKEN_RE =
  /\b(?:\d{1,4}[/\-.]\d{1,2}[/\-.]\d{1,4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4}|\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?)\b/gi

const PDF_PAGE_TOKEN_RE = /\b(?:page|pg\.?|p\.?)\s*\d+(?:\s*(?:of|\/)\s*\d+)?\b/gi
const PDF_URL_TOKEN_RE = /https?:\/\/\S+/gi

function isPdfHeaderOrPageNoiseLine(rawLine) {
  const line = String(rawLine || '').trim().replace(/\s+/g, ' ')
  if (!line) return true
  if (PDF_PAGE_NUMBER_LINE_RE.test(line)) return true

  const nonWhitespaceLen = line.replace(/\s+/g, '').length
  if (nonWhitespaceLen <= 60) {
    const stripped = line
      .replace(PDF_URL_TOKEN_RE, ' ')
      .replace(PDF_DATE_TOKEN_RE, ' ')
      .replace(PDF_PAGE_TOKEN_RE, ' ')
      .replace(/\d+/g, ' ')
      .replace(/[^\p{L}\s]/gu, ' ')
      .trim()

    const remainingLetters = (stripped.match(/\p{L}/gu) || []).length
    if (remainingLetters <= 4) {
      return true
    }
  }

  return false
}

export function isLikelyScannedPdf({ totalPages, totalExtractedChars, pageLines = [] }) {
  if (totalExtractedChars === 0) {
    return true
  }

  const safePages = Math.max(1, totalPages || pageLines.length || 1)
  const avgCharsPerPage = totalExtractedChars / safePages
  if (safePages >= 2 && avgCharsPerPage <= 35) {
    return true
  }

  // Detect repeated short running headers/footers across pages
  const repeatedHeaderKeys = new Set()
  if (safePages >= 2 && pageLines.length > 0) {
    const linePageCounts = new Map()
    const repeatThreshold = Math.max(2, Math.ceil(safePages * 0.5))

    for (const linesOnPage of pageLines) {
      const seenOnPage = new Set()
      for (const rawLine of linesOnPage) {
        const normalized = String(rawLine || '').trim().replace(/\s+/g, ' ').toLowerCase()
        if (!normalized || normalized.length > 80 || seenOnPage.has(normalized)) continue
        seenOnPage.add(normalized)
        linePageCounts.set(normalized, (linePageCounts.get(normalized) || 0) + 1)
      }
    }

    for (const [key, count] of linePageCounts.entries()) {
      if (count >= repeatThreshold) {
        repeatedHeaderKeys.add(key)
      }
    }
  }

  let substantiveLineCount = 0
  let substantiveChars = 0

  for (const linesOnPage of pageLines) {
    for (const rawLine of linesOnPage) {
      const normalized = String(rawLine || '').trim().replace(/\s+/g, ' ')
      if (!normalized) continue
      if (isPdfHeaderOrPageNoiseLine(normalized)) continue
      if (repeatedHeaderKeys.has(normalized.toLowerCase())) continue

      substantiveLineCount += 1
      substantiveChars += normalized.replace(/\s+/g, '').length
    }
  }

  if (pageLines.length > 0) {
    if (substantiveLineCount === 0) {
      return true
    }
    if (safePages >= 2 && substantiveChars / safePages <= 20) {
      return true
    }
  }

  return false
}

const PDF_COMPOUND_PREFIXES = new Set([
  'co',
  'pre',
  'non',
  'self',
  'anti',
  'sub',
  'ex',
  'auto',
  'multi',
  'e',
  're',
  'vice',
  'bem',
  'mal',
  'post',
  'semi',
  'pré',
  'pós',
  'recém',
  'além',
])

const FENCE_LINE_RE = /^(`{3,}|~{3,})/
const PROTECTED_MARKDOWN_LINE_RE = /^(?:\||#|<!--|>|[-*+]\s+|\d+[.)]\s+|(?:[-*_]\s*){3,}$)/
const URL_OR_PATH_TOKEN_RE = /(?:https?:\/\/|ftp:\/\/|www\.|\/|@)/i
const CONT_URL_RE = /^(?:https?:\/\/|ftp:\/\/|www\.)/i

function isProtectedPdfMarkdownLine(line) {
  const trimmed = line.trim()
  if (!trimmed) return true
  return PROTECTED_MARKDOWN_LINE_RE.test(trimmed)
}

function canRejoinTrailingHyphen(trimmedLine) {
  // Soft hyphen at end of line is an explicit discretionary wrap marker
  if (trimmedLine.endsWith('\u00AD')) {
    const beforeSoft = trimmedLine.slice(0, -1).replace(/\u00AD/g, '')
    const tokenMatch = beforeSoft.match(/(\S+)$/)
    if (!tokenMatch) return false
    const token = tokenMatch[1]
    if (URL_OR_PATH_TOKEN_RE.test(token)) return false
    return /\p{L}$/u.test(token)
  }

  // Hard ASCII hyphen (-) or Unicode hyphen (\u2010)
  const hardMatch = trimmedLine.match(/(\S+)([-\u2010])$/)
  if (!hardMatch) return false

  const tokenBody = hardMatch[1].replace(/\u00AD/g, '')
  if (URL_OR_PATH_TOKEN_RE.test(tokenBody)) return false

  const cleaned = tokenBody.replace(/^[\p{Ps}\p{Pi}"'«]+/u, '')
  if (!/^(?:[\p{L}]+['\u2019-])?[\p{L}]+$/u.test(cleaned)) return false

  const fragmentMatch = cleaned.match(/([\p{L}]+)$/u)
  if (!fragmentMatch) return false

  const leftFragment = fragmentMatch[1]
  // Require at least 3 Unicode letters to avoid false joins on short prefixes
  if (Array.from(leftFragment).length < 3) return false
  // Preserve all-caps acronyms (e.g., COVID-, PDF-, LLM-, HTTP-)
  if (!/\p{Ll}/u.test(leftFragment)) return false
  // Preserve conservative English and Portuguese compound prefixes
  if (PDF_COMPOUND_PREFIXES.has(leftFragment.toLowerCase())) return false

  return true
}

export function dehyphenatePdfLines(text) {
  if (typeof text !== 'string' || !text) {
    return typeof text === 'string' ? text : ''
  }

  const lines = text.split(/\r?\n/)
  const result = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  let i = 0

  while (i < lines.length) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()
    const fenceMatch = trimmed.match(FENCE_LINE_RE)

    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!inFence) {
        inFence = true
        fenceChar = marker[0]
        fenceLen = marker.length
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false
        fenceChar = ''
        fenceLen = 0
      }
      result.push(rawLine)
      i++
      continue
    }

    if (inFence || isProtectedPdfMarkdownLine(rawLine)) {
      result.push(rawLine)
      i++
      continue
    }

    let current = rawLine
    while (true) {
      const trimmedRight = current.replace(/[ \t]+$/, '')
      if (!canRejoinTrailingHyphen(trimmedRight)) {
        break
      }

      let nextIdx = i + 1
      while (nextIdx < lines.length && !lines[nextIdx].trim()) {
        nextIdx++
      }
      if (nextIdx >= lines.length) {
        break
      }

      const nextRaw = lines[nextIdx]
      const nextTrimmed = nextRaw.trim()
      if (FENCE_LINE_RE.test(nextTrimmed) || isProtectedPdfMarkdownLine(nextRaw)) {
        break
      }

      if (!/^\p{Ll}/u.test(nextTrimmed)) {
        break
      }

      const contMatch = nextTrimmed.match(/^(\S+)(?:\s+([\s\S]+))?$/)
      if (!contMatch) {
        break
      }

      const firstWord = contMatch[1]
      if (CONT_URL_RE.test(firstWord)) {
        break
      }

      const rest = contMatch[2] ? contMatch[2].trim() : ''
      const joinedLeft = trimmedRight.slice(0, -1).replace(/\u00AD/g, '') + firstWord
      current = rest ? `${joinedLeft} ${rest}` : joinedLeft
      i = nextIdx
    }

    result.push(current.replace(/\u00AD/g, ''))
    i++
  }

  return result.join('\n')
}

function mergePartialNumberingLines(text) {
  const lines = text.split('\n')
  const result = []
  let i = 0

  while (i < lines.length) {
    const stripped = lines[i].trim()
    if (PARTIAL_NUMBERING_RE.test(stripped)) {
      let j = i + 1
      while (j < lines.length && !lines[j].trim()) j++
      if (j < lines.length) {
        result.push(`${stripped} ${lines[j].trim()}`)
        i = j + 1
      } else {
        result.push(lines[i])
        i++
      }
    } else {
      result.push(lines[i])
      i++
    }
  }

  return result.join('\n')
}

export function splitPdfMultiColumnItems(items, yTolerance = 5) {
  const validItems = Array.isArray(items)
    ? items.filter(it => it && typeof it.str === 'string' && it.str.trim() && Array.isArray(it.transform))
    : []
  if (validItems.length === 0) return []

  const getStartX = it => Number(it.transform[4]) || 0
  const getEndX = it => {
    const startX = getStartX(it)
    if (Number.isFinite(it.width) && it.width > 0) return startX + it.width
    return startX + it.str.trim().length * 4
  }

  const rowsByY = new Map()
  let minX = Infinity
  let maxX = -Infinity

  for (const item of validItems) {
    const x = getStartX(item)
    const endX = getEndX(item)
    if (x < minX) minX = x
    if (endX > maxX) maxX = endX
    const yKey = Math.round((Number(item.transform[5]) || 0) / yTolerance) * yTolerance
    if (!rowsByY.has(yKey)) rowsByY.set(yKey, [])
    rowsByY.get(yKey).push(item)
  }

  const sortedYKeys = Array.from(rowsByY.keys()).sort((a, b) => b - a)
  const sortedRows = sortedYKeys.map(yKey => ({
    yKey,
    items: rowsByY.get(yKey).sort((a, b) => getStartX(a) - getStartX(b)),
  }))

  const totalSpan = maxX - minX
  if (totalSpan > 0 && sortedRows.length >= 4) {
    const minGutterGap = totalSpan * 0.2
    const candidateSplits = []

    for (const row of sortedRows) {
      if (row.items.length < 2) continue
      let bestGap = 0
      let bestSplit = null
      for (let i = 0; i < row.items.length - 1; i++) {
        const cur = row.items[i]
        const next = row.items[i + 1]
        const curEnd = Math.min(getEndX(cur), getStartX(next))
        const gap = getStartX(next) - curEnd
        if (gap > bestGap) {
          bestGap = gap
          bestSplit = (curEnd + getStartX(next)) / 2
        }
      }
      if (bestSplit !== null && bestGap >= minGutterGap) {
        candidateSplits.push(bestSplit)
      }
    }

    if (candidateSplits.length >= 4) {
      const sortedSplits = candidateSplits.slice().sort((a, b) => a - b)
      const gutterX = sortedSplits[Math.floor(sortedSplits.length / 2)]
      const hasBridge = sortedRows.some(row => {
        for (const item of row.items) {
          const sx = getStartX(item)
          const ex = getEndX(item)
          if (sx < gutterX - 8 && ex > gutterX + 8) return true
        }
        for (let i = 0; i < row.items.length - 1; i++) {
          const curEnd = Math.min(getEndX(row.items[i]), getStartX(row.items[i + 1]))
          const nextStart = getStartX(row.items[i + 1])
          if (curEnd <= gutterX && nextStart >= gutterX && nextStart - curEnd < totalSpan * 0.12) {
            return true
          }
        }
        return false
      })

      if (!hasBridge) {
        const leftLines = []
        const rightLines = []
        for (const row of sortedRows) {
          const left = []
          const right = []
          for (const item of row.items) {
            if (getStartX(item) < gutterX) {
              left.push(item.str.trim())
            } else {
              right.push(item.str.trim())
            }
          }
          if (left.length > 0) leftLines.push(left.join(' ').trim())
          if (right.length > 0) rightLines.push(right.join(' ').trim())
        }
        if (leftLines.length >= 2 && rightLines.length >= 2) {
          return [...leftLines, '', ...rightLines]
        }
      }
    }
  }

  return sortedRows
    .map(row => row.items.map(it => it.str.trim()).filter(Boolean).join(' ').trim())
    .filter(Boolean)
}

export function deduplicateRepeatedTableRows(pageTables) {
  if (!Array.isArray(pageTables) || pageTables.length === 0) return []

  const normalizeRowKey = row =>
    Array.isArray(row)
      ? row.map(cell => String(cell ?? '').trim().replace(/\s+/g, ' ').toLowerCase()).join('\u0000')
      : ''

  let primaryHeaderKey = null

  return pageTables.map((tableRows, pageIdx) => {
    if (!Array.isArray(tableRows) || tableRows.length === 0) return []

    const cleaned = []
    for (const row of tableRows) {
      if (!Array.isArray(row)) continue
      const joined = row.map(c => String(c ?? '').trim()).filter(Boolean).join(' ')
      if (!joined) continue
      if (isPdfHeaderOrPageNoiseLine(joined)) continue

      const rowKey = normalizeRowKey(row)
      if (primaryHeaderKey === null) {
        primaryHeaderKey = rowKey
        cleaned.push(row)
        continue
      }

      if (pageIdx > 0 && rowKey === primaryHeaderKey) {
        continue
      }

      cleaned.push(row)
    }

    return cleaned
  })
}

async function convertPdf(file) {
  let pdfjsLib
  try {
    pdfjsLib = await loadPdfjs()
  } catch (err) {
    const wrapped = new Error(
      'Converting PDF requires optional peer dependency "pdfjs-dist". Install it with: npm install pdfjs-dist'
    )
    wrapped.code = 'MISSING_OPTIONAL_DEPENDENCY'
    wrapped.cause = err
    throw wrapped
  }

  const arrayBuffer = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise
  const totalPages = pdf.numPages
  let totalExtractedChars = 0
  const pageCharCounts = []
  const pageLines = []
  const parsedPages = []

  for (let i = 1; i <= totalPages; i++) {
    const page = await pdf.getPage(i)
    const textContent = await page.getTextContent()

    let pageChars = 0
    for (const item of textContent.items) {
      if (item.str) {
        const count = item.str.replace(/\s+/g, '').length
        pageChars += count
        totalExtractedChars += count
      }
    }
    pageCharCounts.push(pageChars)

    const yTolerance = 5
    const rowsByY = new Map()

    for (const item of textContent.items) {
      if (!item.str.trim()) continue
      const yKey = Math.round(item.transform[5] / yTolerance) * yTolerance
      if (!rowsByY.has(yKey)) rowsByY.set(yKey, [])
      rowsByY.get(yKey).push(item)
    }

    const sortedYKeys = Array.from(rowsByY.keys()).sort((a, b) => b - a)

    const rowData = sortedYKeys.map(yKey => {
      const items = rowsByY.get(yKey).sort((a, b) => a.transform[4] - b.transform[4])
      return items.map(it => it.str.trim()).filter(Boolean)
    })

    const currentPageLines = rowData
      .map(cells => cells.join(' ').trim())
      .filter(Boolean)
    pageLines.push(currentPageLines)

    const multiColumnRows = rowData.filter(r => r.length >= 2)
    const isTabular = multiColumnRows.length >= 3 &&
      multiColumnRows.length > rowData.length * 0.4

    parsedPages.push({
      pageNumber: i,
      isTabular,
      rowData,
      items: textContent.items,
    })
  }

  const tabularIndices = []
  const tabularMatrices = []
  for (let idx = 0; idx < parsedPages.length; idx++) {
    if (parsedPages[idx].isTabular) {
      tabularIndices.push(idx)
      tabularMatrices.push(parsedPages[idx].rowData)
    }
  }

  const dedupedTables = deduplicateRepeatedTableRows(tabularMatrices)
  const dedupedByPage = new Map()
  for (let t = 0; t < tabularIndices.length; t++) {
    dedupedByPage.set(tabularIndices[t], dedupedTables[t])
  }

  const markdownLines = []
  markdownLines.push(`# ${file.name.replace(/\.pdf$/i, '')}`)
  markdownLines.push('')

  for (let idx = 0; idx < parsedPages.length; idx++) {
    const pageEntry = parsedPages[idx]
    markdownLines.push(`<!-- Page ${pageEntry.pageNumber} -->`)
    markdownLines.push('')

    if (pageEntry.isTabular) {
      const cleanedRows = dedupedByPage.get(idx) || []
      if (cleanedRows.length > 0) {
        const maxCols = Math.max(...cleanedRows.map(r => r.length))
        const normalizedRows = cleanedRows.map(row => {
          const copy = row.slice()
          while (copy.length < maxCols) copy.push('')
          return copy
        })

        const isContinuation = tabularIndices.indexOf(idx) > 0
        if (!isContinuation) {
          const header = normalizedRows[0]
          const sep = header.map(() => '---')
          markdownLines.push('| ' + header.join(' | ') + ' |')
          markdownLines.push('| ' + sep.join(' | ') + ' |')
          for (let r = 1; r < normalizedRows.length; r++) {
            markdownLines.push('| ' + normalizedRows[r].join(' | ') + ' |')
          }
        } else {
          for (let r = 0; r < normalizedRows.length; r++) {
            markdownLines.push('| ' + normalizedRows[r].join(' | ') + ' |')
          }
        }
        markdownLines.push('')
      }
    } else {
      const pageProseLines = splitPdfMultiColumnItems(pageEntry.items)
      if (pageProseLines.length > 0) {
        markdownLines.push(dehyphenatePdfLines(pageProseLines.join('\n')))
      }
    }

    if (pageEntry.pageNumber < totalPages) {
      markdownLines.push('')
      markdownLines.push('---')
      markdownLines.push('')
    }
  }

  if (isLikelyScannedPdf({ totalPages, totalExtractedChars, pageCharCounts, pageLines })) {
    const err = new Error(
      'This PDF appears to be scanned or image-only (no selectable body text found beyond minimal headers, dates, or page numbers). Browser PDF parsing cannot run OCR, so install the free MarkItDown Desktop app from the Microsoft Store for bundled offline Tesseract OCR.'
    )
    err.code = 'SCANNED_PDF_REQUIRES_OCR'
    throw err
  }

  const rawMarkdown = markdownLines.join('\n')
  const markdown = mergePartialNumberingLines(rawMarkdown)

  return { markdown, pageCount: totalPages }
}

// ─── DOCX Converter ──────────────────────────────────────────────────
// Uses mammoth (same as MarkItDown) with style-map support

const DOCX_BASE64_IMAGE_RE =
  /!\[([^\]]*)\]\(\s*<?data:image\/([a-zA-Z0-9.+-]+);base64[^)]*\)/gi

function normalizeDocxImageFormat(rawFormat) {
  let cleaned = String(rawFormat || '').trim().toLowerCase()
  if (cleaned === 'svg+xml') return 'SVG'
  if (cleaned.startsWith('x-')) cleaned = cleaned.slice(2)
  if (cleaned.includes('+')) cleaned = cleaned.split('+')[0]
  return (cleaned || 'IMAGE').toUpperCase()
}

export function sanitizeDocxBase64Images(markdown) {
  if (typeof markdown !== 'string' || !markdown) {
    return typeof markdown === 'string' ? markdown : ''
  }

  const lines = markdown.split(/\r?\n/)
  const segments = []
  let buffer = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0

  for (const line of lines) {
    const trimmed = line.trim()
    const fenceMatch = trimmed.match(FENCE_LINE_RE)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!inFence) {
        if (buffer.length > 0) {
          segments.push({ isFence: false, text: buffer.join('\n') })
          buffer = []
        }
        inFence = true
        fenceChar = marker[0]
        fenceLen = marker.length
        buffer.push(line)
        continue
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        buffer.push(line)
        segments.push({ isFence: true, text: buffer.join('\n') })
        buffer = []
        inFence = false
        fenceChar = ''
        fenceLen = 0
        continue
      }
    }
    buffer.push(line)
  }

  if (buffer.length > 0) {
    segments.push({ isFence: inFence, text: buffer.join('\n') })
  }

  let imageCount = 0
  return segments
    .map(segment => {
      if (segment.isFence) return segment.text
      return segment.text.replace(DOCX_BASE64_IMAGE_RE, (_match, rawAlt, rawFormat) => {
        imageCount += 1
        const fmt = normalizeDocxImageFormat(rawFormat)
        const cleanAlt = String(rawAlt || '').replace(/\s+/g, ' ').replace(/\*/g, '').trim()
        if (cleanAlt) {
          return `*[Embedded Image #${imageCount} (${fmt}): ${cleanAlt}]*`
        }
        return `*[Embedded Image #${imageCount} (${fmt}) omitted from text-only Markdown]*`
      })
    })
    .join('\n')
}

async function convertDocx(file) {
  const mammoth = await loadOptionalDependency('mammoth', 'DOCX')
  const arrayBuffer = await file.arrayBuffer()

  const styleMap = [
    "p[style-name='Title'] => h1:fresh",
    "p[style-name='Subtitle'] => h2:fresh",
    "p[style-name='Heading 1'] => h1:fresh",
    "p[style-name='Heading 2'] => h2:fresh",
    "p[style-name='Heading 3'] => h3:fresh",
    "p[style-name='Heading 4'] => h4:fresh",
    "p[style-name='Heading 5'] => h5:fresh",
    "p[style-name='Heading 6'] => h6:fresh",
  ]

  const result = await mammoth.convertToHtml({
    arrayBuffer,
    styleMap: styleMap.join('\n'),
  })

  let markdown = sanitizeDocxBase64Images(htmlToMarkdown(result.value))

  if (result.messages.length > 0) {
    const warnings = result.messages
      .filter(m => m.type === 'warning')
      .map(m => `<!-- Warning: ${m.message} -->`)
      .join('\n')
    if (warnings) {
      markdown = warnings + '\n\n' + markdown
    }
  }

  return { markdown, pageCount: null }
}

// ─── PPTX Converter ──────────────────────────────────────────────────

async function convertPptx(file) {
  const jszipMod = await loadOptionalDependency('jszip', 'PPTX')
  const JSZip = jszipMod.default || jszipMod
  const arrayBuffer = await file.arrayBuffer()
  const zip = await JSZip.loadAsync(arrayBuffer)

  const slideFiles = Object.keys(zip.files)
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)/)[1], 10)
      const numB = parseInt(b.match(/slide(\d+)/)[1], 10)
      return numA - numB
    })

  const markdownLines = []
  markdownLines.push(`# ${file.name.replace(/\.pptx$/i, '')}`)
  markdownLines.push('')

  const parser = createDomParser()

  for (let i = 0; i < slideFiles.length; i++) {
    const slideXml = await zip.files[slideFiles[i]].async('text')
    const doc = parser.parseFromString(slideXml, 'text/xml')

    markdownLines.push(`<!-- Slide number: ${i + 1} -->`)
    markdownLines.push('')

    const titleEl = doc.querySelector('*|sp *|nvSpPr *|nvPr *|ph[type="title"], *|sp *|nvSpPr *|nvPr *|ph[type="ctrTitle"]')
    let slideTitle = null
    if (titleEl) {
      const spEl = titleEl.closest('sp') || findAncestor(titleEl, 'sp')
      if (spEl) {
        const titleTexts = extractDrawingMlText(spEl)
        if (titleTexts.length > 0) slideTitle = titleTexts.join(' ')
      }
    }

    markdownLines.push(slideTitle ? `## ${slideTitle}` : `## Slide ${i + 1}`)
    markdownLines.push('')

    const tables = doc.querySelectorAll('*')
    const tblElements = Array.from(tables).filter(el => el.localName === 'tbl' && el.namespaceURI?.includes('drawingml'))

    for (const tbl of tblElements) {
      const tableRows = Array.from(tbl.children).filter(el => el.localName === 'tr')
      if (tableRows.length > 0) {
        const matrix = tableRows.map(tr => {
          const cells = Array.from(tr.children).filter(el => el.localName === 'tc')
          return cells.map(tc => {
            const texts = []
            const tEls = tc.querySelectorAll('*')
            for (const el of tEls) {
              if (el.localName === 't' && el.namespaceURI?.includes('drawingml')) {
                texts.push(el.textContent)
              }
            }
            return texts.join(' ').trim().replace(/\|/g, '\\|')
          })
        })

        const maxCols = Math.max(...matrix.map(r => r.length))
        matrix.forEach(row => { while (row.length < maxCols) row.push('') })

        if (matrix.length > 0 && maxCols > 0) {
          const header = matrix[0]
          markdownLines.push('| ' + header.join(' | ') + ' |')
          markdownLines.push('| ' + header.map(() => '---').join(' | ') + ' |')
          for (let r = 1; r < matrix.length; r++) {
            markdownLines.push('| ' + matrix[r].join(' | ') + ' |')
          }
          markdownLines.push('')
        }
      }
    }

    const textContent = extractTextFromXml(slideXml)
    if (textContent.length > 0) {
      for (const text of textContent) {
        markdownLines.push(text)
      }
    } else if (!slideTitle && tblElements.length === 0) {
      markdownLines.push('*[No text content]*')
    }

    markdownLines.push('')
    if (i < slideFiles.length - 1) {
      markdownLines.push('---')
      markdownLines.push('')
    }
  }

  return { markdown: markdownLines.join('\n'), pageCount: slideFiles.length }
}

function findAncestor(el, localName) {
  let current = el.parentElement
  while (current) {
    if (current.localName === localName) return current
    current = current.parentElement
  }
  return null
}

function extractDrawingMlText(element) {
  const texts = []
  const allEls = element.querySelectorAll('*')
  for (const el of allEls) {
    if (el.localName === 't' && el.namespaceURI?.includes('drawingml')) {
      const t = el.textContent.trim()
      if (t) texts.push(t)
    }
  }
  return texts
}

function extractTextFromXml(xml) {
  const parser = createDomParser()
  const doc = parser.parseFromString(xml, 'text/xml')
  const texts = []
  const elements = doc.querySelectorAll('*')
  let currentParagraph = ''

  for (const el of elements) {
    if (el.localName === 'p' && el.namespaceURI?.includes('drawingml')) {
      if (currentParagraph.trim()) {
        texts.push(currentParagraph.trim())
      }
      currentParagraph = ''
    }
    if (el.localName === 't' && el.namespaceURI?.includes('drawingml')) {
      currentParagraph += el.textContent
    }
  }
  if (currentParagraph.trim()) {
    texts.push(currentParagraph.trim())
  }

  return texts.filter(t => t.length > 0)
}

// ─── XLSX Converter ──────────────────────────────────────────────────

async function convertXlsx(file) {
  const XLSX = await loadOptionalDependency('xlsx', 'XLSX/XLS')
  const arrayBuffer = await file.arrayBuffer()
  const workbook = XLSX.read(arrayBuffer, { type: 'array' })
  const markdownLines = []

  markdownLines.push(`# ${file.name.replace(/\.xlsx?$/i, '')}`)
  markdownLines.push('')

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })

    markdownLines.push(`## Sheet: ${sheetName}`)
    markdownLines.push('')

    if (data.length === 0) {
      markdownLines.push('*[Empty sheet]*')
      markdownLines.push('')
      continue
    }

    const nonEmptyRows = data.filter(row => row.some(cell => String(cell).trim() !== ''))
    if (nonEmptyRows.length === 0) {
      markdownLines.push('*[Empty sheet]*')
      markdownLines.push('')
      continue
    }

    const maxCols = Math.max(...nonEmptyRows.map(r => r.length))
    const normalizedRows = nonEmptyRows.map(row =>
      Array.from({ length: maxCols }, (_, i) =>
        String(row[i] ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
      )
    )

    const header = normalizedRows[0]
    const separator = header.map(() => '---')
    markdownLines.push('| ' + header.join(' | ') + ' |')
    markdownLines.push('| ' + separator.join(' | ') + ' |')
    for (let r = 1; r < normalizedRows.length; r++) {
      markdownLines.push('| ' + normalizedRows[r].join(' | ') + ' |')
    }
    markdownLines.push('')
  }

  return { markdown: markdownLines.join('\n'), pageCount: workbook.SheetNames.length }
}

// ─── CSV Converter ───────────────────────────────────────────────────

async function convertCsv(file) {
  const text = (await file.text()).replace(/^\uFEFF/, '')
  const lines = text.split(/\r?\n/).filter(line => line.trim())

  if (lines.length === 0) {
    return { markdown: '*[Empty CSV file]*', pageCount: null }
  }

  const firstLine = lines[0]
  const tabCount = (firstLine.match(/\t/g) || []).length
  const commaCount = (firstLine.match(/,/g) || []).length
  const semicolonCount = (firstLine.match(/;/g) || []).length
  const delimiter = tabCount > commaCount && tabCount > semicolonCount ? '\t'
    : semicolonCount > commaCount ? ';'
      : ','

  const parseLine = (line) => {
    const cells = []
    let current = ''
    let inQuotes = false

    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < line.length && line[i + 1] === '"') {
            current += '"'
            i++
          } else {
            inQuotes = false
          }
        } else {
          current += ch
        }
      } else {
        if (ch === '"') {
          inQuotes = true
        } else if (ch === delimiter) {
          cells.push(current.trim())
          current = ''
        } else {
          current += ch
        }
      }
    }
    cells.push(current.trim())
    return cells
  }

  const rows = lines.map(parseLine)
  const maxCols = Math.max(...rows.map(r => r.length))
  const normalized = rows.map(row => {
    while (row.length < maxCols) row.push('')
    return row.map(cell => cell.replace(/\|/g, '\\|'))
  })

  const markdownLines = []
  markdownLines.push(`# ${file.name.replace(/\.csv$/i, '')}`)
  markdownLines.push('')

  const header = normalized[0]
  markdownLines.push('| ' + header.join(' | ') + ' |')
  markdownLines.push('| ' + header.map(() => '---').join(' | ') + ' |')
  for (let r = 1; r < normalized.length; r++) {
    markdownLines.push('| ' + normalized[r].join(' | ') + ' |')
  }

  return { markdown: markdownLines.join('\n'), pageCount: null }
}

// ─── JSON Converter ──────────────────────────────────────────────────

async function convertJson(file) {
  const text = await file.text()

  let formatted
  try {
    const parsed = JSON.parse(text)
    formatted = JSON.stringify(parsed, null, 2)
  } catch {
    formatted = text
  }

  const markdown = [
    `# ${file.name.replace(/\.json$/i, '')}`,
    '',
    '```json',
    formatted,
    '```',
  ].join('\n')

  return { markdown, pageCount: null }
}

// ─── XML Converter ───────────────────────────────────────────────────

async function convertXml(file) {
  const text = await file.text()
  const parser = createDomParser()
  const doc = parser.parseFromString(text, 'text/xml')

  const parseError = doc.querySelector('parsererror')
  if (parseError || !doc.documentElement) {
    return {
      markdown: `# ${file.name}\n\n\`\`\`xml\n${text}\n\`\`\``,
      pageCount: null,
    }
  }

  const textNodeType = typeof Node !== 'undefined' ? Node.TEXT_NODE : DOM_TEXT_NODE
  const elementNodeType = typeof Node !== 'undefined' ? Node.ELEMENT_NODE : DOM_ELEMENT_NODE

  const markdownLines = []
  markdownLines.push(`# ${file.name.replace(/\.xml$/i, '')}`)
  markdownLines.push('')

  function walkXml(node, depth = 0) {
    if (node.nodeType === textNodeType) {
      const t = node.textContent.trim()
      if (t) markdownLines.push('  '.repeat(depth) + t)
      return
    }
    if (node.nodeType !== elementNodeType) return

    const hasChildren = node.children.length > 0
    const textOnly = !hasChildren && node.textContent.trim()

    if (textOnly) {
      markdownLines.push('  '.repeat(depth) + `**${node.tagName}**: ${node.textContent.trim()}`)
    } else if (hasChildren) {
      if (depth <= 3) {
        markdownLines.push('')
        markdownLines.push('#'.repeat(Math.min(depth + 2, 6)) + ` ${node.tagName}`)
        markdownLines.push('')
      } else {
        markdownLines.push('  '.repeat(depth) + `- **${node.tagName}**`)
      }
      for (const child of node.childNodes) {
        walkXml(child, depth + 1)
      }
    }
  }

  walkXml(doc.documentElement, 0)
  return { markdown: markdownLines.join('\n'), pageCount: null }
}

// ─── HTML Converter ──────────────────────────────────────────────────

async function convertHtml(file) {
  const text = await file.text()
  const markdown = `# ${file.name.replace(/\.html?$/i, '')}\n\n` + htmlToMarkdown(text)
  return { markdown, pageCount: null }
}

// ─── Plain Text / Markdown Converter ─────────────────────────────────

async function convertPlainText(file) {
  const text = await file.text()
  return { markdown: text, pageCount: null }
}

// ─── EPUB Converter ──────────────────────────────────────────────────

async function convertEpub(file) {
  const jszipMod = await loadOptionalDependency('jszip', 'EPUB')
  const JSZip = jszipMod.default || jszipMod
  const arrayBuffer = await file.arrayBuffer()
  const zip = await JSZip.loadAsync(arrayBuffer)

  const markdownLines = []
  markdownLines.push(`# ${file.name.replace(/\.epub$/i, '')}`)
  markdownLines.push('')

  const parser = createDomParser()
  let opfPath = null
  const containerFile = zip.files['META-INF/container.xml']
  if (containerFile) {
    const containerXml = await containerFile.async('text')
    const containerDoc = parser.parseFromString(containerXml, 'text/xml')
    const rootfile = containerDoc.querySelector('rootfile')
    if (rootfile) {
      opfPath = rootfile.getAttribute('full-path')
    }
  }

  let contentFiles = []

  if (opfPath) {
    const opfFile = zip.files[opfPath]
    if (opfFile) {
      const opfXml = await opfFile.async('text')
      const opfDoc = parser.parseFromString(opfXml, 'text/xml')

      const spineItems = Array.from(opfDoc.querySelectorAll('spine itemref'))
      const manifest = opfDoc.querySelectorAll('manifest item')
      const manifestMap = new Map()
      for (const item of manifest) {
        manifestMap.set(item.getAttribute('id'), item.getAttribute('href'))
      }

      const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : ''

      if (spineItems.length > 0) {
        contentFiles = spineItems
          .map(ref => {
            const idref = ref.getAttribute('idref')
            const href = manifestMap.get(idref)
            return href ? opfDir + href : null
          })
          .filter(Boolean)
      }
    }
  }

  if (contentFiles.length === 0) {
    contentFiles = Object.keys(zip.files)
      .filter(name => /\.(xhtml|html|htm)$/i.test(name))
      .sort()
  }

  let chapterNum = 0
  for (const filePath of contentFiles) {
    const contentFile = zip.files[filePath]
    if (!contentFile) continue

    chapterNum++
    const htmlContent = await contentFile.async('text')
    const chapterMd = htmlToMarkdown(htmlContent)

    if (chapterMd.trim()) {
      markdownLines.push(chapterMd.trim())
      markdownLines.push('')
      markdownLines.push('---')
      markdownLines.push('')
    }
  }

  while (markdownLines.length > 0 && (markdownLines[markdownLines.length - 1] === '' || markdownLines[markdownLines.length - 1] === '---')) {
    markdownLines.pop()
  }

  return {
    markdown: markdownLines.join('\n'),
    pageCount: chapterNum || null,
  }
}

// ─── Main Conversion Dispatcher ──────────────────────────────────────

export async function convertFile(file, options = {}) {
  if (typeof window !== 'undefined' && window.markitdown?.isElectron && window.markitdown.convertFile) {
    let ocrLang = options?.ocrLang || ''
    if (!ocrLang) {
      try {
        ocrLang = localStorage.getItem('markitdown.desktop.ocrLang') || 'eng'
      } catch {
        ocrLang = 'eng'
      }
    }
    const nativeResult = await window.markitdown.convertFile(file, { ocrLang })
    return { ...nativeResult, fileName: file.name, fileSize: file.size, fileType: file.type || '' }
  }

  const ext = file.name.split('.').pop().toLowerCase()
  const startTime = performance.now()

  let result

  switch (ext) {
    case 'pdf':
      result = await convertPdf(file)
      break
    case 'docx':
      result = await convertDocx(file)
      break
    case 'pptx':
      result = await convertPptx(file)
      break
    case 'xlsx':
    case 'xls':
      result = await convertXlsx(file)
      break
    case 'csv':
      result = await convertCsv(file)
      break
    case 'json':
      result = await convertJson(file)
      break
    case 'xml':
      result = await convertXml(file)
      break
    case 'html':
    case 'htm':
      result = await convertHtml(file)
      break
    case 'txt':
    case 'md':
      result = await convertPlainText(file)
      break
    case 'epub':
      result = await convertEpub(file)
      break
    default:
      throw new Error(`Unsupported format: .${ext}`)
  }

  const processingTime = Math.round(performance.now() - startTime)

  return {
    ...result,
    processingTimeMs: processingTime,
    fileName: file.name,
    fileSize: file.size,
    fileType: ext,
  }
}
