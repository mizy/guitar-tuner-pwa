/**
 * 端到端调音验收：用 Chrome 的 fake audio capture 把合成吉他音喂给麦克风，
 * 验证「麦克风 → YIN 测频 → 指针 / 琴头提示」整条链路。
 *
 * 运行：node scripts/verify-live.mjs
 * 依赖：playwright-core（默认找 ~/projects/claude-agent-hub/node_modules/playwright-core，可用 PLAYWRIGHT_CORE_PATH 覆盖）
 */
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const outDir = join(root, '.verify', 'live')
mkdirSync(outDir, { recursive: true })

const require = createRequire(import.meta.url)
const playwrightPath =
  process.env.PLAYWRIGHT_CORE_PATH ?? '/Users/mizy/projects/claude-agent-hub/node_modules/playwright-core'
const { chromium } = require(playwrightPath)
const chromePath = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

function makeToneWav(filePath, frequency, seconds = 24) {
  const sampleRate = 48000
  const samples = sampleRate * seconds
  const data = Buffer.alloc(samples * 2)
  const partials = [
    [1, 1],
    [2, 0.42],
    [3, 0.2],
    [4, 0.1],
    [5, 0.05],
  ]
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate
    const tremolo = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.7 * t)
    let value = 0
    for (const [harmonic, level] of partials) {
      value += Math.sin(2 * Math.PI * frequency * harmonic * t + harmonic * 0.4) * level
    }
    const fadeIn = Math.min(1, t / 0.05)
    const sample = Math.max(-1, Math.min(1, value * 0.13 * tremolo * fadeIn))
    data.writeInt16LE(Math.round(sample * 32767), i * 2)
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  writeFileSync(filePath, Buffer.concat([header, data]))
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

function startStaticServer() {
  return new Promise((resolveServer) => {
    const server = createServer((request, response) => {
      let pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
      if (pathname === '/') pathname = '/index.html'
      const filePath = normalize(join(dist, pathname))
      if (!filePath.startsWith(dist) || !existsSync(filePath)) {
        response.writeHead(404)
        response.end('not found')
        return
      }
      response.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' })
      response.end(readFileSync(filePath))
    })
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolveServer({ server, url: `http://127.0.0.1:${address.port}/` })
    })
  })
}

async function runCase({ browser, url, name, viewport, stringNumber, expectState, skipPegSelect = false }) {
  const context = await browser.newContext({ viewport })
  await context.grantPermissions(['microphone'], { origin: url })
  const page = await context.newPage()
  const consoleErrors = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(String(error)))

  await page.goto(url, { waitUntil: 'load' })
  if (!skipPegSelect) {
    await page.locator(`.hs-peg-group[data-string="${stringNumber}"] .hs-bushing`).click()
  }
  await page.click('#mic-toggle')

  const collect = () =>
    page.evaluate(() => ({
      state: document.querySelector('#meter-card')?.dataset.state,
      note: document.querySelector('#target-note')?.textContent?.trim(),
      cents: document.querySelector('#cents-readout')?.textContent?.trim(),
      status: document.querySelector('#status-text')?.textContent?.trim(),
      hint: document.querySelector('#headstock .headstock-svg')?.dataset.hint,
      hintText: document
        .querySelector(`.hs-peg-group.is-selected .hs-hint-text`)
        ?.textContent?.trim(),
      needle: document.querySelector('.gauge-needle')?.getAttribute('transform'),
      micButton: document.querySelector('#mic-label')?.textContent?.trim(),
      micError:
        document.querySelector('#mic-message')?.hidden === false
          ? document.querySelector('#mic-message')?.textContent
          : null,
      selectedString: document
        .querySelector(".hs-string-group.is-selected")
        ?.getAttribute("data-string"),
      targetSub: document.querySelector("#target-sub")?.textContent?.trim(),
    }))

  try {
    await page.waitForFunction(
      () => {
        const readout = document.querySelector('#cents-readout')?.textContent ?? ''
        return !readout.includes('--') && readout.includes('音分')
      },
      undefined,
      { timeout: 8000 },
    )

    if (expectState === 'tuned') {
      await page.waitForFunction(
        () => document.querySelector('#meter-card')?.dataset.state === 'tuned',
        undefined,
        { timeout: 8000 },
      )
    } else {
      await page.waitForFunction(
        () => (document.querySelector('#status-text')?.textContent ?? '').includes('偏低'),
        undefined,
        { timeout: 8000 },
      )
    }
  } catch (error) {
    const debug = await collect()
    console.log(`DEBUG ${name}:`, JSON.stringify(debug), 'consoleErrors=', JSON.stringify(consoleErrors))
    await page.screenshot({ path: join(outDir, `debug-${name}.png`), fullPage: true })
    throw error
  }
  await page.waitForTimeout(300)

  const snapshot = await collect()
  await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: true })
  await context.close()

  return { name, stringNumber, expectState, skipPegSelect, snapshot, consoleErrors }
}

