# markitdown-studio-core

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node.js >=20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](https://nodejs.org)

Standalone, local-first document-to-Markdown conversion core, deterministic extraction summary analyzer, and CLI extracted from [MarkItDown Studio](https://markitdown.neosparkx.com).

Zero required runtime dependencies for `.html`, `.htm`, `.csv`, `.json`, `.xml`, `.txt`, and `.md`. Optional peer dependencies (`pdfjs-dist`, `mammoth`, `jszip`, `xlsx`) enable PDF, DOCX, PPTX, XLSX/XLS, and EPUB conversion in browsers or Node.

## Install

```bash
npm install markitdown-studio-core
```

For Office / PDF / EPUB conversion, install only the optional peer dependencies you need:

```bash
npm install pdfjs-dist mammoth jszip xlsx
```

## CLI Usage

```bash
npx markitdown-studio report.html --summary
npx markitdown-studio data.csv -o data.md
cat page.html | npx markitdown-studio --format html --fail-under 25 --json
npx markitdown-studio feed.xml --json
```

Options:

- `-f, --format <ext>` — input format override or stdin format (e.g. `html`, `csv`, `json`, `xml`, `txt`, `md`)
- `-o, --output <path>` — write converted Markdown (or JSON with `--json`) to a file
- `--summary` — print extraction summary and token-savings estimate to stderr
- `--json` — output structured JSON including `summary`, token metrics, and `threshold` (when `--fail-under` is set)
- `--fail-under <percent>` — exit with code `2` if estimated token savings % is below the threshold (CI gate)
- `-v, --version` — print package version
- `-h, --help` — show help

## Library Usage

```js
import {
  convertFile,
  computeExtractionSummary,
  dehyphenatePdfLines,
  sanitizeDocxBase64Images,
  isLikelyScannedPdf,
  buildLLMPayload,
  LLM_PROVIDERS,
} from 'markitdown-studio-core'

const result = await convertFile(file)
const summary = computeExtractionSummary(result)

console.log(result.markdown)
console.log(summary.wordCount, summary.estimatedTokens, summary.tableCount)
```

TypeScript declarations are included in [`index.d.ts`](./index.d.ts).

## Subpath Exports

- `markitdown-studio-core`
- `markitdown-studio-core/converter`
- `markitdown-studio-core/extractionSummary`
- `markitdown-studio-core/supportedFormats`
- `markitdown-studio-core/llmUrls`
- `markitdown-studio-core/utils`

## License

MIT © [Sheikh Azwad Abrar Nabil / NeoSparkX](https://github.com/CaptAbrar/markitdown-studio-core)
