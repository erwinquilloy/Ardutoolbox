import { describe, expect, it } from 'vitest'
import { MIXER_PRESETS, boardIdFromBoardVersion, boardOutputLayout, mixerPlanWrites, planMixerPreset } from './mixer-presets'

const preset = (id: string) => MIXER_PRESETS.find((p) => p.id === id)!
const byChannel = (plan: ReturnType<typeof planMixerPreset>) => Object.fromEntries(plan.assignments.map((a) => [a.channel, a.label]))

describe('mixer presets', () => {
  it('reads the board id from board_version', () => {
    expect(boardIdFromBoardVersion(1106 * 65536 + 3)).toBe(1106)
    expect(boardIdFromBoardVersion(0)).toBeUndefined()
    expect(boardIdFromBoardVersion(undefined)).toBeUndefined()
  })

  it('SpeedyBee F405 Wing delta: motor alone on TIM4, elevons on TIM3', () => {
    const layout = boardOutputLayout(1106, 12)
    expect(layout.known).toBe(true)
    const plan = planMixerPreset(preset('delta'), layout, {})
    expect(byChannel(plan)).toEqual({ 1: 'Throttle', 3: 'Elevon Left', 4: 'Elevon Right' })
    const motorTimer = plan.assignments.find((a) => a.role === 'motor')!.timer
    expect(plan.assignments.filter((a) => a.role === 'servo').every((a) => a.timer !== motorTimer)).toBe(true)
    expect(plan.warnings).toEqual([])
  })

  it('twin motors share one timer, servos stay off it', () => {
    const plan = planMixerPreset(preset('conventional-twin'), boardOutputLayout(1106, 12), {})
    const motors = plan.assignments.filter((a) => a.role === 'motor')
    expect(new Set(motors.map((m) => m.timer)).size).toBe(1)
    const motorTimer = motors[0].timer
    expect(plan.assignments.filter((a) => a.role === 'servo').every((a) => a.timer !== motorTimer)).toBe(true)
  })

  it('a board with IO coprocessor keeps IO and FMU timers apart', () => {
    const layout = boardOutputLayout(140, 14)
    expect(layout.outputs[0].timer).toBe('IO-TIM2')
    expect(layout.outputs[8].timer).toBe('TIM1')
    const plan = planMixerPreset(preset('conventional'), layout, {})
    const motorTimer = plan.assignments.find((a) => a.role === 'motor')!.timer
    expect(plan.assignments.filter((a) => a.role === 'servo').every((a) => a.timer !== motorTimer)).toBe(true)
  })

  it('warns when servos have to share the motor timer', () => {
    // 4 outputs: two on TIM1, two on TIM2 -> conventional needs 4 outputs, motor takes a whole group
    const layout = {
      known: true,
      boardName: 'test',
      outputs: [
        { channel: 1, timer: 'TIM1', bidir: false, available: true },
        { channel: 2, timer: 'TIM1', bidir: false, available: true },
        { channel: 3, timer: 'TIM2', bidir: false, available: true },
        { channel: 4, timer: 'TIM2', bidir: false, available: true }
      ]
    }
    const plan = planMixerPreset(preset('conventional'), layout, {})
    expect(plan.feasible).toBe(true)
    expect(plan.warnings.join(' ')).toMatch(/shares a timer/)
  })

  it('refuses a preset that needs more outputs than the board has', () => {
    const layout = boardOutputLayout(122, 5) // KakuteF4: 5 outputs
    const plan = planMixerPreset(preset('conventional-twin'), layout, {})
    expect(plan.feasible).toBe(true)
    const tiny = planMixerPreset(preset('conventional-twin'), { known: false, outputs: [{ channel: 1, bidir: false, available: true }] }, {})
    expect(tiny.feasible).toBe(false)
    expect(mixerPlanWrites(tiny)).toEqual([])
  })

  it('unknown board: places in order and says timers were not checked', () => {
    const plan = planMixerPreset(preset('delta'), boardOutputLayout(99999, 8), {})
    expect(plan.layout.known).toBe(false)
    expect(plan.warnings.join(' ')).toMatch(/not in the timer table/)
    expect(Object.keys(byChannel(plan)).length).toBe(3)
  })

  it('clears leftover flight-control functions, keeps unrelated ones', () => {
    const plan = planMixerPreset(preset('delta'), boardOutputLayout(1106, 12), { 1: 70, 2: 19, 5: 77, 8: 6, 9: 0 })
    // S2 had an elevator and S5 an old elevon: both cleared; S8 (mount) and S9 untouched
    expect(plan.cleared).toEqual([2, 5])
    const writes = mixerPlanWrites(plan)
    expect(writes).toContainEqual({ paramId: 'SERVO1_FUNCTION', value: '70' })
    expect(writes).toContainEqual({ paramId: 'SERVO2_FUNCTION', value: '0' })
    expect(writes.find((w) => w.paramId === 'SERVO8_FUNCTION')).toBeUndefined()
  })

  it('puts the motor on the first output, not the last, like INAV', () => {
    // SpeedyBee F405 Wing V2 style layouts end in a lone timer; the throttle must not go there.
    for (const [id, n] of [[1105, 14], [2024, 13], [127, 10], [1082, 9], [1149, 11]] as const) {
      for (const pid of ['delta', 'conventional']) {
        const plan = planMixerPreset(preset(pid), boardOutputLayout(id, n), {})
        const motor = plan.assignments.find((a) => a.role === 'motor')!
        const servos = plan.assignments.filter((a) => a.role === 'servo')
        expect(motor.channel, `${id} ${pid}`).toBeLessThanOrEqual(2)
        expect(servos.every((x) => x.timer !== motor.timer), `${id} ${pid} timers`).toBe(true)
      }
    }
  })

  it('twin presets: differential uses Throttle Left/Right, non-differential two plain Throttles', () => {
    const layout = boardOutputLayout(1106, 12)
    const diff = planMixerPreset(preset('conventional-twin'), layout, {}, { thrust: 'differential' })
    expect(diff.assignments.filter((a) => a.role === 'motor').map((a) => a.functionValue)).toEqual([73, 74])
    const plain = planMixerPreset(preset('conventional-twin'), layout, {}, { thrust: 'plain' })
    expect(plain.assignments.filter((a) => a.role === 'motor').map((a) => [a.functionValue, a.label])).toEqual([[70, 'Throttle'], [70, 'Throttle']])
    // same outputs either way, and a plain twin clears no extra functions
    expect(plain.assignments.map((a) => a.channel)).toEqual(diff.assignments.map((a) => a.channel))
    // single-motor presets ignore the option
    const single = planMixerPreset(preset('delta'), layout, {}, { thrust: 'plain' })
    expect(single.assignments.find((a) => a.role === 'motor')!.functionValue).toBe(70)
  })
})

