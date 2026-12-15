import { centsFromTarget, midiToFrequency, type StringNumber } from './tunings'

export interface StringTargetSpec {
  string: StringNumber
  midi: number
}

export interface StringMatch {
  number: StringNumber
  cents: number
}

/** 找出当前频率最接近的那根弦，返回相对该弦目标的音分差。 */
export function nearestString(
  frequency: number,
  strings: readonly StringTargetSpec[],
  a4 = 440,
): StringMatch | null {
  let best: StringMatch | null = null
  for (const spec of strings) {
    const cents = centsFromTarget(frequency, midiToFrequency(spec.midi, a4))
    if (!best || Math.abs(cents) < Math.abs(best.cents)) {
      best = { number: spec.string, cents }
    }
  }
  return best
}

/**
 * 自动认弦：
 * - 一开始拨响某根弦时，如果离当前选中的弦超过 350 音分（相邻弦至少隔 400 音分），立刻切过去；
 * - 离得比较近时连续 3 帧都指向同一根弦才切，防止拨弦瞬间的噪声让选中弦来回跳。
 */
export class StringDetector {
  private current: StringNumber
  private candidate: { number: StringNumber; frames: number } | null = null

  constructor(initial: StringNumber) {
    this.current = initial
  }

  get selected(): StringNumber {
    return this.current
  }

  reset(selected: StringNumber): void {
    this.current = selected
    this.candidate = null
  }

  observe(
    frequency: number,
    strings: readonly StringTargetSpec[],
    a4 = 440,
  ): { number: StringNumber; cents: number; changed: boolean } | null {
    const nearest = nearestString(frequency, strings, a4)
    if (!nearest) return null

    const currentTarget = strings.find((spec) => spec.string === this.current)
    const currentCents = currentTarget
      ? centsFromTarget(frequency, midiToFrequency(currentTarget.midi, a4))
      : Infinity

    let next = this.current
    if (nearest.number === this.current) {
      this.candidate = null
    } else if (Math.abs(currentCents) > 350) {
      next = nearest.number
      this.candidate = null
    } else {
      if (this.candidate?.number === nearest.number) this.candidate.frames += 1
      else this.candidate = { number: nearest.number, frames: 1 }
      if (this.candidate.frames >= 3) {
        next = nearest.number
        this.candidate = null
      }
    }

    const changed = next !== this.current
    if (changed) this.current = next
    const target = strings.find((spec) => spec.string === this.current)
    const cents = target ? centsFromTarget(frequency, midiToFrequency(target.midi, a4)) : nearest.cents
    return { number: this.current, cents, changed }
  }
}
