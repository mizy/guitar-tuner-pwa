import type { StringNumber } from './tunings'
import { midiToNoteName } from './tunings'

export interface HeadstockStringInfo {
  string: StringNumber
  midi: number
}

export type PegHint = 'tighten' | 'loosen' | 'tuned' | 'pluck' | 'audition' | 'idle'

export interface HeadstockState {
  strings: HeadstockStringInfo[]
  selected: StringNumber
  hint: PegHint
  /** 正在收音 / 播放参考音时弦高亮轻闪 */
  vibrating?: boolean
  /** 正在试听这根弦的标准音高 */
  auditioning?: boolean
}

interface PegLayout {
  /** 弦钮柱（绕弦柱）中心 */
  x: number
  y: number
  side: 'left' | 'right'
  /** 琴枕上对应的弦槽 x */
  nutX: number
  /** 该行琴头外侧边缘 x，用来接弦钮轴 */
  edgeX: number
}

/**
 * 标准 3+3 实心琴头：弦不交叉的走法。
 * 左边从上到下是 4(D)、5(A)、6(E)，右边从上到下是 3(G)、2(B)、1(e)。
 * 琴枕从左到右是 6 5 4 3 2 1。
 */
const PEG_LAYOUT: Record<StringNumber, PegLayout> = {
  4: { x: 105, y: 104, side: 'left', nutX: 169, edgeX: 80 },
  5: { x: 110, y: 164, side: 'left', nutX: 147, edgeX: 87 },
  6: { x: 116, y: 224, side: 'left', nutX: 125, edgeX: 98 },
  3: { x: 255, y: 104, side: 'right', nutX: 191, edgeX: 280 },
  2: { x: 250, y: 164, side: 'right', nutX: 213, edgeX: 273 },
  1: { x: 244, y: 224, side: 'right', nutX: 235, edgeX: 262 },
}

const NUT_TOP = 287
const NUT_BOTTOM = 304
const FRETBOARD_BOTTOM = 396

/** 弦越粗越宽：6 弦最粗 */
const STRING_WIDTH: Record<StringNumber, number> = {
  6: 4.2,
  5: 3.6,
  4: 3,
  3: 2.4,
  2: 1.9,
  1: 1.4,
}

/** 低音三根用磷铜色，高音三根用钢弦色 */
const STRING_COLOR: Record<StringNumber, string> = {
  6: '#d29c4d',
  5: '#dcaa61',
  4: '#e5bd7d',
  3: '#e8e2d4',
  2: '#f1ece1',
  1: '#faf6ec',
}

const HINT_TEXT: Record<PegHint, string> = {
  tighten: '↑ 拧紧',
  loosen: '↓ 放松',
  tuned: '✓ 准了',
  pluck: '♪ 拨弦',
  audition: '♪ 试听',
  idle: '',
}

const HEADSTOCK_BODY = `M 116 294
  C 108 262 98 228 91 192
  C 85 154 81 118 80 86
  C 79 54 100 34 130 30
  C 156 26 204 26 230 30
  C 260 34 281 54 280 86
  C 279 118 275 154 269 192
  C 262 228 252 262 244 294 Z`

const STRING_ORDER: StringNumber[] = [6, 5, 4, 3, 2, 1]

