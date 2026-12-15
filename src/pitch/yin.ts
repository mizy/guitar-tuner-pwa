export interface PitchDetection {
  frequency: number
  /** 0..1，越接近 1 越可信 */
  confidence: number
}

export interface YinOptions {
  minFrequency?: number
  maxFrequency?: number
  /** CMND 低于这个值才算一个基音周期（YIN 论文默认 0.1-0.15） */
  threshold?: number
  /** 输入信号 RMS 低于这个值直接当作没声音 */
  rmsThreshold?: number
}

export function computeRms(samples: Float32Array): number {
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i] ?? 0
    sum += value * value
  }
  return Math.sqrt(sum / Math.max(1, samples.length))
}

/** 块平均降采样：既能降计算量，又顺手压掉一点高频噪声 */
export function downsample(input: Float32Array, factor: number): Float32Array {
  if (factor <= 1) return input
  const outLength = Math.floor(input.length / factor)
  const output = new Float32Array(outLength)
  for (let i = 0; i < outLength; i++) {
    let sum = 0
    const start = i * factor
    for (let j = 0; j < factor; j++) sum += input[start + j] ?? 0
    output[i] = sum / factor
  }
  return output
}

/**
 * YIN 基音检测（差分函数 + 累积均值归一化 + 抛物线插值）。
 * 用于吉他这种带强泛音的拨弦音，比直接取自相关峰更不容易翻八度。
 */
export function detectPitchYIN(
  input: Float32Array,
  sampleRate: number,
  options: YinOptions = {},
): PitchDetection | null {
  const {
    minFrequency = 55,
    maxFrequency = 1200,
    threshold = 0.15,
    rmsThreshold = 0.006,
  } = options

  if (input.length < 64 || sampleRate <= 0) return null
  if (computeRms(input) < rmsThreshold) return null

  const maxTau = Math.min(Math.floor(sampleRate / minFrequency), Math.floor(input.length / 2))
  const minTau = Math.max(2, Math.floor(sampleRate / maxFrequency))
  if (maxTau <= minTau + 2) return null

  const window = input.length - maxTau
  const difference = new Float32Array(maxTau + 1)

  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0
    for (let i = 0; i < window; i++) {
      const delta = (input[i] ?? 0) - (input[i + tau] ?? 0)
      sum += delta * delta
    }
    difference[tau] = sum
  }

  const cmnd = new Float32Array(maxTau + 1)
  cmnd[0] = 1
  let runningSum = 0
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += difference[tau] ?? 0
    cmnd[tau] = runningSum > 0 ? ((difference[tau] ?? 0) * tau) / runningSum : 1
  }

  let tauEstimate = -1
  for (let tau = minTau; tau <= maxTau; tau++) {
    if ((cmnd[tau] ?? 1) < threshold) {
      let cursor = tau
      while (cursor + 1 <= maxTau && (cmnd[cursor + 1] ?? 1) < (cmnd[cursor] ?? 1)) cursor++
      tauEstimate = cursor
      break
    }
  }

  if (tauEstimate === -1) {
    let best = minTau
    for (let tau = minTau + 1; tau <= maxTau; tau++) {
      if ((cmnd[tau] ?? 1) < (cmnd[best] ?? 1)) best = tau
    }
    if ((cmnd[best] ?? 1) > 0.35) return null
    tauEstimate = best
  }

  const previous = cmnd[tauEstimate - 1] ?? cmnd[tauEstimate] ?? 1
  const current = cmnd[tauEstimate] ?? 1
  const next = cmnd[tauEstimate + 1] ?? current
  const denominator = previous - 2 * current + next
  const shift =
    Math.abs(denominator) > 1e-12 ? (0.5 * (previous - next)) / denominator : 0
  const refinedTau = tauEstimate + Math.max(-1, Math.min(1, shift))

  const frequency = sampleRate / refinedTau
  if (!Number.isFinite(frequency) || frequency < minFrequency || frequency > maxFrequency) {
    return null
  }

  return {
    frequency,
    confidence: Math.max(0, Math.min(1, 1 - current)),
  }
}