describe('inferMixerSelection', () => {
  it('reads back a written delta wing, and a plain or differential twin', async () => {
    const { inferMixerSelection } = await import('./mixer-presets')
    expect(inferMixerSelection({ 1: 70, 2: 77, 3: 78, 4: 0 })).toEqual({ presetId: 'delta', thrust: 'differential' })
    expect(inferMixerSelection({ 1: 73, 2: 74, 3: 77, 4: 78 })).toEqual({ presetId: 'delta-twin', thrust: 'differential' })
    expect(inferMixerSelection({ 1: 70, 2: 70, 3: 77, 4: 78 })).toEqual({ presetId: 'delta-twin', thrust: 'plain' })
    expect(inferMixerSelection({ 1: 70, 2: 4, 3: 19, 4: 21 })).toEqual({ presetId: 'conventional', thrust: 'differential' })
    expect(inferMixerSelection({ 1: 70, 2: 4, 3: 79, 4: 80 })).toEqual({ presetId: 'vtail', thrust: 'differential' })
  })
  it('says nothing when nothing, or something unlike a preset, is assigned', async () => {
    const { inferMixerSelection } = await import('./mixer-presets')
    expect(inferMixerSelection({ 1: 0, 2: 0 })).toBeUndefined()
    expect(inferMixerSelection({ 1: 70, 2: 77 })).toBeUndefined()
  })
})
