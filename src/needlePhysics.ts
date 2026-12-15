const STIFFNESS = 132
const DAMPING = 11.2
const MAX_STEP_SECONDS = 1 / 60

/**
 * 指针的弹簧物理：目标角度是音分对应的表盘度数，指针有一点惯性和回弹，
 * 再叠一层随信号强弱变化的小抖动，看起来像真的机械表针。
 */
export class NeedleSpring {
  angle = 0
  velocity = 0
  private phase = 0

  reset(angle = 0): void {
    this.angle = angle
    this.velocity = 0
    this.phase = 0
  }

  /** 拨弦刚出声时给指针一下冲量，避免它像贴上去一样瞬间跳到位。 */
  kick(impulse: number): void {
    this.velocity += impulse
  }

  /**
   * 推进一帧。dt 单位秒；energy 0..1 表示当前收音强度，用来控制细微抖动。
   * 返回新的指针角度（度）。
   */
  step(target: number, dt: number, energy = 0): number {
    if (!Number.isFinite(dt) || dt <= 0) return this.angle
    let remaining = Math.min(dt, 0.2)
    while (remaining > 0) {
      const slice = Math.min(remaining, MAX_STEP_SECONDS)
      this.phase += slice
      const tremor =
        energy > 0
          ? energy * (Math.sin(this.phase * 43) * 110 + Math.sin(this.phase * 17 + 1.3) * 55)
          : 0
      const acceleration =
        (target - this.angle) * STIFFNESS - this.velocity * DAMPING + tremor
      this.velocity += acceleration * slice
      this.angle += this.velocity * slice
      remaining -= slice
    }
    return this.angle
  }
}

/** 把音分限制在表盘范围（-50..+50），再换算成指针角度（-60°..+60°）。 */
export function centsToNeedleAngle(cents: number): number {
  const clamped = Math.max(-50, Math.min(50, cents))
  return (clamped / 50) * 60
}