export function createHeadstockSvg(
  container: HTMLElement,
  onSelect: (value: StringNumber, source: 'string' | 'peg') => void,
): void {
  const stringMarkup = STRING_ORDER.map((number) => {
    const peg = PEG_LAYOUT[number]
    const width = STRING_WIDTH[number]
    const color = STRING_COLOR[number]
    const path = `M ${peg.nutX} ${FRETBOARD_BOTTOM} L ${peg.nutX} ${NUT_BOTTOM} L ${peg.x} ${peg.y}`
    return `
      <g class="hs-string-group" data-string="${number}" role="button" tabindex="0" aria-label="${number} 弦">
        <title class="hs-title"></title>
        <path class="hs-string-hit" d="${path}" />
        <path class="hs-string" d="${path}" stroke="${color}" stroke-width="${width}" />
      </g>
    `
  }).join('')

  const fretSvg = [352, 390]
    .map((y) => {
      const t = (y - NUT_BOTTOM) / (FRETBOARD_BOTTOM - NUT_BOTTOM)
      const left = 114 + (104 - 114) * t
      const right = 246 + (256 - 246) * t
      return `<line class="hs-fret" x1="${left.toFixed(1)}" y1="${y}" x2="${right.toFixed(1)}" y2="${y}" />`
    })
    .join('')

  const pegMarkup = STRING_ORDER.map((number) => {
    const peg = PEG_LAYOUT[number]
    const knobX = peg.side === 'left' ? 42 : 318
    const knobInnerX = peg.side === 'left' ? knobX + 15 : knobX - 15
    const shaftX1 = Math.min(peg.edgeX, knobInnerX)
    const shaftX2 = Math.max(peg.edgeX, knobInnerX)
    return `
      <g class="hs-peg-group" data-string="${number}" role="button" tabindex="0" aria-label="${number} 弦弦钮">
        <title class="hs-title"></title>
        <line class="hs-tuner-shaft" x1="${shaftX1}" y1="${peg.y}" x2="${shaftX2}" y2="${peg.y}" />
        <g class="hs-knob" data-side="${peg.side}">
          <rect class="hs-knob-body" x="${knobX - 15}" y="${peg.y - 8.5}" width="30" height="17" rx="8.5" />
          <line class="hs-knob-shine" x1="${knobX - 8}" y1="${peg.y - 3.2}" x2="${knobX + 8}" y2="${peg.y - 3.2}" />
        </g>
        <circle class="hs-bushing" cx="${peg.x}" cy="${peg.y}" r="10.5" />
        <circle class="hs-post-wrap" cx="${peg.x}" cy="${peg.y}" r="7.8" stroke="${STRING_COLOR[number]}" />
        <circle class="hs-post-core" cx="${peg.x}" cy="${peg.y}" r="5" />
        <circle class="hs-post-hole" cx="${peg.x}" cy="${peg.y}" r="1.5" />
        <circle class="hs-peg-ring" cx="${peg.x}" cy="${peg.y}" r="16.5" />
        <g transform="translate(${peg.x} ${peg.y})">
          <g class="hs-peg-turn">
            <path class="hs-turn-arc" d="M -13 -4 A 14 14 0 1 1 -5 13" />
            <path class="hs-turn-head" d="M -13 -4 L -8.6 -9.4 L -7.6 -1.4 Z" />
          </g>
          <g class="hs-peg-check">
            <path d="M -7 1 L -2 6 L 8 -5" />
          </g>
        </g>
        <g class="hs-hint" transform="translate(${peg.x} ${peg.y - 30})">
          <rect class="hs-hint-bg" x="-31" y="-11" width="62" height="22" rx="11" />
          <text class="hs-hint-text" x="0" y="3.5" text-anchor="middle"></text>
        </g>
      </g>
    `
  }).join('')

  container.innerHTML = `
    <svg class="headstock-svg" viewBox="0 0 360 400" role="img" aria-label="木吉他琴头示意图">
      <defs>
        <clipPath id="hs-clip"><path d="${HEADSTOCK_BODY}" /></clipPath>
        <linearGradient id="hs-wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#8b572e" />
          <stop offset="48%" stop-color="#734421" />
          <stop offset="100%" stop-color="#552f16" />
        </linearGradient>
        <radialGradient id="hs-sheen" cx="34%" cy="22%" r="72%">
          <stop offset="0%" stop-color="#ffd79b" stop-opacity="0.26" />
          <stop offset="100%" stop-color="#ffd79b" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="hs-fretboard" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#4a2b18" />
          <stop offset="100%" stop-color="#321c0e" />
        </linearGradient>
        <linearGradient id="hs-nut" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fbf1dc" />
          <stop offset="100%" stop-color="#d8be94" />
        </linearGradient>
        <linearGradient id="hs-pearl" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fffaf0" />
          <stop offset="52%" stop-color="#efe0c2" />
          <stop offset="100%" stop-color="#cbb086" />
        </linearGradient>
        <radialGradient id="hs-brass" cx="35%" cy="30%" r="75%">
          <stop offset="0%" stop-color="#f1d18c" />
          <stop offset="55%" stop-color="#c79a4d" />
          <stop offset="100%" stop-color="#8a632c" />
        </radialGradient>
        <filter id="hs-string-glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="2.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <g class="hs-fretboard-group">
        <path class="hs-fretboard" d="M 114 ${NUT_BOTTOM} L 104 ${FRETBOARD_BOTTOM} L 256 ${FRETBOARD_BOTTOM} L 246 ${NUT_BOTTOM} Z" />
        ${fretSvg}
        <circle class="hs-fret-dot" cx="180" cy="371" r="3.4" />
        <path class="hs-fretboard-edge" d="M 114 ${NUT_BOTTOM} L 104 ${FRETBOARD_BOTTOM} M 246 ${NUT_BOTTOM} L 256 ${FRETBOARD_BOTTOM}" />
      </g>

      <path class="hs-body" d="${HEADSTOCK_BODY}" />
      <g clip-path="url(#hs-clip)">
        <ellipse cx="142" cy="66" rx="150" ry="100" fill="url(#hs-sheen)" />
        <path class="hs-grain" d="M 118 12 C 128 96 110 190 124 306" />
        <path class="hs-grain" d="M 148 16 C 154 108 138 202 148 306" />
        <path class="hs-grain" d="M 216 16 C 208 112 224 204 212 306" />
        <path class="hs-grain" d="M 246 14 C 238 98 256 196 240 306" />
        <path class="hs-grain hs-grain--fine" d="M 178 14 C 184 112 170 198 182 306" />
      </g>
      <path class="hs-binding" d="${HEADSTOCK_BODY}" transform="translate(180 161) scale(0.94) translate(-180 -161)" />

      <g class="hs-inlay-group">
        <path class="hs-inlay-diamond" d="M 180 36 L 187 46 L 180 56 L 173 46 Z" />
        <circle class="hs-inlay-dot" cx="180" cy="46" r="2" />
        <text class="hs-logo" x="180" y="70" text-anchor="middle">MIAO</text>
      </g>

      <path class="hs-truss" d="M 172 284 L 176 266 Q 180 258 184 266 L 188 284 Z" />
      <circle class="hs-truss-screw" cx="180" cy="277" r="1.5" />

      <g class="hs-nut-group">
        <rect class="hs-nut" x="112" y="${NUT_TOP}" width="136" height="${NUT_BOTTOM - NUT_TOP}" rx="3" />
        ${STRING_ORDER.map((number) => {
          const x = PEG_LAYOUT[number].nutX
          return `<line class="hs-nut-slot" x1="${x}" y1="${NUT_TOP}" x2="${x}" y2="${NUT_BOTTOM}" />`
        }).join('')}
      </g>

      <g class="hs-strings">${stringMarkup}</g>
      <g class="hs-pegs">${pegMarkup}</g>
    </svg>
  `

  const select = (element: Element) => {
    const value = Number(element.getAttribute('data-string'))
    if (value >= 1 && value <= 6) {
      const source = element.classList.contains('hs-string-group') ? 'string' : 'peg'
      onSelect(value as StringNumber, source)
    }
  }

  container.querySelectorAll<Element>('[data-string]').forEach((element) => {
    element.addEventListener('click', () => select(element))
    element.addEventListener('keydown', (event) => {
      const key = (event as KeyboardEvent).key
      if (key === 'Enter' || key === ' ') {
        event.preventDefault()
        select(element)
      }
    })
  })
}

