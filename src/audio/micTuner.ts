import { detectPitchYIN, downsample, computeRms } from '../pitch/yin'

export interface MicReading {
  frequency: number
  confidence: number
  rms: number
}

export class MicTuner {
  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private analyser: AnalyserNode | null = null
  private timer: number | null = null
  private session = 0

  get active(): boolean {
    return this.context !== null
  }

  async start(onReading: (reading: MicReading | null) => void): Promise<void> {
    this.stop()
    const session = ++this.session

    this.stream = await this.openStream()
    if (session !== this.session) {
      this.stream.getTracks().forEach((track) => track.stop())
      return
    }

    const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) {
      this.stop()
      throw new Error('AudioContextUnsupported')
    }

    const context = new AudioCtor()
    this.context = context
    if (context.state === 'suspended') await context.resume()

    this.source = context.createMediaStreamSource(this.stream)
    this.analyser = context.createAnalyser()
    this.analyser.fftSize = 8192
    this.analyser.smoothingTimeConstant = 0
    this.source.connect(this.analyser)

    const rawBuffer = new Float32Array(this.analyser.fftSize)
    const factor = Math.max(1, Math.round(context.sampleRate / 11000))
    const decimatedRate = context.sampleRate / factor

    this.timer = window.setInterval(() => {
      if (session !== this.session || !this.analyser) return
      this.analyser.getFloatTimeDomainData(rawBuffer)
      const rawRms = computeRms(rawBuffer)
      if (rawRms < 0.0025) {
        onReading(null)
        return
      }
      const decimated = downsample(rawBuffer, factor)
      const detection = detectPitchYIN(decimated, decimatedRate, {
        minFrequency: 55,
        maxFrequency: 1300,
        threshold: 0.15,
        rmsThreshold: 0.003,
      })
      if (!detection) {
        onReading(null)
        return
      }
      onReading({
        frequency: detection.frequency,
        confidence: detection.confidence,
        rms: rawRms,
      })
    }, 55)
  }

  private async openStream(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new DOMException('getUserMedia is not available', 'NotSupportedError')
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'OverconstrainedError') {
        return navigator.mediaDevices.getUserMedia({ audio: true })
      }
      throw error
    }
  }

  stop(): void {
    this.session++
    if (this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
    this.source?.disconnect()
    this.source = null
    this.analyser = null
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    if (this.context) {
      void this.context.close().catch(() => undefined)
      this.context = null
    }
  }
}
