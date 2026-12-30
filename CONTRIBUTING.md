# Contributing to markitdown-studio-core

Thank you for your interest in improving `markitdown-studio-core`.

## Development

Requirements: Node.js 20+ (CI tests on Node 22 and 24).

```bash
npm test
npm run pack:check
```

## Guidelines

1. Keep core text/HTML/XML/CSV/JSON conversion zero-dependency.
2. Add or update unit tests using `node:test` for every parser or summary behavior change.
3. Keep `index.d.ts` aligned with any exported API changes.
4. Never introduce network calls or fabricated metrics into extraction summaries.
