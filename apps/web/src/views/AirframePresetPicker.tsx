// Wizard ▸ Airframe (Plane): pick the airframe, see exactly what it changes, write it.
// The plan comes from view-models/airframe-presets.ts; this view only shows it.
import { useMemo, useState, type ReactElement } from 'react'
import type { ParameterState } from '@arduconfig/ardupilot-core'
import { buttonStyle } from '@arduconfig/ui-kit'

import {
  KEEP_CURRENT_PRESET_ID,
  PLANE_AIRFRAME_PRESETS,
  boardLooksConfigured,
  describeChange,
  planAirframePreset,
  type AirframePresetChange
} from '../view-models/airframe-presets'
import type { TwinThrust } from '../view-models/mixer-presets'

export interface AirframePresetPickerProps {
  parameters: readonly ParameterState[]
  boardVersion: number | undefined
  /** Connected, synced and disarmed. */
  canWrite: boolean
  /** Writes the changes; resolves when every one is written. */
  onWrite: (changes: AirframePresetChange[]) => Promise<void>
}

export function AirframePresetPicker({ parameters, boardVersion, canWrite, onWrite }: AirframePresetPickerProps): ReactElement {
  const configured = useMemo(() => boardLooksConfigured(parameters), [parameters])
  // A board that already has outputs assigned starts on Keep current.
  const [presetId, setPresetId] = useState<string | undefined>(configured ? KEEP_CURRENT_PRESET_ID : undefined)
  const [thrust, setThrust] = useState<TwinThrust>('differential')
  const [overwriteOk, setOverwriteOk] = useState(false)
  const [writing, setWriting] = useState(false)
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; text: string }>()

  const plan = useMemo(
    () => (presetId ? planAirframePreset(presetId, parameters, boardVersion, thrust) : undefined),
    [presetId, parameters, boardVersion, thrust]
  )
  const isKeep = presetId === KEEP_CURRENT_PRESET_ID
  const isTwin = presetId === 'wing-twin' || presetId === 'plane-twin'
  const needsOverwriteOk = configured && !isKeep
  const canApply =
    plan !== undefined && plan.feasible && plan.changes.length > 0 && canWrite && !writing && (!needsOverwriteOk || overwriteOk)

  const apply = async (): Promise<void> => {
    if (!plan || !canApply) return
    setWriting(true)
    setResult(undefined)
    try {
      await onWrite(plan.changes)
      setResult({ tone: 'success', text: `${plan.preset.label}: ${plan.changes.length} setting${plan.changes.length === 1 ? '' : 's'} written.` })
      setOverwriteOk(false)
    } catch (error) {
      setResult({ tone: 'danger', text: error instanceof Error ? error.message : 'Writing the preset failed.' })
    } finally {
      setWriting(false)
    }
  }

  return (
    <div className="setup-wizard__task-card airframe-presets" data-testid="airframe-presets">
      <div className="setup-wizard__task-header">
        <div>
          <strong>What are you setting up?</strong>
          <p>
            Pick the closest match. It places the motor and control surfaces on the outputs and turns on the throttle
            failsafe. You see every change before it is written, and can change anything later.
          </p>
        </div>
      </div>

      <div className="airframe-presets__grid" role="radiogroup" aria-label="Airframe">
        {PLANE_AIRFRAME_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-checked={preset.id === presetId}
            className={`airframe-presets__card${preset.id === presetId ? ' is-selected' : ''}`}
            data-testid={`airframe-preset-${preset.id}`}
            onClick={() => {
              setPresetId(preset.id)
              setOverwriteOk(false)
              setResult(undefined)
            }}
          >
            <strong>{preset.label}</strong>
            <small>{preset.description}</small>
          </button>
        ))}
      </div>

      {isTwin ? (
        <div className="airframe-presets__thrust" role="radiogroup" aria-label="Twin motor thrust">
          <label>
            <input type="radio" name="airframe-thrust" checked={thrust === 'differential'} onChange={() => setThrust('differential')} />
            Differential thrust (motors help steer)
          </label>
          <label>
            <input type="radio" name="airframe-thrust" checked={thrust === 'plain'} onChange={() => setThrust('plain')} />
            Same throttle on both motors
          </label>
        </div>
      ) : null}

      {plan && !isKeep ? (
        <div className="airframe-presets__plan" data-testid="airframe-preset-plan">
          {plan.changes.length > 0 ? (
            <>
              <strong>This will set:</strong>
              <ul>
                {plan.changes.map((change) => (
                  <li key={change.paramId}>{describeChange(change)}</li>
                ))}
              </ul>
            </>
          ) : plan.feasible ? (
            <p>Already set up like this. Nothing to change.</p>
          ) : null}
          {plan.warnings.map((warning) => (
            <p key={warning} className="airframe-presets__warning" role="note">
              {warning}
            </p>
          ))}
        </div>
      ) : null}

      {isKeep ? <p className="bf-note">Nothing changes. Set the outputs and failsafe by hand in their steps.</p> : null}

      {needsOverwriteOk && plan && plan.changes.length > 0 ? (
        <label className="airframe-presets__overwrite" data-testid="airframe-preset-overwrite">
          <input type="checkbox" checked={overwriteOk} onChange={(event) => setOverwriteOk(event.target.checked)} />
          This board already has outputs assigned. Replace them with the list above.
        </label>
      ) : null}

      {!isKeep ? (
        <div className="button-row">
          <button
            type="button"
            style={buttonStyle(canApply ? 'primary' : 'secondary')}
            data-testid="airframe-preset-apply"
            disabled={!canApply}
            title={!canWrite ? 'Connect, let the parameters load, and keep the vehicle disarmed.' : undefined}
            onClick={() => void apply()}
          >
            {writing ? 'Writing…' : 'Write to board'}
          </button>
        </div>
      ) : null}

      {result ? (
        <p className={`airframe-presets__result airframe-presets__result--${result.tone}`} role="status">
          {result.text}
        </p>
      ) : null}
    </div>
  )
}
