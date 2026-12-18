// Airframe presets for the Wizard's Airframe step (Plane), the way INAV Configurator's
// "Select your vehicle" dialog works: one choice places the mixer on the outputs and
// sets the few defaults the rest of the Wizard checks for.
//
// Two protections, so a configured aircraft is not overwritten by a click:
//  - the plan lists every parameter it changes (current -> new) before anything is
//    written, and only parameters that actually change are written;
//  - a board that already has flight-control outputs assigned starts on "Keep current".
import type { ParameterState } from '@arduconfig/ardupilot-core'

import {
  MIXER_OWNED_FUNCTIONS,
  MIXER_PRESETS,
  boardIdFromBoardVersion,
  boardOutputLayout,
  mixerPlanWrites,
  planMixerPreset,
  type MixerPlan,
  type TwinThrust
} from './mixer-presets'

export const KEEP_CURRENT_PRESET_ID = 'keep'

export interface AirframePreset {
  id: string
  label: string
  description: string
  /** The mixer preset this airframe places; undefined for Keep current. */
  mixerPresetId?: string
}

export const PLANE_AIRFRAME_PRESETS: readonly AirframePreset[] = [
  { id: 'wing', label: 'Flying wing', description: 'One motor, two elevons.', mixerPresetId: 'delta' },
  { id: 'wing-twin', label: 'Flying wing, twin motor', description: 'Two motors, two elevons.', mixerPresetId: 'delta-twin' },
  { id: 'plane', label: 'Airplane', description: 'One motor, aileron, elevator, rudder.', mixerPresetId: 'conventional' },
  {
    id: 'plane-twin',
    label: 'Airplane, twin motor',
    description: 'Two motors, aileron, elevator, rudder.',
    mixerPresetId: 'conventional-twin'
  },
  { id: 'vtail', label: 'V-tail airplane', description: 'One motor, aileron, two V-tail surfaces.', mixerPresetId: 'vtail' },
  { id: KEEP_CURRENT_PRESET_ID, label: 'Keep current', description: 'Change nothing. Set it up by hand.' }
]

/** Defaults every plane preset sets: the two values the Wizard's failsafe check asks for. */
const PLANE_PRESET_DEFAULTS: ReadonlyArray<{ paramId: string; value: number; reason: string }> = [
  { paramId: 'THR_FAILSAFE', value: 1, reason: 'Throttle failsafe on' },
  { paramId: 'FS_LONG_ACTN', value: 1, reason: 'Long failsafe returns home (RTL)' }
]

export interface AirframePresetChange {
  paramId: string
  current: number | undefined
  next: number
  reason: string
}

export interface AirframePresetPlan {
  preset: AirframePreset
  /** Only parameters whose value changes. Empty for Keep current. */
  changes: AirframePresetChange[]
  warnings: string[]
  feasible: boolean
  mixerPlan?: MixerPlan
}

function valueOf(parameters: readonly ParameterState[], paramId: string): number | undefined {
  return parameters.find((parameter) => parameter.id === paramId)?.value
}

/** SERVOn_FUNCTION by output number, for the outputs the board reports. */
export function currentOutputFunctions(parameters: readonly ParameterState[]): Record<number, number> {
  const functions: Record<number, number> = {}
  parameters.forEach((parameter) => {
    const match = /^SERVO(\d+)_FUNCTION$/.exec(parameter.id)
    if (match) {
      functions[Number(match[1])] = Math.round(parameter.value)
    }
  })
  return functions
}

/** True when any output already carries a motor or control-surface function. */
export function boardLooksConfigured(parameters: readonly ParameterState[]): boolean {
  return Object.values(currentOutputFunctions(parameters)).some((fn) => MIXER_OWNED_FUNCTIONS.has(fn))
}

function servoLabel(fn: number): string {
  const labels: Record<number, string> = {
    0: 'Disabled',
    4: 'Aileron',
    19: 'Elevator',
    21: 'Rudder',
    70: 'Throttle',
    73: 'Throttle Left',
    74: 'Throttle Right',
    77: 'Elevon Left',
    78: 'Elevon Right',
    79: 'VTail Left',
    80: 'VTail Right'
  }
  return labels[fn] ?? `function ${fn}`
}

export function describeChange(change: AirframePresetChange): string {
  const output = /^SERVO(\d+)_FUNCTION$/.exec(change.paramId)
  if (output) {
    return `Output ${output[1]}: ${change.current === undefined ? 'unset' : servoLabel(change.current)} → ${servoLabel(change.next)}`
  }
  return `${change.reason} (${change.paramId} ${change.current ?? 'unset'} → ${change.next})`
}

export function planAirframePreset(
  presetId: string,
  parameters: readonly ParameterState[],
  boardVersion: number | undefined,
  thrust: TwinThrust = 'differential'
): AirframePresetPlan {
  const preset = PLANE_AIRFRAME_PRESETS.find((candidate) => candidate.id === presetId) ?? PLANE_AIRFRAME_PRESETS[PLANE_AIRFRAME_PRESETS.length - 1]
  if (!preset.mixerPresetId) {
    return { preset, changes: [], warnings: [], feasible: true }
  }
  const mixerPreset = MIXER_PRESETS.find((candidate) => candidate.id === preset.mixerPresetId)
  if (!mixerPreset) {
    return { preset, changes: [], warnings: ['This airframe has no mixer layout.'], feasible: false }
  }
  const functions = currentOutputFunctions(parameters)
  const outputCount = Math.max(8, ...Object.keys(functions).map(Number))
  const layout = boardOutputLayout(boardIdFromBoardVersion(boardVersion), outputCount)
  const mixerPlan = planMixerPreset(mixerPreset, layout, functions, { thrust })
  if (!mixerPlan.feasible) {
    return { preset, changes: [], warnings: mixerPlan.warnings, feasible: false, mixerPlan }
  }

  const changes: AirframePresetChange[] = []
  mixerPlanWrites(mixerPlan).forEach((write) => {
    const next = Number(write.value)
    const current = functions[Number(/^SERVO(\d+)_FUNCTION$/.exec(write.paramId)?.[1])]
    if (current !== next) {
      changes.push({ paramId: write.paramId, current, next, reason: 'Output function' })
    }
  })
  PLANE_PRESET_DEFAULTS.forEach(({ paramId, value, reason }) => {
    const current = valueOf(parameters, paramId)
    // Only parameters this firmware has: a missing one is not invented.
    if (current !== undefined && Math.round(current) !== value) {
      changes.push({ paramId, current, next: value, reason })
    }
  })
  return { preset, changes, warnings: mixerPlan.warnings, feasible: true, mixerPlan }
}
