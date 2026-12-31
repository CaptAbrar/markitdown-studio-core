import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

if (typeof globalThis.DOMMatrix === 'undefined') {
  globalThis.DOMMatrix = class DOMMatrix {}
}

const {
  convertFile,
  deduplicateRepeatedTableRows,
  dehyphenatePdfLines,
  isLikelyScannedPdf,
  nodeToMarkdown,
  sanitizeDocxBase64Images,
  splitPdfMultiColumnItems,
} = await import('./converter.js')

const {
  BROWSER_SUPPORTED_FORMATS,
  getSupportedFormats,
} = await import('./supportedFormats.js')

const {
  LLM_PROVIDERS,
  buildLLMPayload,
} = await import('./llmUrls.js')

const {
  formatFileSize,
  validateFile,
} = await import('./utils.js')

function makeFileLike(name, content) {
  const buf = Buffer.from(content, 'utf8')
  return {
    name,
    size: buf.byteLength,
    type: '',
    text: async () => content,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  }
}

describe('dehyphenatePdfLines', () => {
  it('strips Unicode soft hyphens mid-line and joins across line wraps', () => {
    assert.equal(
      dehyphenatePdfLines('A com\u00ADpu\u00ADta\u00ADção moderna.'),
      'A computação moderna.'
    )

    assert.equal(
      dehyphenatePdfLines('O docu\u00AD\nmento técnico foi revisado.'),
      'O documento técnico foi revisado.'
    )

    assert.equal(
      dehyphenatePdfLines('com\u00ADpu\u00AD\nta\u00ADção rá\u00ADpida'),
      'computação rápida'
    )

    assert.equal(dehyphenatePdfLines('final\u00AD'), 'final')
    assert.equal(
      dehyphenatePdfLines('texto\u00AD\n# Seção'),
      'texto\n# Seção'
    )
  })

  it('rejoins English and Portuguese academic line-wrap hyphenation cleanly', () => {
    assert.equal(
      dehyphenatePdfLines('Este arquivo possui documen-\ntação completa.'),
      'Este arquivo possui documentação completa.'
    )

    assert.equal(
      dehyphenatePdfLines('The proposed algo-\nrithm converges rapidly.'),
      'The proposed algorithm converges rapidly.'
    )

    assert.equal(
      dehyphenatePdfLines('A correta hifeniza-\nção melhora a leitura.'),
      'A correta hifenização melhora a leitura.'
    )

    assert.equal(
      dehyphenatePdfLines('The algo\u2010  \nrithm runs locally.'),
      'The algorithm runs locally.'
    )

    assert.equal(
      dehyphenatePdfLines(
        'A docu-\nmen-\ntação das infor-\nmações técnicas.\nPróxima linha.'
      ),
      'A documentação das informações técnicas.\nPróxima linha.'
    )

    assert.equal(
      dehyphenatePdfLines('Documen-\ntação técnica e Compu-\ntação paralela.'),
      'Documentação técnica e Computação paralela.'
    )
  })

  it('supports Unicode lowercase continuation letters across European languages', () => {
    assert.equal(dehyphenatePdfLines('cora-\nção'), 'coração')
    assert.equal(dehyphenatePdfLines('alem-\nães'), 'alemães')
    assert.equal(dehyphenatePdfLines('café-\né'), 'caféé')
    assert.equal(dehyphenatePdfLines('über-\nüblich'), 'überüblich')
    assert.equal(dehyphenatePdfLines('espa-\nñol'), 'español')

    assert.equal(
      dehyphenatePdfLines("Dans l'informa-\ntion scientifique."),
      "Dans l'information scientifique."
    )

    assert.equal(
      dehyphenatePdfLines('Veja (documen-\ntação) e "hifeniza-\nção".'),
      'Veja (documentação) e "hifenização".'
    )
  })

  it('preserves Markdown tables, headings, comments, rules, lists, blockquotes, and fenced code', () => {
    const markdown = [
      '# Section-',
      'heading continuation',
      '',
      '<!-- Page 1 -->',
      '',
      '| Metric | Value |',
      '| --- | --- |',
      '| documen- | 10 |',
      '| tação | 20 |',
      '',
      '- item-',
      'continuation',
      '* bullet-',
      'continuation',
      '1. ordered-',
      'continuation',
      '',
      '> quoted-',
      'continuation',
      '',
      '```js',
      'const documen-',
      'tação = "soft\u00ADhyphen"',
      '```',
      '',
      '---',
      '',
      '<!-- Page 2 -->',
      '',
      'Parágrafo normal com compu-',
      'tação científica.',
    ].join('\n')

    const expected = [
      '# Section-',
      'heading continuation',
      '',
      '<!-- Page 1 -->',
      '',
      '| Metric | Value |',
      '| --- | --- |',
      '| documen- | 10 |',
      '| tação | 20 |',
      '',
      '- item-',
      'continuation',
      '* bullet-',
      'continuation',
      '1. ordered-',
      'continuation',
      '',
      '> quoted-',
      'continuation',
      '',
      '```js',
      'const documen-',
      'tação = "soft\u00ADhyphen"',
      '```',
      '',
      '---',
      '',
      '<!-- Page 2 -->',
      '',
      'Parágrafo normal com computação científica.',
    ].join('\n')

    assert.equal(dehyphenatePdfLines(markdown), expected)
  })

  it('never merges prose into protected Markdown blocks or across page comments', () => {
    assert.equal(
      dehyphenatePdfLines('Final da página com documen-\n\n---\n\n<!-- Page 2 -->\n\ntação.'),
      'Final da página com documen-\n\n---\n\n<!-- Page 2 -->\n\ntação.'
    )

    assert.equal(
      dehyphenatePdfLines('Introdução com documen-\n- lista'),
      'Introdução com documen-\n- lista'
    )

    assert.equal(
      dehyphenatePdfLines('Introdução com documen-\n# Título'),
      'Introdução com documen-\n# Título'
    )
  })

  it('preserves URLs, all-caps acronyms, and conservative compound prefixes', () => {
    assert.equal(
      dehyphenatePdfLines('See https://example.com/foo-\nbar for details.'),
      'See https://example.com/foo-\nbar for details.'
    )
    assert.equal(
      dehyphenatePdfLines('Visit www.example.com/docs-\nindex now.'),
      'Visit www.example.com/docs-\nindex now.'
    )

    assert.equal(dehyphenatePdfLines('COVID-\n19'), 'COVID-\n19')
    assert.equal(dehyphenatePdfLines('COVID-\nrelated studies'), 'COVID-\nrelated studies')
    assert.equal(dehyphenatePdfLines('PDF-\nbased parser'), 'PDF-\nbased parser')
    assert.equal(dehyphenatePdfLines('LLM-\nready output'), 'LLM-\nready output')

    const compounds = [
      'self-\ncontained',
      'Self-\ncontained',
      'pre-\nexisting',
      'Pre-\nexisting',
      'co-\nauthor',
      'non-\nlinear',
      'anti-\npattern',
      'sub-\nmodule',
      'ex-\naluno',
      'auto-\ncomplete',
      'multi-\nlingual',
      'e-\nmail',
      're-\nrender',
      'vice-\npresidente',
      'bem-\nestar',
      'mal-\nestar',
      'pré-\nrequisito',
      'pós-\ngraduação',
    ]

    for (const sample of compounds) {
      assert.equal(dehyphenatePdfLines(sample), sample)
    }

    assert.equal(dehyphenatePdfLines('in-\nmemory cache'), 'in-\nmemory cache')
    assert.equal(dehyphenatePdfLines('on-\npremise deployment'), 'on-\npremise deployment')
    assert.equal(dehyphenatePdfLines('word--\nnext'), 'word--\nnext')
    assert.equal(dehyphenatePdfLines('word -\nnext'), 'word -\nnext')
    assert.equal(dehyphenatePdfLines('iso9001-\ncompliant'), 'iso9001-\ncompliant')
  })

  it('handles edge cases and uppercase/digit continuation lines safely', () => {
    assert.equal(dehyphenatePdfLines(''), '')
    assert.equal(dehyphenatePdfLines(null), '')
    assert.equal(dehyphenatePdfLines('documen-\r\ntação'), 'documentação')
    assert.equal(dehyphenatePdfLines('documen-\nNew sentence.'), 'documen-\nNew sentence.')
    assert.equal(dehyphenatePdfLines('range-\n2026'), 'range-\n2026')
    assert.equal(
      dehyphenatePdfLines('Plain prose without hyphens.\nSecond line stays separate.'),
      'Plain prose without hyphens.\nSecond line stays separate.'
    )
  })
})

