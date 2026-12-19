import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { ParameterState } from '@arduconfig/ardupilot-core'
import { StatusBadge, buttonStyle } from '@arduconfig/ui-kit'

import {
  MIXER_PRESETS,
  boardIdFromBoardVersion,
  boardOutputLayout,
  inferMixerSelection,
  mixerPlanWrites,
  planMixerPreset,
  type TwinThrust
} from '../view-models/mixer-presets'

export interface MixerPresetsViewProps {
  boardVersion?: number
  boardName?: string
  parameters: readonly ParameterState[]
  /** Stage the writes as drafts; the Output Mapping page applies them. */
  onStage: (writes: ReadonlyArray<{ paramId: string; value: string }>) => void
  /** Page mode: after staging, jump to Output Mapping to review and write. */
  onOpenMapping?: () => void
  /** Wizard mode: no jump; staged changes are written from this card. */
  wizard?: {
    stagedCount: number
    canApply: boolean
    isApplying: boolean
    onApply: () => void
    onDiscard: () => void
  }
}

const FUNCTION_RE = /^SERVO(\d+)_FUNCTION$/

const CHOICE_KEY = 'ardutoolbox.mixerPresetChoice'
function readStoredChoice(): { presetId: string; thrust: TwinThrust } | undefined {
  try {
    const raw = window.sessionStorage.getItem(CHOICE_KEY)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as { presetId?: string; thrust?: TwinThrust }
    if (!MIXER_PRESETS.some((p) => p.id === parsed.presetId)) return undefined
    return { presetId: parsed.presetId as string, thrust: parsed.thrust === 'plain' ? 'plain' : 'differential' }
  } catch {
    return undefined
  }
}
function writeStoredChoice(choice: { presetId: string; thrust: TwinThrust }): void {
  try {
    window.sessionStorage.setItem(CHOICE_KEY, JSON.stringify(choice))
  } catch {
    /* storage unavailable: the choice just won't outlive the card */
  }
}

