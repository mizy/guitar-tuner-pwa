import './style.css'
import {
  TUNING_PRESETS,
  centsFromTarget,
  midiToFrequency,
  midiToNoteName,
  nearestMidi,
  type StringNumber,
  type TuningPreset,
} from './tunings'
import { createHeadstockSvg, updateHeadstockSvg, type PegHint } from './headstock'
import { MicTuner, type MicReading } from './audio/micTuner'
import { StringDetector, nearestString } from './stringDetector'
import { NeedleSpring, centsToNeedleAngle } from './needlePhysics'

const STORAGE_PRESET = 'guitar-tuner:preset'
const STORAGE_STRING = 'guitar-tuner:string'
const STORAGE_A4 = 'guitar-tuner:a4'
const A4_OPTIONS = [432, 435, 438, 440, 441, 442, 444] as const
const TICK_LABEL = [-50, -25, 0, 25, 50]

interface DisplayReading {
  frequency: number
  confidence: number
  rms: number
  cents: number
  tuned: boolean
}

const tuner = new MicTuner()
let presetId = readStorage(
  STORAGE_PRESET,
  TUNING_PRESETS[0]!.id,
  TUNING_PRESETS.map((item) => item.id),
)
let a4 = Number(readStorage(STORAGE_A4, '440', A4_OPTIONS.map(String))) || 440
let selectedString = Number(
  readStorage(STORAGE_STRING, '6', ['1', '2', '3', '4', '5', '6']),
) as StringNumber

let micActive = false
let micStarting = false
let micError: string | null = null
let display: DisplayReading | null = null
let smoothedCents: number[] = []
let inTuneStart: number | null = null
let tunedLatched = false
let lastDetectionAt = 0
let lastRms = 0

const stringDetector = new StringDetector(selectedString)
const needleSpring = new NeedleSpring()
let needleFrame: number | null = null
let needleLastTime = 0
let needleTargetAngle = 0
let needleEnergy = 0
let needlePulseTimer: number | null = null

let refContext: AudioContext | null = null
let refGain: GainNode | null = null
let refOscillators: OscillatorNode[] = []
let refTimeout: number | null = null
let refPlaying: StringNumber | null = null

const app = document.querySelector<HTMLDivElement>('#app')
if (!app) throw new Error('#app not found')

