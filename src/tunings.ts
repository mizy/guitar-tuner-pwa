export type StringNumber = 1 | 2 | 3 | 4 | 5 | 6

export interface TuningStringSpec {
  /** 弦号：1 = 最细的高音 E 弦，6 = 最粗的低音 E 弦 */
  string: StringNumber
  /** MIDI note number (A4 = 69) */
  midi: number
}

export interface TuningPreset {
  id: string
  name: string
  hint: string
  /** 按 6 → 1 的顺序排列，方便从低到高调 */
  strings: TuningStringSpec[]
}

export const TUNING_PRESETS: TuningPreset[] = [
  {
    id: 'standard',
    name: '标准调弦',
    hint: 'E A D G B E',
    strings: [
      { string: 6, midi: 40 },
      { string: 5, midi: 45 },
      { string: 4, midi: 50 },
      { string: 3, midi: 55 },
      { string: 2, midi: 59 },
      { string: 1, midi: 64 },
    ],
  },
  {
    id: 'drop-d',
    name: 'Drop D',
    hint: 'D A D G B E',
    strings: [
      { string: 6, midi: 38 },
      { string: 5, midi: 45 },
      { string: 4, midi: 50 },
      { string: 3, midi: 55 },
      { string: 2, midi: 59 },
      { string: 1, midi: 64 },
    ],
  },
  {
    id: 'half-down',
    name: '降半音',
    hint: 'Eb Ab Db Gb Bb Eb',
    strings: [
      { string: 6, midi: 39 },
      { string: 5, midi: 44 },
      { string: 4, midi: 49 },
      { string: 3, midi: 54 },
      { string: 2, midi: 58 },
      { string: 1, midi: 63 },
    ],
  },
  {
    id: 'dadgad',
    name: 'DADGAD',
    hint: 'D A D G A D',
    strings: [
      { string: 6, midi: 38 },
      { string: 5, midi: 45 },
      { string: 4, midi: 50 },
      { string: 3, midi: 55 },
      { string: 2, midi: 57 },
      { string: 1, midi: 62 },
    ],
  },
  {
    id: 'open-g',
    name: 'Open G',
    hint: 'D G D G B D',
    strings: [
      { string: 6, midi: 38 },
      { string: 5, midi: 43 },
      { string: 4, midi: 50 },
      { string: 3, midi: 55 },
      { string: 2, midi: 59 },
      { string: 1, midi: 62 },
    ],
  },
]

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi)
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12]
  const octave = Math.floor(rounded / 12) - 1
  return `${name}${octave}`
}

export function midiToFrequency(midi: number, a4 = 440): number {
  return a4 * 2 ** ((midi - 69) / 12)
}

/** 相对目标频率偏差多少音分（正数 = 偏高） */
export function centsFromTarget(frequency: number, targetFrequency: number): number {
  return 1200 * Math.log2(frequency / targetFrequency)
}

/** 离当前频率最近的半音 MIDI 编号 */
export function nearestMidi(frequency: number, a4 = 440): number {
  return Math.round(69 + 12 * Math.log2(frequency / a4))
}

export const STRING_LABELS: Record<StringNumber, string> = {
  1: '1',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
}

export const STRING_CIRCLES: Record<StringNumber, string> = {
  1: '①',
  2: '②',
  3: '③',
  4: '④',
  5: '⑤',
  6: '⑥',
}