export function MixerPresetsView(props: MixerPresetsViewProps): ReactElement {
  const { boardVersion, parameters, onStage, onOpenMapping, wizard } = props
  // The choice outlives this card: switching page and coming back must not reset
  // it to the first preset. What the vehicle's outputs already spell out wins
  // (that is what was written); otherwise the last pick this session.
  const [presetId, setPresetIdState] = useState<string>(() => readStoredChoice()?.presetId ?? MIXER_PRESETS[0].id)
  const [thrust, setThrustState] = useState<TwinThrust>(() => readStoredChoice()?.thrust ?? 'differential')
  const choiceTouched = useRef(false)
  const setPresetId = (id: string) => {
    choiceTouched.current = true
    setPresetIdState(id)
    writeStoredChoice({ presetId: id, thrust })
  }
  const setThrust = (value: TwinThrust) => {
    choiceTouched.current = true
    setThrustState(value)
    writeStoredChoice({ presetId, thrust: value })
  }

  const { outputCount, currentFunctions } = useMemo(() => {
    const functions: Record<number, number> = {}
    let count = 0
    for (const p of parameters) {
      const m = FUNCTION_RE.exec(p.id)
      if (!m) continue
      const ch = Number(m[1])
      count = Math.max(count, ch)
      if (p.value !== undefined) functions[ch] = Math.round(p.value)
    }
    return { outputCount: count, currentFunctions: functions }
  }, [parameters])

  // Once the parameters are in, open on the preset that was written.
  const inferred = useMemo(() => inferMixerSelection(currentFunctions), [currentFunctions])
  useEffect(() => {
    if (choiceTouched.current || !inferred) return
    setPresetIdState(inferred.presetId)
    setThrustState(inferred.thrust)
  }, [inferred])

  const layout = useMemo(() => boardOutputLayout(boardIdFromBoardVersion(boardVersion), outputCount), [boardVersion, outputCount])
  const preset = MIXER_PRESETS.find((p) => p.id === presetId) ?? MIXER_PRESETS[0]
  const plan = useMemo(() => planMixerPreset(preset, layout, currentFunctions, { thrust }), [preset, layout, currentFunctions, thrust])
  const connected = outputCount > 0

  return (
    <section className="bf-gui-box" data-testid="mixer-presets">
      <div className="bf-gui-box__titlebar">
        <strong>Mixer presets</strong>
        {layout.known ? <StatusBadge tone="success">{layout.boardName}</StatusBadge> : <StatusBadge tone="warning">Board timers unknown</StatusBadge>}
      </div>
      <div className="bf-gui-box__body" style={{ display: 'grid', gap: 12 }}>
        <p className="bf-note">
          Pick the airframe and the outputs are assigned for you. Motors go on a timer of their own, away from the servos, because every output on
          a timer shares one protocol and rate.
        </p>

        <div role="radiogroup" aria-label="Airframe type" style={{ display: 'grid', gap: 6 }}>
          {MIXER_PRESETS.map((p) => (
            <label key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'baseline', cursor: 'pointer' }}>
              <input type="radio" name="mixer-preset" checked={p.id === presetId} onChange={() => setPresetId(p.id)} data-testid={`mixer-preset-${p.id}`} />
              <span>
                <strong>{p.label}</strong> <span className="bf-note">{p.description}</span>
              </span>
            </label>
          ))}
        </div>

        <fieldset
          disabled={!preset.twin}
          aria-label="Twin motor thrust"
          data-testid="mixer-twin-thrust"
          style={{
            border: 0,
            borderTop: '1px solid var(--border, rgba(255,255,255,0.14))',
            margin: 0,
            padding: '12px 0 0',
            display: 'grid',
            gap: 6,
            opacity: preset.twin ? 1 : 0.5
          }}
        >
          <legend style={{ padding: '0 8px 0 0', fontWeight: 600 }}>
            Twin motor thrust{' '}
            {!preset.twin ? <span className="bf-note">(choose a twin motor preset to use this)</span> : null}
          </legend>
          <label style={{ display: 'flex', gap: 8, alignItems: 'baseline', cursor: preset.twin ? 'pointer' : 'not-allowed' }}>
            <input type="radio" name="mixer-thrust" checked={thrust === 'differential'} onChange={() => setThrust('differential')} data-testid="mixer-thrust-differential" />
            <span>
              <strong>Differential thrust</strong>{' '}
              <span className="bf-note">Throttle Left and Right: the rudder also steers with the motors (strength RUDD_DT_GAIN).</span>
            </span>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'baseline', cursor: preset.twin ? 'pointer' : 'not-allowed' }}>
            <input type="radio" name="mixer-thrust" checked={thrust === 'plain'} onChange={() => setThrust('plain')} data-testid="mixer-thrust-plain" />
            <span>
              <strong>Non-differential</strong>{' '}
              <span className="bf-note">Both motors are plain Throttle and always get the same value.</span>
            </span>
          </label>
        </fieldset>

        {!connected ? (
          <p className="bf-note">Connect a flight controller and let its parameters load to see where the outputs would go.</p>
        ) : plan.feasible ? (
          <>
            <table className="servo-mapping__table" data-testid="mixer-plan">
              <thead>
                <tr>
                  <th>Output</th>
                  <th>Function</th>
                  <th>Timer</th>
                  <th>Now</th>
                </tr>
              </thead>
              <tbody>
                {plan.assignments.map((a) => (
                  <tr key={a.channel}>
                    <td>S{a.channel}</td>
                    <td>
                      {a.label} <span className="bf-note">{a.role === 'motor' ? '(motor)' : '(servo)'}</span>
                    </td>
                    <td>{a.timer ?? '—'}</td>
                    <td>{currentFunctions[a.channel] === a.functionValue ? 'already set' : 'will change'}</td>
                  </tr>
                ))}
                {plan.cleared.map((ch) => (
                  <tr key={`clear-${ch}`}>
                    <td>S{ch}</td>
                    <td>Disabled</td>
                    <td>—</td>
                    <td>cleared (was a flight-control output)</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan.warnings.map((w) => (
              <p key={w} className="bf-note" role="note" style={{ color: 'var(--warning, #d9a400)' }}>
                {w}
              </p>
            ))}
          </>
        ) : (
          plan.warnings.map((w) => (
            <p key={w} className="bf-note" role="alert">
              {w}
            </p>
          ))
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            style={buttonStyle('primary')}
            disabled={!connected || !plan.feasible}
            data-testid="mixer-stage"
            onClick={() => {
              onStage(mixerPlanWrites(plan))
              onOpenMapping?.()
            }}
          >
            Stage preset
          </button>
          <span className="bf-note" style={{ alignSelf: 'center' }}>
            {wizard
              ? 'Staging fills in the output functions; nothing is written to the board until you write them below.'
              : 'Staging fills in the output functions on Output Mapping, where you review and apply. Nothing is written to the board yet.'}
          </span>
        </div>
        {wizard && wizard.stagedCount > 0 ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="mixer-wizard-apply">
            <StatusBadge tone="warning">{wizard.stagedCount} staged</StatusBadge>
            <button type="button" style={buttonStyle('primary')} disabled={!wizard.canApply || wizard.isApplying} onClick={wizard.onApply}>
              {wizard.isApplying ? 'Writing…' : 'Write to board'}
            </button>
            <button type="button" style={buttonStyle('secondary')} disabled={wizard.isApplying} onClick={wizard.onDiscard}>
              Discard
            </button>
          </div>
        ) : null}
      </div>
    </section>
  )
}