export function updateHeadstockSvg(container: HTMLElement, state: HeadstockState): void {
  const svg = container.querySelector<SVGSVGElement>('.headstock-svg')
  if (!svg) return

  svg.dataset.hint = state.hint
  svg.classList.toggle('is-vibrating', Boolean(state.vibrating))

  const stringMap = new Map(state.strings.map((item) => [item.string, item]))

  for (const number of [1, 2, 3, 4, 5, 6] as StringNumber[]) {
    const info = stringMap.get(number)
    const selected = number === state.selected
    const label = info ? `${number} 弦 ${midiToNoteName(info.midi)}` : `${number} 弦`

    svg.querySelectorAll<SVGElement>(`.hs-string-group[data-string="${number}"]`).forEach((element) => {
      element.classList.toggle('is-selected', selected)
      element.classList.toggle('is-playing', selected && Boolean(state.auditioning))
      element.setAttribute('aria-label', `${label}（点击试听）`)
      const title = element.querySelector<SVGTitleElement>('.hs-title')
      if (title) title.textContent = `${label}（点击试听）`
    })

    svg.querySelectorAll<SVGElement>(`.hs-peg-group[data-string="${number}"]`).forEach((element) => {
      element.classList.toggle('is-selected', selected)
      element.setAttribute('aria-label', `${label} 弦钮`)
      const title = element.querySelector<SVGTitleElement>('.hs-title')
      if (title) title.textContent = `${label} 弦钮`
      const hintText = element.querySelector<SVGTextElement>('.hs-hint-text')
      if (hintText) hintText.textContent = selected ? HINT_TEXT[state.hint] : ''
    })
  }
}