app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 40 40">
            <defs>
              <clipPath id="brand-hole"><circle cx="20" cy="20" r="10" /></clipPath>
            </defs>
            <circle cx="20" cy="20" r="19" fill="#3f2618" />
            <circle cx="20" cy="20" r="14.5" fill="none" stroke="#d8b078" stroke-width="1.1" />
            <circle cx="20" cy="20" r="10" fill="#2a1810" />
            <g clip-path="url(#brand-hole)" stroke="#f0dfc0" stroke-width="0.85" opacity="0.72">
              <line x1="14.6" y1="8" x2="14.6" y2="32" />
              <line x1="16.8" y1="8" x2="16.8" y2="32" />
              <line x1="18.9" y1="8" x2="18.9" y2="32" />
              <line x1="21.1" y1="8" x2="21.1" y2="32" />
              <line x1="23.2" y1="8" x2="23.2" y2="32" />
              <line x1="25.4" y1="8" x2="25.4" y2="32" />
            </g>
          </svg>
        </span>
        <h1>吉他调音器</h1>
      </div>
      <div class="topbar-actions">
        <div class="controls">
          <label class="control">
            <span>调弦</span>
            <select id="tuning-select" aria-label="调弦方式"></select>
          </label>
          <label class="control">
            <span>A4</span>
            <select id="a4-select" aria-label="A4 标准音"></select>
          </label>
        </div>
        <button type="button" id="help-open" class="help-btn" aria-label="调音说明" aria-haspopup="dialog">?</button>
      </div>
    </header>

    <main class="layout">
      <section class="card meter-card" id="meter-card" data-state="idle">
        <div class="gauge-wrap">
          <svg class="gauge" id="gauge" viewBox="0 0 320 186" role="img" aria-label="音分指针表"></svg>
        </div>
        <div class="meter-readout">
          <div class="target-note" id="target-note">E2</div>
          <div class="target-sub" id="target-sub">6 弦 · 82.41 Hz</div>
          <div class="cents-readout" id="cents-readout"><span id="cents-value">--</span> <span class="cents-unit">音分</span></div>
          <p class="sr-only" id="status-text" data-state="idle" aria-live="polite">点「开始调音」让它听听</p>
        </div>
        <div class="meter-actions">
          <button type="button" id="mic-toggle" class="btn btn-primary" data-state="idle">
            <svg class="btn-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3.2a2.8 2.8 0 0 0-2.8 2.8v5.4a2.8 2.8 0 0 0 5.6 0V6A2.8 2.8 0 0 0 12 3.2Z" />
              <path d="M6.6 11.2a5.4 5.4 0 0 0 10.8 0M12 16.6V20.8M9 20.8h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
            <span id="mic-label">开始调音</span>
          </button>
        </div>
        <p class="mic-message" id="mic-message" hidden></p>
      </section>

      <section class="card headstock-card">
        <div id="headstock" class="headstock"></div>
      </section>
    </main>
  </div>

  <dialog id="help-dialog" class="help-dialog" aria-labelledby="help-title">
    <div class="help-sheet">
      <div class="help-head">
        <h2 id="help-title">怎么调</h2>
        <button type="button" id="help-close" class="help-close" aria-label="关闭">×</button>
      </div>
      <div class="help-legend">
        <span class="legend-item"><b class="legend-symbol">♭</b>偏低 · 拧紧</span>
        <span class="legend-item"><b class="legend-symbol">♯</b>偏高 · 放松</span>
        <span class="legend-item legend-item--good"><b class="legend-symbol">✓</b>准了 · 绿区</span>
      </div>
      <ol class="help-steps">
        <li>拨空弦：左手不按任何品格，调音器会自动认出手上正在拨的是哪根弦；也可以点琴头弦钮手动选弦，点琴弦会试听标准音高。</li>
        <li>一次只拨一根弦，等指针动起来再看数字。</li>
        <li>看指针：偏左（♭）把对应弦钮拧紧；偏右（♯）放松一点，再慢慢拧回来。</li>
        <li>指针进中间绿区（±5 音分）就准了；六根调完再从 6 弦到 1 弦过一遍。</li>
      </ol>
      <p class="help-tip">新弦或放久了的琴慢点拧，每次一点点。声音只在本地处理，不会上传。</p>
    </div>
  </dialog>
`

const $ = <T extends Element>(selector: string): T => {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error(`Missing element: ${selector}`)
  return element
}

const tuningSelect = $<HTMLSelectElement>('#tuning-select')
const a4Select = $<HTMLSelectElement>('#a4-select')
const gauge = $<SVGSVGElement>('#gauge')
const meterCard = $<HTMLElement>('#meter-card')
const targetNoteEl = $<HTMLElement>('#target-note')
const targetSubEl = $<HTMLElement>('#target-sub')
const centsValue = $<HTMLElement>('#cents-value')
const statusText = $<HTMLElement>('#status-text')
const micToggle = $<HTMLButtonElement>('#mic-toggle')
const micLabel = $<HTMLElement>('#mic-label')
const micMessage = $<HTMLParagraphElement>('#mic-message')
const headstockEl = $<HTMLElement>('#headstock')
const helpOpenButton = $<HTMLButtonElement>('#help-open')
const helpDialog = $<HTMLDialogElement>('#help-dialog')
const helpCloseButton = $<HTMLButtonElement>('#help-close')

function readStorage(key: string, fallback: string, allowed: string[]): string {
  try {
    const stored = window.localStorage.getItem(key)
    if (stored && allowed.includes(stored)) return stored
  } catch {
    // 隐私模式下可能拿不到 localStorage，忽略
  }
  return fallback
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 忽略
  }
}

function currentPreset(): TuningPreset {
  return TUNING_PRESETS.find((item) => item.id === presetId) ?? TUNING_PRESETS[0]!
}

function currentSpec() {
  const preset = currentPreset()
  return preset.strings.find((item) => item.string === selectedString) ?? preset.strings[0]!
}

function targetFrequency(): number {
  return midiToFrequency(currentSpec().midi, a4)
}

function frequencyForString(number: StringNumber): number | null {
  const spec = currentPreset().strings.find((item) => item.string === number)
  return spec ? midiToFrequency(spec.midi, a4) : null
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0)
}

function polar(cx: number, cy: number, radius: number, thetaDeg: number): [number, number] {
  const rad = (thetaDeg * Math.PI) / 180
  return [cx + radius * Math.sin(rad), cy - radius * Math.cos(rad)]
}

function arcPath(cx: number, cy: number, radius: number, fromCents: number, toCents: number): string {
  const fromTheta = (fromCents / 50) * 60
  const toTheta = (toCents / 50) * 60
  const [x1, y1] = polar(cx, cy, radius, fromTheta)
  const [x2, y2] = polar(cx, cy, radius, toTheta)
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`
}

