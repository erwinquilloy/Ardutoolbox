import { describe, expect, it } from 'vitest'

import { draftNeedsReboot } from './draft-reboot'

const flagged = { rebootRequired: true }

describe('draftNeedsReboot', () => {
  it('does not ask for a reboot when servos move or a motor stays on plain PWM', () => {
    expect(draftNeedsReboot({ id: 'SERVO2_FUNCTION', nextValue: 77, definition: flagged }, 5)).toBe(false)
    expect(draftNeedsReboot({ id: 'SERVO1_FUNCTION', nextValue: 70, definition: flagged }, 0)).toBe(false)
    expect(draftNeedsReboot({ id: 'SERVO1_FUNCTION', nextValue: 70, definition: flagged }, undefined)).toBe(false)
  })
  it('asks when a motor function lands on an output under DShot', () => {
    for (const fn of [70, 73, 74, 33]) {
      expect(draftNeedsReboot({ id: 'SERVO3_FUNCTION', nextValue: fn, definition: flagged }, 5)).toBe(true)
    }
  })
  it('asks when the ELRS baud option changes, and for no other receiver option', () => {
    expect(draftNeedsReboot({ id: 'RC_OPTIONS', currentValue: 32, nextValue: 32 + 8192 }, 0)).toBe(true)
    expect(draftNeedsReboot({ id: 'RC_OPTIONS', currentValue: 32 + 8192, nextValue: 32 }, 0)).toBe(true)
    expect(draftNeedsReboot({ id: 'RC_OPTIONS', currentValue: 8192, nextValue: 8192 + 256 }, 0)).toBe(false)
  })
  it('leaves every other reboot-flagged parameter alone', () => {
    expect(draftNeedsReboot({ id: 'MOT_PWM_TYPE', nextValue: 5, definition: flagged }, 0)).toBe(true)
    expect(draftNeedsReboot({ id: 'SERIAL1_PROTOCOL', nextValue: 23, definition: {} }, 5)).toBe(false)
  })
})
