/**
 * Lightweight zero-dependency DOMParser fallback for Node.js environments
 * where globalThis.DOMParser is unavailable.
 * Covers HTML and XML subset needed by converter.js (.html, .htm, .xml, .pptx, .epub).
 */

const ELEMENT_NODE = 1
const TEXT_NODE = 3

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
])

const RAW_TEXT_HTML_TAGS = new Set(['script', 'style', 'textarea', 'title'])

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
  copy: '\u00A9',
  reg: '\u00AE',
}

function decodeEntities(input) {
  return String(input || '').replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)
      ? NAMED_ENTITIES[entity]
      : match
  })
}

function createTextNode(text) {
  return {
    nodeType: TEXT_NODE,
    textContent: text,
    parentElement: null,
  }
}

function matchesSimpleSelector(el, selector) {
  const sel = selector.trim()
  if (!sel) return false
  if (sel === '*') return true

  // Attribute selector support e.g. ph[type="title"] or *|ph[type="title"]
  const attrMatch = sel.match(/^(?:[^|\s]+\|)?([a-zA-Z0-9_:-]+|\*)\[([a-zA-Z0-9_:-]+)(?:="([^"]*)")?\]$/)
  if (attrMatch) {
    const [, tag, attrName, attrVal] = attrMatch
    const tagOk = tag === '*' || el.localName.toLowerCase() === tag.toLowerCase() || el.tagName.toLowerCase() === tag.toLowerCase()
    if (!tagOk) return false
    const actual = el.getAttribute(attrName)
    if (actual === null) return false
    return attrVal === undefined || actual === attrVal
  }

  // Namespace wildcard e.g. *|sp
  const nsMatch = sel.match(/^\*\|([a-zA-Z0-9_-]+)$/)
  if (nsMatch) {
    return el.localName.toLowerCase() === nsMatch[1].toLowerCase()
  }

  return el.tagName.toLowerCase() === sel.toLowerCase() || el.localName.toLowerCase() === sel.toLowerCase()
}

function matchesSelectorChain(el, chain) {
  const parts = chain.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return false
  if (!matchesSimpleSelector(el, parts[parts.length - 1])) return false
  let current = el.parentElement
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let found = false
    while (current) {
      if (matchesSimpleSelector(current, parts[i])) {
        found = true
        current = current.parentElement
        break
      }
      current = current.parentElement
    }
    if (!found) return false
  }
  return true
}

function createElement(rawTagName, attrs = {}, namespaces = {}) {
  const colonIdx = rawTagName.indexOf(':')
  const prefix = colonIdx >= 0 ? rawTagName.slice(0, colonIdx) : ''
  const localName = colonIdx >= 0 ? rawTagName.slice(colonIdx + 1) : rawTagName
  const resolvedNs = namespaces[prefix] || namespaces[''] || null

  const childNodes = []
  const el = {
    nodeType: ELEMENT_NODE,
    tagName: rawTagName,
    localName,
    namespaceURI: resolvedNs,
    attributes: attrs,
    childNodes,
    parentElement: null,
    get children() {
      return childNodes.filter((c) => c.nodeType === ELEMENT_NODE)
    },
    getAttribute(name) {
      const target = String(name).toLowerCase()
      for (const [k, v] of Object.entries(attrs)) {
        if (k === name || k.toLowerCase() === target) return v
      }
      return null
    },
    get textContent() {
      return childNodes.map((c) => c.textContent || '').join('')
    },
    appendChild(child) {
      child.parentElement = el
      childNodes.push(child)
      return child
    },
    querySelectorAll(selectorList) {
      const chains = String(selectorList).split(',').map((s) => s.trim()).filter(Boolean)
      const results = []
      function walk(node) {
        for (const child of node.childNodes || []) {
          if (child.nodeType === ELEMENT_NODE) {
            if (chains.some((chain) => matchesSelectorChain(child, chain))) {
              results.push(child)
            }
            walk(child)
          }
        }
      }
      walk(el)
      return results
    },
    querySelector(selectorList) {
      return el.querySelectorAll(selectorList)[0] || null
    },
    closest(tagName) {
      const target = String(tagName).toLowerCase()
      let cur = el
      while (cur) {
        if (cur.localName?.toLowerCase() === target || cur.tagName?.toLowerCase() === target) {
          return cur
        }
        cur = cur.parentElement
      }
      return null
    },
  }
  return el
}

function parseAttributes(attrString) {
  const attrs = {}
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m
  while ((m = attrRe.exec(attrString)) !== null) {
    const name = m[1]
    const value = m[2] ?? m[3] ?? m[4] ?? ''
    attrs[name] = decodeEntities(value)
  }
  return attrs
}