const results = []
const { server, url } = await startStaticServer()
try {
  const tunedTone = join(outDir, 'a2-110hz.wav')
  const flatTone = join(outDir, 'a2-flat-25cents.wav')
  makeToneWav(tunedTone, 110)
  makeToneWav(flatTone, 110 * 2 ** (-25 / 1200))

  for (const scenario of [
    {
      name: 'tuned-desktop',
      wav: tunedTone,
      viewport: { width: 1440, height: 1000 },
      stringNumber: 5,
      expectState: 'tuned',
    },
    {
      name: 'flat-mobile',
      wav: flatTone,
      viewport: { width: 390, height: 844 },
      stringNumber: 5,
      // 不预先选弦：默认停在 6 弦，靠自动认弦切到正在响的 5 弦 A2。
      skipPegSelect: true,
      expectState: 'flat',
    },
  ]) {
    const browser = await chromium.launch({
      executablePath: chromePath,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${scenario.wav}`,
        '--autoplay-policy=no-user-gesture-required',
      ],
    })
    try {
      const result = await runCase({
        browser,
        url,
        name: scenario.name,
        viewport: scenario.viewport,
        stringNumber: scenario.stringNumber,
        expectState: scenario.expectState,
        skipPegSelect: scenario.skipPegSelect ?? false,
      })
      results.push(result)
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}

let failed = 0
for (const result of results) {
  const { snapshot } = result
  const problems = []
  if (result.expectState === 'tuned') {
    if (snapshot.state !== 'tuned') problems.push(`state=${snapshot.state}`)
    if (snapshot.hint !== 'tuned') problems.push(`hint=${snapshot.hint}`)
    if (!(snapshot.hintText ?? '').includes('准了')) problems.push(`hintText=${snapshot.hintText}`)
    if (!(snapshot.status ?? '').includes('准了')) problems.push(`status=${snapshot.status}`)
  } else {
    if (snapshot.state !== 'flat') problems.push(`state=${snapshot.state}`)
    if (snapshot.hint !== 'tighten') problems.push(`hint=${snapshot.hint}`)
    if (!(snapshot.hintText ?? '').includes('拧紧')) problems.push(`hintText=${snapshot.hintText}`)
    if (!(snapshot.status ?? '').includes('偏低')) problems.push(`status=${snapshot.status}`)
    if (!(snapshot.cents ?? '').includes('−25')) problems.push(`cents=${snapshot.cents}`)
    const needleAngle = Number(/rotate\((-?[\d.]+)/.exec(snapshot.needle ?? '')?.[1])
    if (!Number.isFinite(needleAngle) || needleAngle > -15)
      problems.push(`needle should swing left, got ${snapshot.needle}`)
  }
  if (!snapshot.note) problems.push('missing target note')
  if (result.skipPegSelect) {
    if (snapshot.note !== 'A2') problems.push(`auto-detect note=${snapshot.note}`)
    if (snapshot.selectedString !== '5') problems.push(`auto-detect string=${snapshot.selectedString}`)
    if (!(snapshot.targetSub ?? '').includes('5 弦')) problems.push(`targetSub=${snapshot.targetSub}`)
  }
  if (snapshot.micError) problems.push(`micError=${snapshot.micError}`)
  if (result.consoleErrors.length > 0) problems.push(`consoleErrors=${result.consoleErrors.join(' | ')}`)
  const ok = problems.length === 0
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${result.name}`)
  console.log('  snapshot:', JSON.stringify(snapshot))
  if (!ok) console.log('  problems:', problems.join('; '))
}
writeFileSync(join(outDir, 'report.json'), JSON.stringify({ failed, results }, null, 2))
console.log(`screenshots: ${results.map((r) => join(outDir, `${r.name}.png`)).join(', ')}`)
process.exit(failed > 0 ? 1 : 0)
