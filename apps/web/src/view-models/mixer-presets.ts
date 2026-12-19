// Mixer presets: pick an airframe type and get its outputs assigned, the way INAV
// Configurator's mixer presets do, but aware of the flight controller's timers.
//
// Why timers matter: PWM outputs are driven by hardware timers and every output on a
// timer shares one protocol and rate. A DShot (or OneShot/fast PWM) motor on the same
// timer as a 50 Hz servo either drives the servo at the wrong rate or forces the motor
// down to servo timing. So a preset puts the motor(s) on a timer of their own and the
// servos on the others, and says so plainly when the board cannot do that.
import { BOARD_OUTPUT_TIMERS } from './generated/board-output-timers'

export type MixerRole = 'motor' | 'servo'

export interface MixerRoleSpec {
  role: MixerRole
  /** SERVOn_FUNCTION value. */
  functionValue: number
  label: string
}

export interface MixerPreset {
  id: string
  label: string
  description: string
  roles: readonly MixerRoleSpec[]
  /** Two-motor preset: the thrust style can be chosen. */
  twin?: boolean
}

/**
 * How a twin-motor plane's motors are driven.
 *  - differential: Throttle Left / Throttle Right (functions 73 / 74). ArduPlane mixes the
 *    rudder into the two motors (strength RUDD_DT_GAIN), so thrust helps yaw.
 *  - plain: both outputs are plain Throttle (function 70) and follow one throttle value.
 */
export type TwinThrust = 'differential' | 'plain'

export interface MixerPlanOptions {
  thrust?: TwinThrust
}

const THROTTLE: MixerRoleSpec = { role: 'motor', functionValue: 70, label: 'Throttle' }
const THROTTLE_LEFT: MixerRoleSpec = { role: 'motor', functionValue: 73, label: 'Throttle Left' }
const THROTTLE_RIGHT: MixerRoleSpec = { role: 'motor', functionValue: 74, label: 'Throttle Right' }
const ELEVON_LEFT: MixerRoleSpec = { role: 'servo', functionValue: 77, label: 'Elevon Left' }
const ELEVON_RIGHT: MixerRoleSpec = { role: 'servo', functionValue: 78, label: 'Elevon Right' }
const AILERON: MixerRoleSpec = { role: 'servo', functionValue: 4, label: 'Aileron' }
const ELEVATOR: MixerRoleSpec = { role: 'servo', functionValue: 19, label: 'Elevator' }
const RUDDER: MixerRoleSpec = { role: 'servo', functionValue: 21, label: 'Rudder' }
const VTAIL_LEFT: MixerRoleSpec = { role: 'servo', functionValue: 79, label: 'VTail Left' }
const VTAIL_RIGHT: MixerRoleSpec = { role: 'servo', functionValue: 80, label: 'VTail Right' }

export const MIXER_PRESETS: readonly MixerPreset[] = [
  {
    id: 'delta',
    label: 'Delta wing / flying wing',
    description: 'One motor, two elevons.',
    roles: [THROTTLE, ELEVON_LEFT, ELEVON_RIGHT]
  },
  {
    id: 'delta-twin',
    label: 'Delta wing / flying wing, twin motor',
    description: 'Two motors, two elevons.',
    twin: true,
    roles: [THROTTLE_LEFT, THROTTLE_RIGHT, ELEVON_LEFT, ELEVON_RIGHT]
  },
  {
    id: 'conventional',
    label: 'Conventional airplane',
    description: 'One motor, aileron, elevator and rudder.',
    roles: [THROTTLE, AILERON, ELEVATOR, RUDDER]
  },
  {
    id: 'conventional-twin',
    label: 'Conventional airplane, twin motor',
    description: 'Two motors, aileron, elevator and rudder.',
    twin: true,
    roles: [THROTTLE_LEFT, THROTTLE_RIGHT, AILERON, ELEVATOR, RUDDER]
  },
  {
    id: 'vtail',
    label: 'V-tail airplane',
    description: 'One motor, aileron and two V-tail surfaces.',
    roles: [THROTTLE, AILERON, VTAIL_LEFT, VTAIL_RIGHT]
  }
]

/** Every function a preset can write. An output holding one of these that the new
 *  preset does not use is cleared, so an old throttle or elevon never lingers. */
export const MIXER_OWNED_FUNCTIONS: ReadonlySet<number> = new Set([
  70, 73, 74, 77, 78, 79, 80, 4, 19, 21, 24, 25, 2, 16, 17,
  // motors 1-8, in case the airframe changes from a quadplane
  33, 34, 35, 36, 37, 38, 39, 40
])

