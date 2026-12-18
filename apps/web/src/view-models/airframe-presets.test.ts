import type { ParameterState } from '@arduconfig/ardupilot-core'
import { describe, expect, it } from 'vitest'

import { KEEP_CURRENT_PRESET_ID, boardLooksConfigured, describeChange, planAirframePreset } from './airframe-presets'

const params = (values: Record<string, number>): ParameterState[] =>
  Object.entries(values).map(([id, value]) => ({ id, value }) as unknown as ParameterState)

const FRESH = params({
  SERVO1_FUNCTION: 0,
  SERVO2_FUNCTION: 0,
  SERVO3_FUNCTION: 0,
  SERVO4_FUNCTION: 0,
  SERVO5_FUNCTION: 0,
  SERVO6_FUNCTION: 0,
  SERVO7_FUNCTION: 0,
  SERVO8_FUNCTION: 0,
  THR_FAILSAFE: 0,
  FS_LONG_ACTN: 0
})

describe('airframe presets', () => {
  it('a fresh board does not look configured; one with a throttle output does', () => {
    expect(boardLooksConfigured(FRESH)).toBe(false)
    expect(boardLooksConfigured(params({ SERVO1_FUNCTION: 70 }))).toBe(true)
  })

  it('Keep current changes nothing', () => {
    const plan = planAirframePreset(KEEP_CURRENT_PRESET_ID, FRESH, undefined)
    expect(plan.changes).toEqual([])
    expect(plan.feasible).toBe(true)
  })

  it('a flying wing places throttle + two elevons and sets the failsafe defaults', () => {
    const plan = planAirframePreset('wing', FRESH, undefined)
    expect(plan.feasible).toBe(true)
    const byId = Object.fromEntries(plan.changes.map((change) => [change.paramId, change.next]))
    expect(Object.values(byId)).toEqual(expect.arrayContaining([70, 77, 78]))
    expect(byId.THR_FAILSAFE).toBe(1)
    expect(byId.FS_LONG_ACTN).toBe(1)
  })

  it('lists only real changes, and never invents a parameter the firmware lacks', () => {
    const done = params({
      SERVO1_FUNCTION: 70,
      SERVO2_FUNCTION: 77,
      SERVO3_FUNCTION: 78,
      SERVO4_FUNCTION: 0,
      THR_FAILSAFE: 1
    })
    const plan = planAirframePreset('wing', done, undefined)
    expect(plan.changes.map((change) => change.paramId)).toEqual([])
  })

  it('describes output changes in words', () => {
    expect(describeChange({ paramId: 'SERVO2_FUNCTION', current: 0, next: 77, reason: 'Output function' })).toBe(
      'Output 2: Disabled → Elevon Left'
    )
    expect(describeChange({ paramId: 'THR_FAILSAFE', current: 0, next: 1, reason: 'Throttle failsafe on' })).toBe(
      'Throttle failsafe on (THR_FAILSAFE 0 → 1)'
    )
  })
})
