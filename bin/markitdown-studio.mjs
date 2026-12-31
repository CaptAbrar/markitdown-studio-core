#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import { convertFile } from '../src/converter.js'
import { computeExtractionSummary } from '../src/extractionSummary.js'

process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') process.exit(0)
  throw err
})

const VERSION = '1.2.1'
const CLI_SUPPORTED = ['.html', '.htm', '.csv', '.json', '.xml', '.txt', '.md']
const OPTIONAL_PEER_FORMATS = ['.pdf', '.docx', '.pptx', '.xlsx', '.xls', '.epub']

function printHelp() {
  process.stdout.write(`markitdown-studio v${VERSION} — Local-first document-to-Markdown CLI

Usage:
  markitdown-studio <file|-> [options]
  cat page.html | markitdown-studio --format html [options]

Supported built-in formats (zero runtime dependencies):
  ${CLI_SUPPORTED.join(', ')}

Optional formats (require matching peer dependency installed):
  ${OPTIONAL_PEER_FORMATS.join(', ')}

Options:
  -f, --format <ext>          Format for stdin input (e.g. html, csv, json, xml, txt, md)
  -o, --output <path>         Write converted output to a file
      --summary               Print deterministic extraction & token-savings summary
      --json                  Output structured JSON (result + summary + token metrics)
      --fail-under <percent>  Exit with code 2 if estimated token savings % is below threshold
  -v, --version               Print version
  -h, --help                  Show this help message

Examples:
  markitdown-studio report.html --summary
  markitdown-studio data.csv -o data.md
  cat page.html | markitdown-studio --format html --fail-under 25 --json
  markitdown-studio feed.xml --json
`)
}

function normalizeFormat(raw) {
  const cleaned = String(raw || '').trim().toLowerCase()
  if (!cleaned) throw new Error('Format cannot be empty')
  return cleaned.startsWith('.') ? cleaned : `.${cleaned}`
}