/**
 * Which preset the vehicle's outputs currently spell out, so the picker can open
 * on what was written instead of on its first entry. Looks only at the functions a
 * preset owns (MIXER_OWNED_FUNCTIONS) on outputs 1..N and needs them to equal one
 * preset's roles exactly. Undefined when nothing, or something else, is assigned.
 */
export function inferMixerSelection(
  currentFunctions: Readonly<Record<number, number>>
): { presetId: string; thrust: TwinThrust } | undefined {
  const owned = Object.values(currentFunctions)
    .filter((fn) => MIXER_OWNED_FUNCTIONS.has(fn))
    .sort((a, b) => a - b)
  if (owned.length === 0) return undefined
  const same = (left: readonly number[], right: readonly number[]) =>
    left.length === right.length && left.every((value, index) => value === right[index])
  for (const preset of MIXER_PRESETS) {
    const differential = preset.roles.map((r) => r.functionValue).sort((a, b) => a - b)
    if (same(owned, differential)) return { presetId: preset.id, thrust: 'differential' }
    if (preset.twin) {
      const plain = preset.roles.map((r) => (r.role === 'motor' ? THROTTLE.functionValue : r.functionValue)).sort((a, b) => a - b)
      if (same(owned, plain)) return { presetId: preset.id, thrust: 'plain' }
    }
  }
  return undefined
}

export interface OutputTimerInfo {
  channel: number
  /** e.g. 'TIM4'. Undefined when the board's table does not say. */
  timer?: string
  /** Supports bidirectional DShot (RPM telemetry). */
  bidir: boolean
  /** False for outputs the board does not have, or has as something else. */
  available: boolean
}

export interface BoardOutputLayout {
  boardName?: string
  /** True when the timers come from the board's ArduPilot definition. */
  known: boolean
  outputs: OutputTimerInfo[]
}

/** The board id ArduPilot reports in AUTOPILOT_VERSION: board_version >> 16. */
export function boardIdFromBoardVersion(boardVersion: number | undefined): number | undefined {
  if (boardVersion === undefined || !Number.isFinite(boardVersion)) return undefined
  const id = Math.floor(boardVersion / 65536)
  return id > 0 ? id : undefined
}

export function boardOutputLayout(boardId: number | undefined, outputCount: number): BoardOutputLayout {
  const row = boardId !== undefined ? BOARD_OUTPUT_TIMERS[boardId] : undefined
  if (!row) {
    return {
      known: false,
      outputs: Array.from({ length: outputCount }, (_, i) => ({ channel: i + 1, bidir: false, available: true }))
    }
  }
  const cells = row[1].split(' ')
  const count = Math.max(outputCount, cells.length)
  const outputs: OutputTimerInfo[] = []
  for (let i = 0; i < count; i += 1) {
    const cell = cells[i]
    if (cell === undefined || cell === '-') {
      outputs.push({ channel: i + 1, bidir: false, available: false })
    } else if (cell === '?') {
      outputs.push({ channel: i + 1, bidir: false, available: true })
    } else {
      outputs.push({ channel: i + 1, timer: cell.replace('b', ''), bidir: cell.endsWith('b'), available: true })
    }
  }
  return { boardName: row[0], known: true, outputs }
}

export interface MixerAssignment {
  channel: number
  role: MixerRole
  functionValue: number
  label: string
  timer?: string
}

export interface MixerPlan {
  preset: MixerPreset
  assignments: MixerAssignment[]
  /** Outputs that held a flight-control function the preset does not use. */
  cleared: number[]
  warnings: string[]
  /** False when the preset cannot be placed at all. */
  feasible: boolean
  layout: BoardOutputLayout
}

/**
 * Place a preset on the board's outputs.
 *
 * As in INAV Configurator the motor(s) take the first output(s): the lowest-numbered
 * timer group that holds them and still leaves room for the servos. Servos then take
 * the lowest-numbered outputs on the other timers, in role order. If the servos do not fit
 * away from the motor's timer, they share it and the plan says so.
 */
