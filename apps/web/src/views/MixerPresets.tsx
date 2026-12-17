import { useMemo, useState, type ReactElement } from 'react'
import type { ParameterState } from '@arduconfig/ardupilot-core'
import { StatusBadge, buttonStyle } from '@arduconfig/ui-kit'

import {
  MIXER_PRESETS,
  boardIdFromBoardVersion,
  boardOutputLayout,
  mixerPlanWrites,
  planMixerPreset
} from '../view-models/mixer-presets'

export interface MixerPresetsViewProps {
  boardVersion?: number
  boardName?: string
  parameters: readonly ParameterState[]
  /** Stage the writes as drafts; the Output Mapping page applies them. */
  onStage: (writes: ReadonlyArray<{ paramId: string; value: string }>) => void
  onOpenMapping: () => void
}

const FUNCTION_RE = /^SERVO(\d+)_FUNCTION$/

export function MixerPresetsView(props: MixerPresetsViewProps): ReactElement {
  const { boardVersion, parameters, onStage, onOpenMapping } = props
  const [presetId, setPresetId] = useState<string>(MIXER_PRESETS[0].id)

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

  const layout = useMemo(() => boardOutputLayout(boardIdFromBoardVersion(boardVersion), outputCount), [boardVersion, outputCount])
  const preset = MIXER_PRESETS.find((p) => p.id === presetId) ?? MIXER_PRESETS[0]
  const plan = useMemo(() => planMixerPreset(preset, layout, currentFunctions), [preset, layout, currentFunctions])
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
              onOpenMapping()
            }}
          >
            Stage preset
          </button>
          <span className="bf-note" style={{ alignSelf: 'center' }}>
            Staging fills in the output functions on Output Mapping, where you review and apply. Nothing is written to the board yet.
          </span>
        </div>
      </div>
    </section>
  )
}
