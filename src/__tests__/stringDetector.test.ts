import { describe, expect, it } from 'vitest'
import { StringDetector, nearestString } from '../stringDetector'
import { TUNING_PRESETS, midiToFrequency } from '../tunings'

const standard = TUNING_PRESETS.find((preset) => preset.id === 'standard')!.strings

describe('nearestString', () => {
  it('matches every standard string at its target frequency', () => {
    for (const spec of standard) {
      const match = nearestString(midiToFrequency(spec.midi, 440), standard, 440)
      expect(match?.number).toBe(spec.string)
      expect(Math.abs(match?.cents ?? 99)).toBeLessThan(0.01)
    }
  })

  it('keeps the A4 calibration in the calculation', () => {
    const match = nearestString(midiToFrequency(45, 432), standard, 432)
    expect(match?.number).toBe(5)
  })
})

describe('StringDetector', () => {
  it('switches immediately when a far-away string is plucked', () => {
    const detector = new StringDetector(6)
    const result = detector.observe(midiToFrequency(45, 440), standard, 440)
    expect(result).toMatchObject({ number: 5, changed: true })
    expect(detector.selected).toBe(5)
  })

  it('waits for repeated confirmation near a boundary', () => {
    const detector = new StringDetector(6)
    // 离 6 弦 300 音分，虽然更接近 5 弦，但还在 350 音分内：要连续确认三帧才切。
    const frequency = midiToFrequency(40, 440) * 2 ** (300 / 1200)
    expect(detector.observe(frequency, standard, 440)?.changed).toBe(false)
    expect(detector.observe(frequency, standard, 440)?.changed).toBe(false)
    expect(detector.observe(frequency, standard, 440)?.changed).toBe(true)
    expect(detector.selected).toBe(5)
  })

  it('does not flicker when noise briefly points at a neighbour', () => {
    const detector = new StringDetector(6)
    const neighborish = midiToFrequency(40, 440) * 2 ** (300 / 1200)
    detector.observe(neighborish, standard, 440)
    detector.observe(neighborish, standard, 440)
    // 又回到 6 弦附近，候选清零。
    detector.observe(midiToFrequency(40, 440), standard, 440)
    const next = detector.observe(neighborish, standard, 440)
    expect(next?.changed).toBe(false)
    expect(detector.selected).toBe(6)
  })

  it('can be synced to a manual selection', () => {
    const detector = new StringDetector(6)
    detector.reset(2)
    const result = detector.observe(midiToFrequency(59, 440), standard, 440)
    expect(result).toMatchObject({ number: 2, changed: false })
  })
})