export function planMixerPreset(
  preset: MixerPreset,
  layout: BoardOutputLayout,
  currentFunctions: Readonly<Record<number, number>>,
  options: MixerPlanOptions = {}
): MixerPlan {
  const warnings: string[] = []
  const plainTwin = preset.twin === true && options.thrust === 'plain'
  const motors = preset.roles
    .filter((r) => r.role === 'motor')
    .map((r) => (plainTwin ? { ...r, functionValue: THROTTLE.functionValue, label: 'Throttle' } : r))
  const servos = preset.roles.filter((r) => r.role === 'servo')
  const usable = layout.outputs.filter((o) => o.available)
  const assignments: MixerAssignment[] = []

  const fail = (message: string): MixerPlan => ({ preset, assignments: [], cleared: [], warnings: [message], feasible: false, layout })

  if (usable.length < preset.roles.length) {
    return fail(`This preset needs ${preset.roles.length} outputs and the board has ${usable.length}.`)
  }

  // timer -> outputs. Outputs with no timer info each stand alone.
  const groups = new Map<string, OutputTimerInfo[]>()
  usable.forEach((o) => {
    const key = o.timer ?? `solo-${o.channel}`
    groups.set(key, [...(groups.get(key) ?? []), o])
  })
  const groupList = [...groups.entries()].map(([timer, outs]) => ({ timer, outs: outs.sort((a, b) => a.channel - b.channel) }))

  let motorGroups: typeof groupList = []
  if (layout.known) {
    // Like INAV Configurator, the motor takes the first output: lowest-numbered timer
    // group that can hold every motor and still leaves room for the servos on other
    // timers. (Choosing the smallest group instead sent the throttle to the last
    // output on boards with a lone trailing timer.)
    const byFirstChannel = [...groupList].sort((a, b) => a.outs[0].channel - b.outs[0].channel)
    const fitsServos = (g: (typeof groupList)[number]) => usable.length - g.outs.length >= servos.length
    const holder =
      byFirstChannel.find((g) => g.outs.length >= motors.length && fitsServos(g)) ??
      byFirstChannel.find((g) => g.outs.length >= motors.length)
    if (holder) {
      motorGroups = [holder]
    } else {
      // No single timer holds every motor: spread over the lowest groups.
      let have = 0
      for (const g of byFirstChannel) {
        motorGroups.push(g)
        have += g.outs.length
        if (have >= motors.length) break
      }
    }
  } else {
    motorGroups = groupList.slice(0, motors.length)
  }

  const motorChannels = motorGroups
    .flatMap((g) => g.outs)
    .sort((a, b) => a.channel - b.channel)
    .slice(0, motors.length)
  const motorTimers = new Set(motorGroups.map((g) => g.timer))
  const taken = new Set(motorChannels.map((o) => o.channel))

  motors.forEach((spec, i) => {
    const o = motorChannels[i]
    assignments.push({ channel: o.channel, role: 'motor', functionValue: spec.functionValue, label: spec.label, timer: o.timer })
  })

  // Servos: lowest channels away from the motor timers, then (with a warning) on them.
  const away = usable.filter((o) => !taken.has(o.channel) && !(o.timer !== undefined && motorTimers.has(o.timer)))
  const rest = usable.filter((o) => !taken.has(o.channel) && !away.includes(o))
  const order = [...away, ...rest]
  let sharedWithMotor = false
  servos.forEach((spec, i) => {
    const o = order[i]
    if (rest.includes(o)) sharedWithMotor = true
    assignments.push({ channel: o.channel, role: 'servo', functionValue: spec.functionValue, label: spec.label, timer: o.timer })
  })
  assignments.sort((a, b) => a.channel - b.channel)

  if (sharedWithMotor) {
    warnings.push(
      'There are not enough outputs on other timers, so at least one servo shares a timer with the motor. ' +
        'Keep the motor on standard PWM (not DShot or OneShot), or the servo will run at the motor rate.'
    )
  }
  if (!layout.known) {
    warnings.push(
      'This board is not in the timer table, so the outputs are placed in order without checking timer groups. ' +
        'Check the board documentation: a DShot motor must not share a timer with a servo.'
    )
  }
  if (layout.known && layout.outputs.some((o) => o.available && o.timer === undefined)) {
    warnings.push('Some outputs have no timer information (variants of this board differ); those were treated as separate groups.')
  }

  const used = new Set(assignments.map((a) => a.channel))
  const cleared = Object.entries(currentFunctions)
    .map(([ch, fn]) => [Number(ch), fn] as const)
    .filter(([ch, fn]) => !used.has(ch) && MIXER_OWNED_FUNCTIONS.has(fn))
    .map(([ch]) => ch)
    .sort((a, b) => a - b)

  return { preset, assignments, cleared, warnings, feasible: true, layout }
}

/** The SERVOn_FUNCTION writes a plan stands for: assignments set, leftovers cleared. */
export function mixerPlanWrites(plan: MixerPlan): Array<{ paramId: string; value: string }> {
  if (!plan.feasible) return []
  return [
    ...plan.assignments.map((a) => ({ paramId: `SERVO${a.channel}_FUNCTION`, value: String(a.functionValue) })),
    ...plan.cleared.map((ch) => ({ paramId: `SERVO${ch}_FUNCTION`, value: '0' }))
  ]
}
