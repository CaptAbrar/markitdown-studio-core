const FENCE_LINE_RE = /^\s*(`{3,}|~{3,})/
const PAGE_MARKER_RE = /^\s*<!--\s*Page\s+\d+\s*-->\s*$/i
const SLIDE_MARKER_RE = /^\s*<!--\s*Slide\s+number:\s*\d+\s*-->\s*$/i
const SHEET_MARKER_RE = /^\s*##\s+Sheet:\s+.+$/i

const WARNING_COMMENT_RE = /<!--\s*Warning:[\s\S]*?-->/gi
const EMPTY_PLACEHOLDER_RE =
  /\*\[(?:No text content|Empty sheet|Empty CSV file|No readable text found by local Tesseract OCR|No readable pages found in PDF for local Tesseract OCR)\]\*/gi
const EMBEDDED_IMAGE_PLACEHOLDER_RE = /\*\[Embedded Image #\d+[^\]]*\]\*/gi
const OMITTED_IMAGE_PLACEHOLDER_RE =
  /\*\[Embedded Image #\d+[^\]]*omitted from text-only Markdown\]\*/gi

const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/
const HORIZONTAL_RULE_RE = /^\s*(?:[-*_]\s*){3,}$/
const FALLBACK_SLIDE_HEADING_RE = /^\s*##\s+Slide\s+\d+\s*$/i
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g

function annotateFencedLines(lines) {
  const annotated = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0

  for (const line of lines) {
    const trimmed = line.trim()
    const fenceMatch = trimmed.match(FENCE_LINE_RE)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!inFence) {
        inFence = true
        fenceChar = marker[0]
        fenceLen = marker.length
        annotated.push({ line, inFence: true })
        continue
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        annotated.push({ line, inFence: true })
        inFence = false
        fenceChar = ''
        fenceLen = 0
        continue
      }
    }
    annotated.push({ line, inFence })
  }

  return annotated
}

function isTableSeparatorLine(line) {
  return line.includes('|') && TABLE_SEPARATOR_RE.test(line)
}

function isTableHeaderLine(line) {
  const trimmed = line.trim()
  if (!trimmed || !trimmed.includes('|')) return false
  if (isTableSeparatorLine(trimmed)) return false
  return trimmed.replace(/[|\s]/g, '').length > 0
}

function countMarkdownTables(annotatedLines) {
  let tableCount = 0
  let i = 0

  while (i < annotatedLines.length - 1) {
    const cur = annotatedLines[i]
    const next = annotatedLines[i + 1]

    if (!cur.inFence && !next.inFence && isTableHeaderLine(cur.line) && isTableSeparatorLine(next.line)) {
      tableCount += 1
      i += 2
      while (
        i < annotatedLines.length &&
        !annotatedLines[i].inFence &&
        annotatedLines[i].line.trim() !== '' &&
        annotatedLines[i].line.includes('|')
      ) {
        i += 1
      }
      continue
    }

    i += 1
  }

  return tableCount
}

function countWarningsAndPlaceholders(annotatedLines) {
  const unfencedText = annotatedLines
    .filter((entry) => !entry.inFence)
    .map((entry) => entry.line)
    .join('\n')

  if (!unfencedText) {
    return { warningCount: 0, placeholderCount: 0 }
  }

  const warningMatches = unfencedText.match(WARNING_COMMENT_RE) || []
  const emptyPlaceholderMatches = unfencedText.match(EMPTY_PLACEHOLDER_RE) || []
  const imagePlaceholderMatches = unfencedText.match(EMBEDDED_IMAGE_PLACEHOLDER_RE) || []

  return {
    warningCount: warningMatches.length,
    placeholderCount: emptyPlaceholderMatches.length + imagePlaceholderMatches.length,
  }
}

function hasSubstantiveContent(rawText, unitType = 'document') {
  if (typeof rawText !== 'string' || !rawText.trim()) return false

  const cleaned = rawText
    .replace(HTML_COMMENT_RE, ' ')
    .replace(EMPTY_PLACEHOLDER_RE, ' ')
    .replace(OMITTED_IMAGE_PLACEHOLDER_RE, ' ')

  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false
      if (HORIZONTAL_RULE_RE.test(line)) return false
      if (unitType === 'slide' && FALLBACK_SLIDE_HEADING_RE.test(line)) return false
      return true
    })

  return lines.join(' ').trim().length > 0
}

function splitMarkedUnits(annotatedLines) {
  const markerChecks = [
    { unitType: 'page', regex: PAGE_MARKER_RE },
    { unitType: 'slide', regex: SLIDE_MARKER_RE },
    { unitType: 'sheet', regex: SHEET_MARKER_RE },
  ]

  for (const { unitType, regex } of markerChecks) {
    const markerIndices = []
    for (let i = 0; i < annotatedLines.length; i += 1) {
      if (!annotatedLines[i].inFence && regex.test(annotatedLines[i].line)) {
        markerIndices.push(i)
      }
    }

    if (markerIndices.length > 0) {
      const units = []
      for (let m = 0; m < markerIndices.length; m += 1) {
        const start = markerIndices[m] + 1
        const end = m + 1 < markerIndices.length ? markerIndices[m + 1] : annotatedLines.length
        const sectionText = annotatedLines
          .slice(start, end)
          .map((entry) => entry.line)
          .join('\n')
        units.push(sectionText)
      }
      return { unitType, units }
    }
  }

  return null
}

function inferUnitType(fileType, fileName) {
  const rawType = String(fileType || '').trim().toLowerCase()
  const extFromName = String(fileName || '').includes('.')
    ? String(fileName).split('.').pop().trim().toLowerCase()
    : ''
  const token = rawType || extFromName

  if (token === 'pdf' || token.includes('pdf')) return 'page'
  if (token === 'pptx' || token === 'ppt' || token.includes('presentation')) return 'slide'
  if (token === 'xlsx' || token === 'xls' || token.includes('spreadsheet') || token.includes('excel')) return 'sheet'
  if (token === 'epub' || token.includes('epub')) return 'section'
  return 'document'
}

function countWords(markdown) {
  if (!markdown) return 0
  const withoutComments = markdown.replace(HTML_COMMENT_RE, ' ')
  const tokens = withoutComments.split(/\s+/).filter(Boolean)
  let count = 0
  for (const token of tokens) {
    if (/\p{L}|\p{N}/u.test(token)) {
      count += 1
    }
  }
  return count
}

/**
 * Computes deterministic, verifiable extraction metrics from a MarkItDown conversion result.
 * Never fabricates accuracy percentages or makes network calls.
 */
export function computeExtractionSummary(result = {}) {
  const markdown = typeof result?.markdown === 'string' ? result.markdown : ''
  const lines = markdown ? markdown.split(/\r?\n/) : []
  const annotatedLines = annotateFencedLines(lines)

  const charCount = markdown.length
  const estimatedTokens = charCount > 0 ? Math.ceil(charCount / 4) : 0
  const wordCount = countWords(markdown)
  const tableCount = countMarkdownTables(annotatedLines)
  const { warningCount, placeholderCount } = countWarningsAndPlaceholders(annotatedLines)
  const issueCount = warningCount + placeholderCount

  const isOcrEngine = String(result?.ocrEngine || '').trim().toLowerCase() === 'tesseract'
  const engine = isOcrEngine ? 'tesseract' : 'local'
  const engineLabel = isOcrEngine ? 'Offline Tesseract OCR' : 'Local Parser'

  const parsedPageCount =
    typeof result?.pageCount === 'number' && Number.isFinite(result.pageCount) && result.pageCount >= 0
      ? Math.floor(result.pageCount)
      : null

  const marked = splitMarkedUnits(annotatedLines)
  let unitType
  let totalUnits
  let nonEmptyUnits
  let hasUnitMarkers = false

  if (marked) {
    hasUnitMarkers = true
    unitType = marked.unitType
    const markerCount = marked.units.length
    totalUnits = parsedPageCount !== null && parsedPageCount > markerCount ? parsedPageCount : markerCount
    nonEmptyUnits = marked.units.reduce(
      (acc, sectionText) => acc + (hasSubstantiveContent(sectionText, unitType) ? 1 : 0),
      0
    )
  } else {
    unitType = inferUnitType(result?.fileType, result?.fileName)
    const contentPresent = hasSubstantiveContent(markdown, unitType)

    if (parsedPageCount === 0) {
      totalUnits = 0
      nonEmptyUnits = 0
    } else if (parsedPageCount !== null && parsedPageCount > 1) {
      totalUnits = parsedPageCount
      nonEmptyUnits = contentPresent ? parsedPageCount : 0
    } else {
      totalUnits = 1
      nonEmptyUnits = contentPresent ? 1 : 0
    }
  }

  const coveragePercent = totalUnits > 0 ? Math.round((nonEmptyUnits / totalUnits) * 100) : null
  const isMultiUnit = totalUnits > 1

  return {
    unitType,
    nonEmptyUnits,
    totalUnits,
    coveragePercent,
    isMultiUnit,
    hasUnitMarkers,
    wordCount,
    charCount,
    estimatedTokens,
    tableCount,
    engine,
    engineLabel,
    warningCount,
    placeholderCount,
    issueCount,
  }
}
