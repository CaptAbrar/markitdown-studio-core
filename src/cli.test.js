import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CLI_PATH = join(__dirname, '..', 'bin', 'markitdown-studio.mjs')

function runCli(args, input = undefined) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    input,
    encoding: 'utf8',
    timeout: 15000,
  })
}

describe('markitdown-studio CLI', () => {
  it('prints version 1.2.1 with --version', () => {
    const res = runCli(['--version'])
    assert.equal(res.status, 0)
    assert.equal(res.stdout.trim(), '1.2.1')
  })

  it('converts HTML piped from stdin using --format html', () => {
    const html = '<!doctype html><html><head><style>body{color:#000}</style><script>x()</script></head><body><h1>Title</h1><p>Hello <strong>CLI</strong>.</p></body></html>'
    const res = runCli(['--format', 'html'], html)
    assert.equal(res.status, 0, res.stderr)
    assert.ok(res.stdout.includes('# Title'))
    assert.ok(res.stdout.includes('**CLI**'))
    assert.ok(!res.stdout.includes('x()'))
  })

  it('supports explicit "-" stdin argument with --format csv', () => {
    const csv = 'name,score\nAbrar,100\n'
    const res = runCli(['-', '--format=csv'], csv)
    assert.equal(res.status, 0, res.stderr)
    assert.ok(res.stdout.includes('| name | score |'))
    assert.ok(res.stdout.includes('| Abrar | 100 |'))
  })

  it('passes --fail-under when token savings meet threshold and includes JSON metadata', () => {
    const bloatedHtml = `<!doctype html><html><head><style>${'.x{color:red}'.repeat(20)}</style></head><body><p>Clean text</p></body></html>`
    const res = runCli(['--format', 'html', '--json', '--fail-under', '50'], bloatedHtml)
    assert.equal(res.status, 0, res.stderr)
    const payload = JSON.parse(res.stdout)
    assert.equal(payload.fileName, 'stdin.html')
    assert.equal(payload.threshold.failUnder, 50)
    assert.equal(payload.threshold.passed, true)
    assert.ok(payload.tokenSavingsPercent >= 50)
  })

  it('exits with code 2 when token savings fall below --fail-under threshold', () => {
    const res = runCli(['--format', 'md', '--json', '--fail-under=10'], '# Already compact markdown\n')
    assert.equal(res.status, 2)
    const payload = JSON.parse(res.stdout)
    assert.equal(payload.threshold.failUnder, 10)
    assert.equal(payload.threshold.passed, false)
    assert.ok(res.stderr.includes('Threshold failed'))
  })

  it('exits with code 1 on unknown flags or invalid --fail-under value', () => {
    const badFlag = runCli(['--does-not-exist'])
    assert.equal(badFlag.status, 1)
    assert.ok(badFlag.stderr.includes('Unknown option'))

    const badThreshold = runCli(['--format', 'md', '--fail-under', 'abc'], 'hi')
    assert.equal(badThreshold.status, 1)
    assert.ok(badThreshold.stderr.includes('Invalid --fail-under'))
  })
})