describe('isLikelyScannedPdf sanity check', () => {
  it('flags zero-char PDFs as scanned and accepts normal text PDFs', () => {
    assert.equal(isLikelyScannedPdf({ totalPages: 2, totalExtractedChars: 0, pageLines: [] }), true)
    assert.equal(
      isLikelyScannedPdf({
        totalPages: 1,
        totalExtractedChars: 240,
        pageLines: [['This is a normal digital PDF page with real selectable prose content.']],
      }),
      false
    )
  })
})

function makeMockText(text) {
  return { nodeType: 3, textContent: text }
}

function makeMockElement(tagName, attrs = {}, childNodes = []) {
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    attributes: attrs,
    childNodes,
    children: childNodes.filter(child => child.nodeType === 1),
    parentElement: null,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null
    },
    get textContent() {
      return childNodes.map(c => c.textContent || '').join('')
    },
    querySelectorAll(selector) {
      const tags = selector.split(',').map(s => s.trim().toLowerCase())
      const matches = []
      function walk(node) {
        for (const child of node.childNodes || []) {
          if (child.nodeType === 1) {
            if (tags.includes(child.tagName.toLowerCase())) {
              matches.push(child)
            }
            walk(child)
          }
        }
      }
      walk(el)
      return matches
    },
  }
  for (const child of childNodes) {
    if (child.nodeType === 1) {
      child.parentElement = el
    }
  }
  return el
}

