import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { computeExtractionSummary } from './extractionSummary.js'

describe('computeExtractionSummary', () => {
  it('computes deterministic coverage, table, word, and token counts for multi-page PDFs with empty pages', () => {
    const markdown = [
      '# quarterly-report',
      '',
      '<!-- Page 1 -->',
      '',
      'Executive summary for Q4 performance and revenue.',
      '',
      '---',
      '',
      '<!-- Page 2 -->',
      '',
      '---',
      '',
      '<!-- Page 3 -->',
      '',
      '| Metric | Q3 | Q4 |',
      '| --- | --- | --- |',
      '| Revenue | 100 | 145 |',
      '| Margin | 21% | 24% |',
      '',
    ].join('\n')

    const summary = computeExtractionSummary({
      markdown,
      pageCount: 3,
      ocrEngine: null,
      fileType: 'pdf',
    })

    assert.equal(summary.unitType, 'page')
    assert.equal(summary.totalUnits, 3)
    assert.equal(summary.nonEmptyUnits, 2)
    assert.equal(summary.coveragePercent, 67)
    assert.equal(summary.isMultiUnit, true)
    assert.equal(summary.hasUnitMarkers, true)
    assert.equal(summary.tableCount, 1)
    assert.equal(summary.engine, 'local')
    assert.equal(summary.engineLabel, 'Local Parser')
    assert.equal(summary.warningCount, 0)
    assert.equal(summary.placeholderCount, 0)
    assert.equal(summary.issueCount, 0)
    assert.equal(summary.charCount, markdown.length)
    assert.equal(summary.estimatedTokens, Math.ceil(markdown.length / 4))
    assert.equal(summary.wordCount, 17)
  })

  it('computes 100% coverage for fully populated multi-page PDFs', () => {
    const markdown = [
      '# full-doc',
      '',
      '<!-- Page 1 -->',
      '',
      'Introduction paragraph.',
      '',
      '---',
      '',
      '<!-- Page 2 -->',
      '',
      'Conclusion paragraph.',
    ].join('\n')

    const summary = computeExtractionSummary({
      markdown,
      pageCount: 2,
      fileType: 'pdf',
    })

    assert.equal(summary.unitType, 'page')
    assert.equal(summary.totalUnits, 2)
    assert.equal(summary.nonEmptyUnits, 2)
    assert.equal(summary.coveragePercent, 100)
    assert.equal(summary.isMultiUnit, true)
  })

  it('computes slide coverage and empty-slide placeholders for multi-slide PPTX decks', () => {
    const markdown = [
      '# pitch-deck',
      '',
      '<!-- Slide number: 1 -->',
      '',
      '## Welcome',
      '',
      'Product overview and milestones.',
      '',
      '---',
      '',
      '<!-- Slide number: 2 -->',
      '',
      '## Slide 2',
      '',
      '*[No text content]*',
      '',
      '---',
      '',
      '<!-- Slide number: 3 -->',
      '',
      '## Roadmap',
      '',
      '| Quarter | Target |',
      '| --- | --- |',
      '| Q1 | Beta |',
      '| Q2 | GA |',
    ].join('\n')

    const summary = computeExtractionSummary({
      markdown,
      pageCount: 3,
      fileType: 'pptx',
    })

    assert.equal(summary.unitType, 'slide')
    assert.equal(summary.totalUnits, 3)
    assert.equal(summary.nonEmptyUnits, 2)
    assert.equal(summary.coveragePercent, 67)
    assert.equal(summary.isMultiUnit, true)
    assert.equal(summary.tableCount, 1)
    assert.equal(summary.warningCount, 0)
    assert.equal(summary.placeholderCount, 1)
    assert.equal(summary.issueCount, 1)
  })

  it('computes sheet coverage, empty sheets, and multiple tables for multi-sheet XLSX workbooks', () => {
    const markdown = [
      '# finance-2026',
      '',
      '## Sheet: Summary',
      '',
      '| Category | Amount |',
      '| --- | --- |',
      '| Cloud | 420 |',
      '| Payroll | 1800 |',
      '',
      '## Sheet: EmptyTab',
      '',
      '*[Empty sheet]*',
      '',
      '## Sheet: Forecast',
      '',
      '| Month | Plan |',
      '| --- | --- |',
      '| Jan | 500 |',
    ].join('\n')

    const summary = computeExtractionSummary({
      markdown,
      pageCount: 3,
      fileType: 'xlsx',
    })

    assert.equal(summary.unitType, 'sheet')
    assert.equal(summary.totalUnits, 3)
    assert.equal(summary.nonEmptyUnits, 2)
    assert.equal(summary.coveragePercent, 67)
    assert.equal(summary.isMultiUnit, true)
    assert.equal(summary.tableCount, 2)
    assert.equal(summary.placeholderCount, 1)
    assert.equal(summary.issueCount, 1)
  })

  it('counts warnings and embedded image placeholders for single-unit DOCX without miscounting fenced examples', () => {
    const markdown = [
      '<!-- Warning: Unrecognized style: CalloutBox -->',
      '<!-- Warning: Unrecognized style: FooterNote -->',
      '',
      '# Vendor Agreement',
      '',
      'All terms remain local and private.',
      '',
      '*[Embedded Image #1 (PNG): Company header logo]*',
      '',
      '*[Embedded Image #2 (JPEG) omitted from text-only Markdown]*',
      '',
      '```markdown',
      '<!-- Warning: This is inside a code block and must not be counted -->',
      '| Fake | Table |',
      '| --- | --- |',
      '| 1 | 2 |',
      '```',
      '',
      'Section Heading',
      '---',
    ].join('\n')

    const summary = computeExtractionSummary({
      markdown,
      pageCount: null,
      fileType: 'docx',
    })

    assert.equal(summary.unitType, 'document')
    assert.equal(summary.totalUnits, 1)
    assert.equal(summary.nonEmptyUnits, 1)
    assert.equal(summary.coveragePercent, 100)
    assert.equal(summary.isMultiUnit, false)
    assert.equal(summary.hasUnitMarkers, false)
    assert.equal(summary.tableCount, 0)
    assert.equal(summary.warningCount, 2)
    assert.equal(summary.placeholderCount, 2)
    assert.equal(summary.issueCount, 4)
    assert.equal(summary.engine, 'local')
    assert.equal(summary.engineLabel, 'Local Parser')
  })

  it('handles Offline Tesseract OCR outputs for images, partial multi-page scans, and 0-page scans', () => {
    const singleOcr = computeExtractionSummary({
      markdown: 'Invoice #2049\nAmount Due: $125.00',
      pageCount: null,
      ocrEngine: 'tesseract',
      fileType: 'png',
    })
    assert.equal(singleOcr.engine, 'tesseract')
    assert.equal(singleOcr.engineLabel, 'Offline Tesseract OCR')
    assert.equal(singleOcr.totalUnits, 1)
    assert.equal(singleOcr.nonEmptyUnits, 1)
    assert.equal(singleOcr.coveragePercent, 100)
    assert.equal(singleOcr.issueCount, 0)

    const emptyImageOcr = computeExtractionSummary({
      markdown: '*[No readable text found by local Tesseract OCR]*',
      pageCount: null,
      ocrEngine: 'tesseract',
      fileType: 'jpg',
    })
    assert.equal(emptyImageOcr.engine, 'tesseract')
    assert.equal(emptyImageOcr.totalUnits, 1)
    assert.equal(emptyImageOcr.nonEmptyUnits, 0)
    assert.equal(emptyImageOcr.coveragePercent, 0)
    assert.equal(emptyImageOcr.placeholderCount, 1)
    assert.equal(emptyImageOcr.issueCount, 1)

    const partialPdfOcr = computeExtractionSummary({
      markdown: [
        '# scan',
        '',
        '<!-- Page 1 -->',
        '',
        'Signed contract page one.',
        '',
        '---',
        '',
        '<!-- Page 2 -->',
        '',
        '*[No readable text found by local Tesseract OCR]*',
      ].join('\n'),
      pageCount: 2,
      ocrEngine: 'tesseract',
      fileType: 'pdf',
    })
    assert.equal(partialPdfOcr.engine, 'tesseract')
    assert.equal(partialPdfOcr.unitType, 'page')
    assert.equal(partialPdfOcr.totalUnits, 2)
    assert.equal(partialPdfOcr.nonEmptyUnits, 1)
    assert.equal(partialPdfOcr.coveragePercent, 50)
    assert.equal(partialPdfOcr.placeholderCount, 1)

    const zeroPagePdfOcr = computeExtractionSummary({
      markdown: '*[No readable pages found in PDF for local Tesseract OCR]*',
      pageCount: 0,
      ocrEngine: 'tesseract',
      fileType: 'pdf',
    })
    assert.equal(zeroPagePdfOcr.engine, 'tesseract')
    assert.equal(zeroPagePdfOcr.totalUnits, 0)
    assert.equal(zeroPagePdfOcr.nonEmptyUnits, 0)
    assert.equal(zeroPagePdfOcr.coveragePercent, null)
    assert.equal(zeroPagePdfOcr.placeholderCount, 1)
  })

  it('handles empty input and non-marked multi-unit fallback cleanly', () => {
    const emptySummary = computeExtractionSummary()
    assert.equal(emptySummary.totalUnits, 1)
    assert.equal(emptySummary.nonEmptyUnits, 0)
    assert.equal(emptySummary.coveragePercent, 0)
    assert.equal(emptySummary.wordCount, 0)
    assert.equal(emptySummary.estimatedTokens, 0)
    assert.equal(emptySummary.tableCount, 0)

    const epubSummary = computeExtractionSummary({
      markdown: '# Book\n\nChapter one text.\n\n---\n\nChapter two text.',
      pageCount: 2,
      fileType: 'epub',
    })
    assert.equal(epubSummary.unitType, 'section')
    assert.equal(epubSummary.totalUnits, 2)
    assert.equal(epubSummary.nonEmptyUnits, 2)
    assert.equal(epubSummary.coveragePercent, 100)
    assert.equal(epubSummary.isMultiUnit, true)
  })
})
