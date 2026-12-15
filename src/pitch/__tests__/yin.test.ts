import { describe, expect, it } from 'vitest'
import { detectPitchYIN, downsample } from '../yin'

const SAMPLE_RATE = 12000

/** 合成一段带衰减、带泛音的拨弦音 */
function pluckedString(frequency: number, duration = 0.25, harmonics = 6): Float32Array {
  const length = Math.floor(SAMPLE_RATE * duration)
  const samples = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE
    let value = 0
    for (let h = 1; h <= harmonics; h++) {
      const envelope = Math.exp(-(2.2 + h * 0.6) * t)
      value += (Math.sin(2 * Math.PI * frequency * h * t + h * 0.7) / h) * envelope
    }
    samples[i] = value * 0.5
  }
  return samples
}

function addNoise(samples: Float32Array, amplitude: number): Float32Array {
  const output = new Float32Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    output[i] = (samples[i] ?? 0) + (Math.random() * 2 - 1) * amplitude
  }
  return output
}

describe('detectPitchYIN', () => {
  const guitarStrings = [
    { name: 'E2 低音 E 弦', frequency: 82.41 },
    { name: 'A2 A 弦', frequency: 110.0 },
    { name: 'D3 D 弦', frequency: 146.83 },
    { name: 'G3 G 弦', frequency: 196.0 },
    { name: 'B3 B 弦', frequency: 246.94 },
    { name: 'E4 高音 E 弦', frequency: 329.63 },
  ]

  for (const string of guitarStrings) {
    it(`能测准 ${string.name}`, () => {
      const detection = detectPitchYIN(pluckedString(string.frequency), SAMPLE_RATE)
      expect(detection).not.toBeNull()
      expect(detection!.confidence).toBeGreaterThan(0.85)
      const cents = 1200 * Math.log2(detection!.frequency / string.frequency)
      expect(Math.abs(cents)).toBeLessThan(3)
    })
  }

  it('偏差 10 音分时也能分辨出来', () => {
    const target = 196 * 2 ** (10 / 1200)
    const detection = detectPitchYIN(pluckedString(target), SAMPLE_RATE)
    expect(detection).not.toBeNull()
    const cents = 1200 * Math.log2(detection!.frequency / 196)
    expect(cents).toBeGreaterThan(7)
    expect(cents).toBeLessThan(13)
  })

  it('加上噪声音量不大时仍然稳定', () => {
    const noisy = addNoise(pluckedString(110), 0.02)
    const detection = detectPitchYIN(noisy, SAMPLE_RATE)
    expect(detection).not.toBeNull()
    const cents = 1200 * Math.log2(detection!.frequency / 110)
    expect(Math.abs(cents)).toBeLessThan(5)
  })

  it('安静时返回 null', () => {
    const silence = new Float32Array(2048)
    expect(detectPitchYIN(silence, SAMPLE_RATE)).toBeNull()
  })

  it('降采样后仍然测得准', () => {
    const rawRate = 48000
    const raw = new Float32Array(8192)
    for (let i = 0; i < raw.length; i++) {
      const t = i / rawRate
      raw[i] =
        0.4 * Math.sin(2 * Math.PI * 82.41 * t) +
        0.2 * Math.sin(2 * Math.PI * 164.82 * t) +
        0.1 * Math.sin(2 * Math.PI * 247.23 * t)
    }
    const decimated = downsample(raw, 4)
    const detection = detectPitchYIN(decimated, rawRate / 4)
    expect(detection).not.toBeNull()
    const cents = 1200 * Math.log2(detection!.frequency / 82.41)
    expect(Math.abs(cents)).toBeLessThan(3)
  })
})