describe('sanitizeDocxBase64Images', () => {
  it('replaces full and truncated base64 image tags with traceable numbered placeholders', () => {
    const input = [
      '# Specification',
      '',
      '![Architecture *diagram*](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA)',
      '',
      '![](data:image/jpeg;base64...)',
      '',
      '![Vector chart](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)',
      '',
      '![](data:image/x-emf;base64...)',
    ].join('\n')

    const expected = [
      '# Specification',
      '',
      '*[Embedded Image #1 (PNG): Architecture diagram]*',
      '',
      '*[Embedded Image #2 (JPEG) omitted from text-only Markdown]*',
      '',
      '*[Embedded Image #3 (SVG): Vector chart]*',
      '',
      '*[Embedded Image #4 (EMF) omitted from text-only Markdown]*',
    ].join('\n')

    assert.equal(sanitizeDocxBase64Images(input), expected)
  })

  it('preserves HTTPS, relative image links, and fenced code blocks untouched', () => {
    const input = [
      '![Logo](https://markitdown.neosparkx.com/logo.png)',
      '![Local](./diagrams/flow.png)',
      '![First blob](data:image/webp;base64,UklGRh4AAABXRUJQ)',
      '',
      '```markdown',
      '![Inside code fence](data:image/png;base64,AAAA)',
      '```',
      '',
      '~~~md',
      '![](data:image/jpeg;base64...)',
      '~~~',
      '',
      '![](data:image/png;base64...)',
    ].join('\n')

    const expected = [
      '![Logo](https://markitdown.neosparkx.com/logo.png)',
      '![Local](./diagrams/flow.png)',
      '*[Embedded Image #1 (WEBP): First blob]*',
      '',
      '```markdown',
      '![Inside code fence](data:image/png;base64,AAAA)',
      '```',
      '',
      '~~~md',
      '![](data:image/jpeg;base64...)',
      '~~~',
      '',
      '*[Embedded Image #2 (PNG) omitted from text-only Markdown]*',
    ].join('\n')

    assert.equal(sanitizeDocxBase64Images(input), expected)
  })

  it('handles empty and non-string inputs safely', () => {
    assert.equal(sanitizeDocxBase64Images(''), '')
    assert.equal(sanitizeDocxBase64Images(null), '')
    assert.equal(sanitizeDocxBase64Images(undefined), '')
  })
})

