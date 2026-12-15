import { describe, expect, it } from 'vitest'
import { NeedleSpring, centsToNeedleAngle } from '../needlePhysics'

function settle(spring: NeedleSpring, target: number, seconds = 2) {
  const dt = 1 / 60
  for (let t = 0; t < seconds; t += dt) spring.step(target, dt, 0)
  return spring.angle
}

describe('centsToNeedleAngle', () => {
  it('maps ±50 cents to ±60 degrees and clamps outliers', () => {
    expect(centsToNeedleAngle(0)).toBe(0)
    expect(centsToNeedleAngle(50)).toBe(60)
    expect(centsToNeedleAngle(-50)).toBe(-60)
    expect(centsToNeedleAngle(120)).toBe(60)
    expect(centsToNeedleAngle(-120)).toBe(-60)
  })
})

describe('NeedleSpring', () => {
  it('starts from rest and settles on the target angle', () => {
    const spring = new NeedleSpring()
    expect(spring.angle).toBe(0)
    expect(settle(spring, -30)).toBeCloseTo(-30, 1)
  })

  it('has inertia with a small overshoot before settling', () => {
    const spring = new NeedleSpring()
    let peak = 0
    const dt = 1 / 60
    for (let t = 0; t < 0.8; t += dt) {
      spring.step(40, dt, 0)
      if (spring.angle > peak) peak = spring.angle
    }
    expect(peak).toBeGreaterThan(40)
    expect(peak).toBeLessThan(52)
    expect(settle(spring, 40, 2)).toBeCloseTo(40, 1)
  })

  it('reacts faster after a kick', () => {
    const calm = new NeedleSpring()
    const kicked = new NeedleSpring()
    kicked.kick(90)
    for (let i = 0; i < 6; i++) {
      calm.step(50, 1 / 60, 0)
      kicked.step(50, 1 / 60, 0)
    }
    expect(kicked.angle).toBeGreaterThan(calm.angle)
  })

  it('keeps a slight signal-driven tremor but stops when the signal is gone', () => {
    const quiet = new NeedleSpring()
    const live = new NeedleSpring()
    for (let i = 0; i < 60; i++) {
      quiet.step(0, 1 / 60, 0)
      live.step(0, 1 / 60, 0.8)
    }
    expect(Math.abs(live.angle - quiet.angle)).toBeGreaterThan(0.05)
    live.step(0, 1 / 60, 0)
    expect(Math.abs(live.angle)).toBeLessThan(5)
  })

  it('ignores non-positive dt', () => {
    const spring = new NeedleSpring()
    expect(spring.step(30, 0, 0)).toBe(0)
    expect(spring.step(30, -1, 0)).toBe(0)
  })
})