function createGauge(): void {
  const cx = 160
  const cy = 164
  const radius = 118
  const ticks: string[] = []
  for (let cents = -50; cents <= 50; cents += 5) {
    const major = cents % 10 === 0
    const theta = (cents / 50) * 60
    const [x1, y1] = polar(cx, cy, major ? 124 : 130, theta)
    const [x2, y2] = polar(cx, cy, 136, theta)
    ticks.push(
      `<line class="gauge-tick${major ? ' is-major' : ''}" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" />`,
    )
    if (TICK_LABEL.includes(cents)) {
      const [tx, ty] = polar(cx, cy, 150, theta)
      const label = cents === 0 ? '0' : cents > 0 ? `+${cents}` : `−${Math.abs(cents)}`
      ticks.push(
        `<text class="gauge-tick-label${cents === 0 ? ' is-zero' : ''}" x="${tx.toFixed(2)}" y="${(ty + 3.5).toFixed(2)}" text-anchor="middle">${label}</text>`,
      )
    }
  }

  gauge.innerHTML = `
    <path class="gauge-track" d="${arcPath(cx, cy, radius, -50, 50)}" />
    <path class="gauge-good-zone" d="${arcPath(cx, cy, radius, -5, 5)}" />
    ${ticks.join('')}
    <text class="gauge-symbol gauge-symbol--flat" x="20" y="182" text-anchor="start">♭</text>
    <text class="gauge-symbol gauge-symbol--sharp" x="300" y="182" text-anchor="end">♯</text>
    <g class="gauge-needle" transform="rotate(0 ${cx} ${cy})">
      <line class="gauge-needle-tail" x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy + 17}" />
      <line class="gauge-needle-arm" x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - 94}" />
      <line class="gauge-needle-shine" x1="${cx - 1.3}" y1="${cy - 8}" x2="${cx - 1.1}" y2="${cy - 82}" />
      <circle class="gauge-needle-tip" cx="${cx}" cy="${cy - 94}" r="3.4" />
    </g>
    <circle class="gauge-hub" cx="${cx}" cy="${cy}" r="9.5" />
    <circle class="gauge-hub-dot" cx="${cx}" cy="${cy}" r="3.6" />
  `
}