describe('nodeToMarkdown nested lists, images, and tables', () => {
  it('preserves 2-space indentation for nested ul and ol lists and respects ol start attribute', () => {
    const nestedList = makeMockElement('ol', { start: '8' }, [
      makeMockElement('li', {}, [
        makeMockElement('p', {}, [makeMockText('Electrical Requirements')]),
        makeMockElement('ol', {}, [
          makeMockElement('li', {}, [makeMockText('Input voltage tolerance')]),
          makeMockElement('li', {}, [
            makeMockText('Surge protection'),
            makeMockElement('ul', {}, [
              makeMockElement('li', {}, [makeMockText('Primary fuse')]),
              makeMockElement('li', {}, [makeMockText('Secondary clamp')]),
            ]),
          ]),
        ]),
      ]),
      makeMockElement('li', {}, [makeMockText('Mechanical Requirements')]),
    ])

    const body = makeMockElement('body', {}, [nestedList])
    const markdown = nodeToMarkdown(body, 0).trim()

    assert.equal(
      markdown,
      [
        '8. Electrical Requirements',
        '  1. Input voltage tolerance',
        '  2. Surge protection',
        '    - Primary fuse',
        '    - Secondary clamp',
        '9. Mechanical Requirements',
      ].join('\n')
    )
  })

  it('keeps empty alt for data URI images and preserves wide sparse tables conservatively', () => {
    const dataImg = makeMockElement('img', { src: 'data:image/png;base64,AAAA' })
    const namedDataImg = makeMockElement('img', {
      alt: 'Wiring Diagram',
      src: 'data:image/png;base64,BBBB',
    })
    const remoteImg = makeMockElement('img', { src: 'https://example.com/pic.png' })

    const table = makeMockElement('table', {}, [
      makeMockElement('tr', {}, [
        makeMockElement('th', {}, [makeMockText('Signal')]),
        makeMockElement('th', {}, [makeMockText('')]),
        makeMockElement('th', {}, [makeMockText('Min')]),
        makeMockElement('th', {}, [makeMockText('Max')]),
      ]),
      makeMockElement('tr', {}, [
        makeMockElement('td', {}, [makeMockText('VDD')]),
        makeMockElement('td', {}, [makeMockText('')]),
        makeMockElement('td', {}, [makeMockText('3.0V')]),
        makeMockElement('td', {}, [makeMockText('3.6V')]),
      ]),
    ])

    const body = makeMockElement('body', {}, [
      makeMockElement('p', {}, [dataImg]),
      makeMockElement('p', {}, [namedDataImg]),
      makeMockElement('p', {}, [remoteImg]),
      table,
    ])

    const md = sanitizeDocxBase64Images(nodeToMarkdown(body, 0).trim())
    assert.ok(md.includes('*[Embedded Image #1 (PNG) omitted from text-only Markdown]*'))
    assert.ok(md.includes('*[Embedded Image #2 (PNG): Wiring Diagram]*'))
    assert.ok(md.includes('![image](https://example.com/pic.png)'))
    assert.ok(md.includes('| Signal |  | Min | Max |'))
    assert.ok(md.includes('| VDD |  | 3.0V | 3.6V |'))
  })
})

describe('Node convertFile built-in formats and helpers', () => {
  it('converts HTML with scripts stripped, tables, and headings in Node', async () => {
    const html = `<!doctype html><html><head><script>alert(1)</script><style>body{color:red}</style></head>
      <body><h1>Report</h1><p>Hello <strong>world</strong> &amp; friends.</p>
      <table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>`
    const res = await convertFile(makeFileLike('report.html', html))
    assert.equal(res.fileType, 'html')
    assert.ok(res.markdown.includes('# Report'))
    assert.ok(res.markdown.includes('**world**'))
    assert.ok(res.markdown.includes('& friends.'))
    assert.ok(!res.markdown.includes('alert(1)'))
    assert.ok(res.markdown.includes('| A | B |'))
  })

  it('converts CSV, JSON, XML, TXT, and MD in Node', async () => {
    const csvRes = await convertFile(makeFileLike('data.csv', 'name,role\n"Abrar, S.",Founder\n'))
    assert.ok(csvRes.markdown.includes('| name | role |'))
    assert.ok(csvRes.markdown.includes('| Abrar, S. | Founder |'))

    const jsonRes = await convertFile(makeFileLike('cfg.json', '{"ok":true}'))
    assert.ok(jsonRes.markdown.includes('```json'))
    assert.ok(jsonRes.markdown.includes('"ok": true'))

    const xmlRes = await convertFile(makeFileLike('note.xml', '<root><item>Alpha</item></root>'))
    assert.ok(xmlRes.markdown.includes('## root'))
    assert.ok(xmlRes.markdown.includes('**item**: Alpha'))

    const mdRes = await convertFile(makeFileLike('readme.md', '# Hello'))
    assert.equal(mdRes.markdown, '# Hello')
  })

  it('exposes supportedFormats, llmUrls, and utils cleanly in Node', () => {
    assert.deepEqual(getSupportedFormats(), BROWSER_SUPPORTED_FORMATS)
    assert.equal(validateFile({ name: 'report.html', size: 100 }).valid, true)
    assert.equal(validateFile({ name: 'bad.exe', size: 100 }).code, 'UNSUPPORTED_FORMAT')
    assert.equal(formatFileSize(1536), '1.5 KB')
    assert.ok(LLM_PROVIDERS.claude && LLM_PROVIDERS.chatgpt && LLM_PROVIDERS.gemini)
    const payload = buildLLMPayload([{ fileName: 'a.md', markdown: 'Hello' }], 'Summarize:')
    assert.ok(payload.startsWith('Summarize:'))
    assert.ok(payload.includes('Hello'))
  })
})