function parseFailUnder(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    throw new Error('Missing numeric threshold after --fail-under')
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid --fail-under value: "${raw}". Expected a finite number.`)
  }
  return value
}

function parseArgs(argv) {
  const args = {
    filePath: null,
    format: null,
    outputPath: null,
    failUnder: null,
    summary: false,
    json: false,
    help: false,
    version: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '-h' || token === '--help') {
      args.help = true
    } else if (token === '-v' || token === '--version') {
      args.version = true
    } else if (token === '--summary') {
      args.summary = true
    } else if (token === '--json') {
      args.json = true
    } else if (token === '-f' || token === '--format') {
      const next = argv[i + 1]
      if (!next) throw new Error(`Missing format after ${token}`)
      args.format = normalizeFormat(next)
      i += 1
    } else if (token.startsWith('--format=')) {
      args.format = normalizeFormat(token.slice('--format='.length))
    } else if (token === '--fail-under') {
      const next = argv[i + 1]
      if (next === undefined) throw new Error('Missing value after --fail-under')
      args.failUnder = parseFailUnder(next)
      i += 1
    } else if (token.startsWith('--fail-under=')) {
      args.failUnder = parseFailUnder(token.slice('--fail-under='.length))
    } else if (token === '-o' || token === '--output') {
      const next = argv[i + 1]
      if (!next) throw new Error(`Missing path after ${token}`)
      args.outputPath = next
      i += 1
    } else if (token.startsWith('--output=')) {
      args.outputPath = token.slice('--output='.length)
      if (!args.outputPath) throw new Error('Missing path after --output=')
    } else if (token === '-') {
      if (!args.filePath) {
        args.filePath = '-'
      } else {
        throw new Error(`Unexpected extra argument: ${token}`)
      }
    } else if (token.startsWith('-')) {
      throw new Error(`Unknown option: ${token}`)
    } else if (!args.filePath) {
      args.filePath = token
    } else {
      throw new Error(`Unexpected extra argument: ${token}`)
    }
  }

  return args
}

function formatTokenSavings(rawChars, markdownChars) {
  const rawEstimatedTokens = rawChars > 0 ? Math.ceil(rawChars / 4) : 0
  const markdownEstimatedTokens = markdownChars > 0 ? Math.ceil(markdownChars / 4) : 0
  const tokenDelta = rawEstimatedTokens - markdownEstimatedTokens
  const tokenSavingsPercent =
    rawEstimatedTokens > 0
      ? Number(((tokenDelta / rawEstimatedTokens) * 100).toFixed(1))
      : 0

  return {
    rawChars,
    rawEstimatedTokens,
    markdownChars,
    markdownEstimatedTokens,
    tokenDelta,
    tokenSavingsPercent,
  }
}

async function readStdinBuffer() {
  const chunks = []
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))

  if (args.help) {
    printHelp()
    return
  }

  if (args.version) {
    process.stdout.write(`${VERSION}\n`)
    return
  }

  const useStdin = args.filePath === '-' || (!args.filePath && !process.stdin.isTTY)
  if (!args.filePath && !useStdin) {
    printHelp()
    process.exitCode = 1
    return
  }

  let fileName
  let ext
  let buffer

  if (useStdin) {
    ext = args.format || '.txt'
    if (!CLI_SUPPORTED.includes(ext) && !OPTIONAL_PEER_FORMATS.includes(ext)) {
      throw new Error(
        `Unsupported format: "${ext}". Built-in formats: ${CLI_SUPPORTED.join(', ')}`
      )
    }
    fileName = `stdin${ext}`
    buffer = await readStdinBuffer()
  } else {
    const absPath = resolve(args.filePath)
    fileName = basename(absPath)
    ext = args.format || extname(absPath).toLowerCase()
    if (!CLI_SUPPORTED.includes(ext) && !OPTIONAL_PEER_FORMATS.includes(ext)) {
      throw new Error(
        `Unsupported format: "${ext || '(none)'}". Built-in formats: ${CLI_SUPPORTED.join(', ')}`
      )
    }
    buffer = await readFile(absPath)
  }

  const fileLike = {
    name: args.format && !useStdin ? `${basename(fileName, extname(fileName))}${ext}` : fileName,
    size: buffer.byteLength,
    type: '',
    text: async () => buffer.toString('utf8').replace(/^\uFEFF/, ''),
    arrayBuffer: async () =>
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  }

  const result = await convertFile(fileLike)
  const summary = computeExtractionSummary(result)
  const rawTextLength = CLI_SUPPORTED.includes(ext) ? buffer.toString('utf8').length : buffer.byteLength
  const tokenMetrics = formatTokenSavings(rawTextLength, summary.charCount)

  const thresholdInfo =
    args.failUnder !== null
      ? {
          failUnder: args.failUnder,
          passed: tokenMetrics.tokenSavingsPercent >= args.failUnder,
        }
      : null

  if (args.json) {
    const payload = {
      fileName: result.fileName,
      fileType: result.fileType,
      fileSize: result.fileSize,
      processingTimeMs: result.processingTimeMs,
      ...tokenMetrics,
      ...(thresholdInfo ? { threshold: thresholdInfo } : {}),
      summary,
      markdown: result.markdown,
    }
    const serialized = JSON.stringify(payload, null, 2) + '\n'
    if (args.outputPath) {
      await writeFile(resolve(args.outputPath), serialized, 'utf8')
      process.stderr.write(`Wrote JSON output to ${resolve(args.outputPath)}\n`)
    } else {
      process.stdout.write(serialized)
    }
  } else {
    if (args.outputPath) {
      await writeFile(resolve(args.outputPath), result.markdown, 'utf8')
      process.stderr.write(`Converted ${fileName} -> ${resolve(args.outputPath)}\n`)
    } else {
      process.stdout.write(result.markdown.endsWith('\n') ? result.markdown : `${result.markdown}\n`)
    }

    if (args.summary || args.outputPath) {
      const deltaLabel =
        tokenMetrics.tokenSavingsPercent >= 0
          ? `${tokenMetrics.tokenSavingsPercent}% saved`
          : `${Math.abs(tokenMetrics.tokenSavingsPercent)}% overhead`

      const summaryLines = [
        '',
        '--- Extraction Summary ---',
        `File: ${result.fileName} (${result.fileType}, ${result.fileSize} bytes)`,
        `Engine: ${summary.engineLabel}`,
        `Words: ${summary.wordCount} | Tables: ${summary.tableCount} | Issues: ${summary.issueCount}`,
        `Tokens (est.): ${tokenMetrics.rawEstimatedTokens} -> ${tokenMetrics.markdownEstimatedTokens} (${deltaLabel})`,
        `Time: ${result.processingTimeMs} ms`,
      ]
      process.stderr.write(summaryLines.join('\n') + '\n')
    }
  }

  if (thresholdInfo && !thresholdInfo.passed) {
    process.stderr.write(
      `Threshold failed: token savings ${tokenMetrics.tokenSavingsPercent}% is below --fail-under ${thresholdInfo.failUnder}%\n`
    )
    process.exitCode = 2
  }
}

main().catch((err) => {
  process.stderr.write(`Error: ${err.message}\n`)
  process.exitCode = 1
})