function parseMarkup(source, isXml) {
  const root = createElement('#document', {}, {})
  const stack = [{ el: root, ns: {} }]
  let xmlError = false
  let i = 0
  const len = source.length

  while (i < len) {
    const lt = source.indexOf('<', i)
    if (lt === -1) {
      const text = source.slice(i)
      if (text) stack[stack.length - 1].el.appendChild(createTextNode(decodeEntities(text)))
      break
    }

    if (lt > i) {
      const text = source.slice(i, lt)
      stack[stack.length - 1].el.appendChild(createTextNode(decodeEntities(text)))
    }

    // Comment <!-- ... -->
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      i = end === -1 ? len : end + 3
      continue
    }

    // CDATA <![CDATA[ ... ]]>
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9)
      const cdata = end === -1 ? source.slice(lt + 9) : source.slice(lt + 9, end)
      stack[stack.length - 1].el.appendChild(createTextNode(cdata))
      i = end === -1 ? len : end + 3
      continue
    }

    // Processing instruction <? ... ?> or doctype <! ... >
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2)
      i = end === -1 ? len : end + 2
      continue
    }
    if (source.startsWith('<!', lt)) {
      const end = source.indexOf('>', lt + 2)
      i = end === -1 ? len : end + 1
      continue
    }

    const gt = source.indexOf('>', lt + 1)
    if (gt === -1) {
      if (isXml) xmlError = true
      break
    }

    const tagContent = source.slice(lt + 1, gt).trim()
    if (!tagContent) {
      i = gt + 1
      continue
    }

    // Closing tag
    if (tagContent.startsWith('/')) {
      const closeName = tagContent.slice(1).trim().toLowerCase()
      let foundIdx = -1
      for (let s = stack.length - 1; s >= 1; s -= 1) {
        if (stack[s].el.tagName.toLowerCase() === closeName) {
          foundIdx = s
          break
        }
      }
      if (foundIdx !== -1) {
        if (isXml && foundIdx !== stack.length - 1) xmlError = true
        stack.length = foundIdx
      } else if (isXml) {
        xmlError = true
      }
      i = gt + 1
      continue
    }

    const selfClosing = tagContent.endsWith('/')
    const cleanTag = selfClosing ? tagContent.slice(0, -1).trim() : tagContent
    const nameMatch = cleanTag.match(/^([a-zA-Z_:][a-zA-Z0-9_.:-]*)([\s\S]*)$/)
    if (!nameMatch) {
      if (isXml) xmlError = true
      i = gt + 1
      continue
    }

    const rawTagName = nameMatch[1]
    const attrs = parseAttributes(nameMatch[2])
    const parentNs = stack[stack.length - 1].ns
    const ns = { ...parentNs }
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'xmlns') ns[''] = v
      else if (k.startsWith('xmlns:')) ns[k.slice(6)] = v
    }

    const el = createElement(rawTagName, attrs, ns)
    stack[stack.length - 1].el.appendChild(el)
    i = gt + 1

    const lowerTag = rawTagName.toLowerCase()
    if (!isXml && RAW_TEXT_HTML_TAGS.has(lowerTag) && !selfClosing) {
      const closeRe = new RegExp(`<\\/${lowerTag}\\s*>`, 'i')
      const rest = source.slice(i)
      const closeMatch = closeRe.exec(rest)
      if (closeMatch) {
        const rawText = rest.slice(0, closeMatch.index)
        if (rawText) el.appendChild(createTextNode(rawText))
        i += closeMatch.index + closeMatch[0].length
      } else {
        el.appendChild(createTextNode(rest))
        i = len
      }
      continue
    }

    const isVoid = !isXml && VOID_HTML_TAGS.has(lowerTag)
    if (!selfClosing && !isVoid) {
      stack.push({ el, ns })
    }
  }

  if (isXml && stack.length > 1) {
    xmlError = true
  }

  if (isXml) {
    const firstEl = root.children[0] || null
    if (xmlError) {
      const errEl = createElement('parsererror', {}, {})
      errEl.appendChild(createTextNode('Invalid XML markup'))
      root.appendChild(errEl)
    }
    return {
      documentElement: firstEl,
      querySelector: (s) => root.querySelector(s),
      querySelectorAll: (s) => root.querySelectorAll(s),
    }
  }

  const bodyEl = root.querySelector('body') || root
  return {
    body: bodyEl,
    documentElement: root.querySelector('html') || root.children[0] || root,
    querySelector: (s) => root.querySelector(s),
    querySelectorAll: (s) => root.querySelectorAll(s),
  }
}

export function createDomParser() {
  if (typeof globalThis.DOMParser !== 'undefined') {
    return new globalThis.DOMParser()
  }
  return {
    parseFromString(markup, mimeType = 'text/html') {
      const isXml = /xml/i.test(String(mimeType || ''))
      return parseMarkup(String(markup || ''), isXml)
    },
  }
}