describe('splitPdfMultiColumnItems', () => {
  it('separates clean two-column PDF pages so dehyphenation never merges across columns', () => {
    const items = [
      { str: 'The algo-', transform: [1, 0, 0, 1, 40, 700], width: 48 },
      { str: 'Second col-', transform: [1, 0, 0, 1, 320, 700], width: 58 },
      { str: 'rithm works', transform: [1, 0, 0, 1, 40, 684], width: 58 },
      { str: 'umn stays', transform: [1, 0, 0, 1, 320, 684], width: 50 },
      { str: 'offline and', transform: [1, 0, 0, 1, 40, 668], width: 56 },
      { str: 'completely', transform: [1, 0, 0, 1, 320, 668], width: 54 },
      { str: 'locally.', transform: [1, 0, 0, 1, 40, 652], width: 40 },
      { str: 'separate.', transform: [1, 0, 0, 1, 320, 652], width: 44 },
    ]

    const lines = splitPdfMultiColumnItems(items)
    const md = dehyphenatePdfLines(lines.join('\n'))

    assert.equal(
      md,
      [
        'The algorithm works',
        'offline and',
        'locally.',
        '',
        'Second column stays',
        'completely',
        'separate.',
      ].join('\n')
    )
    assert.ok(!md.includes('algo- Second'))
    assert.ok(!md.includes('algorithm Second'))
  })

  it('keeps single-column prose and bridged rows in reading order', () => {
    const items = [
      { str: 'Full width header spanning both columns cleanly', transform: [1, 0, 0, 1, 40, 740], width: 380 },
      { str: 'Left col', transform: [1, 0, 0, 1, 40, 700], width: 45 },
      { str: 'Right col', transform: [1, 0, 0, 1, 320, 700], width: 50 },
      { str: 'Left two', transform: [1, 0, 0, 1, 40, 684], width: 45 },
      { str: 'Right two', transform: [1, 0, 0, 1, 320, 684], width: 50 },
      { str: 'Left three', transform: [1, 0, 0, 1, 40, 668], width: 52 },
      { str: 'Right three', transform: [1, 0, 0, 1, 320, 668], width: 58 },
      { str: 'Left four', transform: [1, 0, 0, 1, 40, 652], width: 48 },
      { str: 'Right four', transform: [1, 0, 0, 1, 320, 652], width: 52 },
    ]

    const lines = splitPdfMultiColumnItems(items)
    assert.equal(lines[0], 'Full width header spanning both columns cleanly')
    assert.equal(lines[1], 'Left col Right col')
  })

  it('returns empty array on empty or invalid input', () => {
    assert.deepEqual(splitPdfMultiColumnItems([]), [])
    assert.deepEqual(splitPdfMultiColumnItems(null), [])
  })
})

describe('deduplicateRepeatedTableRows', () => {
  it('removes running page noise and repeated header rows on continuation pages', () => {
    const pages = [
      [
        ['Metric', 'Value', 'Notes'],
        ['Latency', '12 ms', 'p50'],
        ['Page 1 of 3', '', ''],
      ],
      [
        ['2026-12-31', '', ''],
        ['Metric', 'Value', 'Notes'],
        ['Throughput', '420/s', 'sustained'],
        ['Page 2 of 3', '', ''],
      ],
      [
        ['  metric ', 'VALUE', 'notes'],
        ['Errors', '0', 'clean'],
        ['3', '', ''],
      ],
    ]

    assert.deepEqual(deduplicateRepeatedTableRows(pages), [
      [
        ['Metric', 'Value', 'Notes'],
        ['Latency', '12 ms', 'p50'],
      ],
      [
        ['Throughput', '420/s', 'sustained'],
      ],
      [
        ['Errors', '0', 'clean'],
      ],
    ])
  })

  it('handles empty inputs safely', () => {
    assert.deepEqual(deduplicateRepeatedTableRows([]), [])
    assert.deepEqual(deduplicateRepeatedTableRows(null), [])
  })
})