function formatCentsNumber(cents: number): string {
  const rounded = Math.round(cents)
  if (Math.abs(rounded) < 1) return '0'
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)}`
}

function nearestStringInfo(frequency: number) {
  const match = nearestString(frequency, currentPreset().strings, a4)
  if (!match) return null
  const spec = currentPreset().strings.find((item) => item.string === match.number)
  return { number: match.number, cents: match.cents, note: spec ? midiToNoteName(spec.midi) : '' }
}

function pulseTargetNote(): void {
  targetNoteEl.classList.remove('is-switching')
  void targetNoteEl.offsetWidth
  targetNoteEl.classList.add('is-switching')
  if (needlePulseTimer !== null) window.clearTimeout(needlePulseTimer)
  needlePulseTimer = window.setTimeout(() => {
    targetNoteEl.classList.remove('is-switching')
    needlePulseTimer = null
  }, 520)
}

function applyNeedleAngle(angle: number): void {
  const needle = gauge.querySelector<SVGGElement>('.gauge-needle')
  needle?.setAttribute('transform', `rotate(${angle.toFixed(2)} 160 164)`)
}

function startNeedleLoop(): void {
  if (needleFrame !== null) return
  needleLastTime = performance.now()
  const tick = (now: number) => {
    needleFrame = null
    if (!micActive) return
    const dt = (now - needleLastTime) / 1000
    needleLastTime = now
    applyNeedleAngle(needleSpring.step(needleTargetAngle, dt, needleEnergy))
    needleFrame = window.requestAnimationFrame(tick)
  }
  needleFrame = window.requestAnimationFrame(tick)
}

function stopNeedleLoop(): void {
  if (needleFrame !== null) {
    window.cancelAnimationFrame(needleFrame)
    needleFrame = null
  }
  needleSpring.reset(0)
  applyNeedleAngle(0)
}

function resetLiveState(): void {
  display = null
  smoothedCents = []
  inTuneStart = null
  tunedLatched = false
  lastDetectionAt = 0
  lastRms = 0
  renderLive()
}

function handleReading(reading: MicReading | null): void {
  if (!micActive) return
  if (refPlaying !== null) return
  if (!reading || reading.confidence < 0.5) return

  const now = performance.now()
  const wasSilent = display === null || now - lastDetectionAt > 260
  const detection = stringDetector.observe(reading.frequency, currentPreset().strings, a4)
  if (!detection) return

  if (detection.changed) {
    selectedString = detection.number
    writeStorage(STORAGE_STRING, String(selectedString))
    smoothedCents = []
    inTuneStart = null
    tunedLatched = false
    lastDetectionAt = 0
    renderTargetInfo()
    pulseTargetNote()
  }

  const cents = centsFromTarget(reading.frequency, targetFrequency())
  smoothedCents.push(cents)
  if (smoothedCents.length > 5) smoothedCents.shift()
  const smoothCents = median(smoothedCents)

  let tuned = false
  if (Math.abs(smoothCents) <= 5) {
    if (inTuneStart === null) inTuneStart = now
    tuned = now - inTuneStart >= 220
  } else {
    inTuneStart = null
  }
  if (tuned && !tunedLatched) {
    try {
      navigator.vibrate?.(28)
    } catch {
      // 设备不支持震动就算了
    }
  }
  tunedLatched = tuned

  if (wasSilent || reading.rms > lastRms * 2.1 + 0.004) {
    const targetAngle = centsToNeedleAngle(smoothCents)
    const impulse = Math.max(-170, Math.min(170, (targetAngle - needleSpring.angle) * 1.9))
    needleSpring.kick(impulse)
  }
  lastRms = reading.rms

  display = {
    frequency: reading.frequency,
    confidence: reading.confidence,
    rms: reading.rms,
    cents: smoothCents,
    tuned,
  }
  lastDetectionAt = now
  renderLive()
}

function renderLive(): void {
  const hasReading = display !== null
  const cents = display?.cents ?? 0
  const tuned = display?.tuned ?? false

  let gaugeState: 'idle' | 'flat' | 'sharp' | 'tuned' = 'idle'
  let hint: PegHint = 'idle'
  let status = '点「开始调音」让它听听'
  let statusState: 'idle' | 'flat' | 'sharp' | 'tuned' = 'idle'
  const auditioning = refPlaying !== null

  if (auditioning) {
    hint = 'audition'
    status = `试听 ${refPlaying} 弦标准音`
  } else if (micActive && !hasReading) {
    status = '拨一下这根空弦'
    hint = 'pluck'
  }

  if (!auditioning && hasReading && display) {
    const far = Math.abs(cents) > 200
    if (Math.abs(cents) <= 5) {
      gaugeState = tuned ? 'tuned' : cents < 0 ? 'flat' : 'sharp'
      hint = tuned ? 'tuned' : cents <= 0 ? 'tighten' : 'loosen'
      statusState = tuned ? 'tuned' : cents < 0 ? 'flat' : 'sharp'
      status = tuned ? '准了！轻拨确认一下' : '快到了，稳住慢慢来'
    } else {
      gaugeState = cents < 0 ? 'flat' : 'sharp'
      hint = cents < 0 ? 'tighten' : 'loosen'
      statusState = gaugeState
      if (far) {
        const nearest = nearestStringInfo(display.frequency)
        const heard = midiToNoteName(nearestMidi(display.frequency, a4))
        if (nearest && nearest.number !== selectedString && Math.abs(nearest.cents) < 60) {
          status = `听着像 ${nearest.number} 弦 ${nearest.note}，切那根试试`
        } else {
          status = `测到 ${heard}，离 ${selectedString} 弦目标还远`
        }
      } else if (cents < 0) {
        status = cents < -100 ? `偏低不少 · 慢慢拧紧 ${selectedString} 弦钮` : `偏低 · 慢慢拧紧 ${selectedString} 弦钮`
      } else {
        status = cents > 100 ? `偏高不少 · 放松 ${selectedString} 弦钮` : `偏高 · 放松一点 ${selectedString} 弦钮`
      }
    }
  }

  meterCard.dataset.state = gaugeState
  if (micActive) {
    needleTargetAngle = hasReading ? centsToNeedleAngle(cents) : 0
    needleEnergy = hasReading && display ? Math.min(1, Math.max(0.12, display.rms * 11)) : 0
  } else {
    needleTargetAngle = 0
    needleEnergy = 0
    applyNeedleAngle(0)
  }

  centsValue.textContent = hasReading ? formatCentsNumber(cents) : '--'
  statusText.textContent = status
  statusText.dataset.state = statusState

  micLabel.textContent = micStarting ? '打开中…' : micActive ? '停止' : '开始调音'
  micToggle.disabled = micStarting
  micToggle.dataset.state = micStarting ? 'starting' : micActive ? 'active' : 'idle'
  micToggle.classList.toggle('is-active', micActive)

  micMessage.hidden = !micError
  micMessage.textContent = micError ?? ''

  updateHeadstockSvg(headstockEl, {
    strings: currentPreset().strings,
    selected: selectedString,
    hint,
    vibrating: hasReading || auditioning,
    auditioning,
  })
}

function renderTargetInfo(): void {
  const preset = currentPreset()
  const spec = currentSpec()
  const frequency = midiToFrequency(spec.midi, a4)
  targetNoteEl.textContent = midiToNoteName(spec.midi)
  targetSubEl.textContent = `${spec.string} 弦 · ${frequency.toFixed(2)} Hz`
  tuningSelect.value = preset.id
  a4Select.value = String(a4)
}

function haltReferenceTone(): void {
  if (refTimeout !== null) {
    window.clearTimeout(refTimeout)
    refTimeout = null
  }
  if (refGain && refContext) {
    const now = refContext.currentTime
    try {
      refGain.gain.cancelScheduledValues(now)
      refGain.gain.setTargetAtTime(0, now, 0.02)
    } catch {
      // 忽略
    }
  }
  const oscillators = refOscillators
  refOscillators = []
  refGain = null
  if (oscillators.length > 0) {
    window.setTimeout(() => {
      oscillators.forEach((oscillator) => {
        try {
          oscillator.stop()
        } catch {
          // 已经停了
        }
      })
    }, 100)
  }
  refPlaying = null
}

function playReferenceTone(number: StringNumber): void {
  const frequency = frequencyForString(number)
  if (!frequency) return
  try {
    haltReferenceTone()
    display = null
    smoothedCents = []
    inTuneStart = null
    tunedLatched = false
    lastDetectionAt = 0
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return
    if (!refContext || refContext.state === 'closed') refContext = new AudioCtor()
    if (refContext.state === 'suspended') void refContext.resume()

    const context = refContext
    const now = context.currentTime
    const master = context.createGain()
    master.gain.setValueAtTime(0, now)
    master.gain.linearRampToValueAtTime(0.24, now + 0.02)
    master.gain.setValueAtTime(0.24, now + 1.12)
    master.gain.linearRampToValueAtTime(0, now + 1.55)
    master.connect(context.destination)

    const partials: Array<[number, number, OscillatorType]> = [
      [frequency, 1, 'sine'],
      [frequency * 2, 0.16, 'sine'],
      [frequency * 3, 0.05, 'triangle'],
    ]
    for (const [partialFrequency, level, type] of partials) {
      const oscillator = context.createOscillator()
      oscillator.type = type
      oscillator.frequency.value = partialFrequency
      const partialGain = context.createGain()
      partialGain.gain.value = level
      oscillator.connect(partialGain)
      partialGain.connect(master)
      oscillator.start(now)
      oscillator.stop(now + 1.65)
      refOscillators.push(oscillator)
    }

    refGain = master
    refPlaying = number
    refTimeout = window.setTimeout(() => {
      refPlaying = null
      refGain = null
      refOscillators = []
      refTimeout = null
      renderLive()
    }, 1600)
    renderLive()
  } catch {
    // Web Audio 不可用时静默失败，不影响调音
  }
}

function describeMicError(error: unknown): string {
  if (!window.isSecureContext) {
    return '当前页面不是 https，浏览器不允许用麦克风。换成 https 或 localhost 再试。'
  }
  const name = error instanceof DOMException ? error.name : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '麦克风权限被拒了。去浏览器的站点设置里允许麦克风，再点一次开始。'
    case 'NotFoundError':
      return '没找到可用的麦克风。'
    case 'NotReadableError':
      return '麦克风被别的应用占用了，关掉那个再试。'
    case 'NotSupportedError':
      return '这个浏览器不支持麦克风录音，换个浏览器试试。'
    default:
      if (error instanceof Error && error.message === 'AudioContextUnsupported') {
        return '这个浏览器不支持 Web Audio。'
      }
      return '麦克风打不开，检查一下权限再试。'
  }
}

async function startMic(): Promise<void> {
  micError = null
  micStarting = true
  renderLive()
  try {
    await tuner.start(handleReading)
    micStarting = false
    micActive = true
    display = null
    smoothedCents = []
    inTuneStart = null
    tunedLatched = false
    lastDetectionAt = 0
    lastRms = 0
    startNeedleLoop()
    renderLive()
  } catch (error) {
    tuner.stop()
    micStarting = false
    micActive = false
    micError = describeMicError(error)
    stopNeedleLoop()
    renderLive()
  }
}

function stopMic(): void {
  tuner.stop()
  micActive = false
  micStarting = false
  display = null
  smoothedCents = []
  inTuneStart = null
  tunedLatched = false
  lastDetectionAt = 0
  lastRms = 0
  stopNeedleLoop()
  renderLive()
}

function setSelectedString(value: StringNumber): void {
  if (value === selectedString) return
  if (refPlaying !== null) haltReferenceTone()
  selectedString = value
  stringDetector.reset(value)
  writeStorage(STORAGE_STRING, String(value))
  renderTargetInfo()
  resetLiveState()
}

// 初始化
tuningSelect.innerHTML = TUNING_PRESETS.map(
  (preset) => `<option value="${preset.id}">${preset.name} · ${preset.hint}</option>`,
).join('')
a4Select.innerHTML = A4_OPTIONS.map(
  (value) => `<option value="${value}">${value} Hz</option>`,
).join('')

createGauge()
createHeadstockSvg(headstockEl, (value, source) => {
  if (source === 'string') {
    setSelectedString(value)
    playReferenceTone(value)
    return
  }
  if (value === selectedString) {
    if (refPlaying !== null) {
      haltReferenceTone()
      resetLiveState()
    }
    return
  }
  setSelectedString(value)
})
renderTargetInfo()
renderLive()

tuningSelect.addEventListener('change', () => {
  presetId = tuningSelect.value
  writeStorage(STORAGE_PRESET, presetId)
  haltReferenceTone()
  stringDetector.reset(selectedString)
  renderTargetInfo()
  resetLiveState()
})

a4Select.addEventListener('change', () => {
  a4 = Number(a4Select.value) || 440
  writeStorage(STORAGE_A4, String(a4))
  haltReferenceTone()
  stringDetector.reset(selectedString)
  renderTargetInfo()
  resetLiveState()
})

micToggle.addEventListener('click', () => {
  if (micActive || micStarting) {
    stopMic()
  } else {
    void startMic()
  }
})

helpOpenButton.addEventListener('click', () => {
  if (typeof helpDialog.showModal === 'function') {
    helpDialog.showModal()
  } else {
    helpDialog.setAttribute('open', '')
  }
})

helpCloseButton.addEventListener('click', () => helpDialog.close())

helpDialog.addEventListener('click', (event) => {
  if (event.target === helpDialog) helpDialog.close()
})

window.setInterval(() => {
  if (!micActive || !display) return
  if (performance.now() - lastDetectionAt > 800) {
    display = null
    smoothedCents = []
    inTuneStart = null
    tunedLatched = false
    renderLive()
  }
}, 140)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => undefined)
  })
}
