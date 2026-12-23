// Receiver step body: "Which receiver do you have?". The operator picks the
// receiver and its port; the card shows every parameter that changes, old value
// and new, and writes them in one go. Nothing is sent before Apply.

import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { deriveParameterDraftEntries } from '@arduconfig/ardupilot-core'
import type { ConfiguratorSnapshot, ParameterDraftEntry } from '@arduconfig/ardupilot-core'
import { BOARD_NAMES_BY_ID } from '@arduconfig/firmware-flash'
import { buttonStyle } from '@arduconfig/ui-kit'

import type { SerialPortViewModel } from '../serial-port-helpers'
import { draftNeedsReboot } from '../view-models/draft-reboot'
import { boardIdFromBoardVersion } from '../view-models/mixer-presets'
import {
  FRSKY_WIRING_LABELS,
  MLRS_BAUDS,
  boardFamilyFromName,
  defaultMlrsBaud,
  defaultReceiverChoice,
  detectReceiverChoice,
  frskyWiringChoices,
  planReceiverSetup,
  receiverSetupDisplayRows,
  receiverSetupValues
} from '../view-models/receiver-setup'
import type { ReceiverKind, ReceiverPort, ReceiverRadio, ReceiverSetupChoice } from '../view-models/receiver-setup'
import { ScopedBitmaskField } from '../views/ScopedField'

export interface ReceiverSetupCardProps {
  snapshot: ConfiguratorSnapshot
  serialPorts: readonly SerialPortViewModel[]
  canApplyDraftParameters: boolean
  busyAction: string | undefined
  /** The app asks for the reboot itself; the card only says why. */
  rebootPending: boolean
  onApply: (drafts: readonly ParameterDraftEntry[]) => Promise<void>
}

export const RECEIVER_SETUP_BUSY_KEY = 'receiver-setup:apply'

const KINDS: { kind: ReceiverKind; label: string; hint: string }[] = [
  { kind: 'crsf', label: 'CRSF', hint: 'ELRS, Crossfire' },
  { kind: 'mavlink', label: 'MAVLink', hint: 'mLRS, ELRS MAVLink' },
  { kind: 'fport', label: 'F.Port', hint: 'FrSky, one wire' },
  { kind: 'sport', label: 'S.Port', hint: 'FrSky, with SBUS' },
  { kind: 'sbus', label: 'SBUS', hint: 'sticks only' },
  { kind: 'other', label: 'Other', hint: 'set it yourself' }
]

const RADIOS: Partial<Record<ReceiverKind, { radio: ReceiverRadio; label: string }[]>> = {
  crsf: [
    { radio: 'elrs', label: 'ELRS' },
    { radio: 'crossfire', label: 'Crossfire' }
  ],
  mavlink: [
    { radio: 'mlrs', label: 'mLRS' },
    { radio: 'elrs', label: 'ELRS' }
  ]
}

function portName(port: SerialPortViewModel): string {
  const hardware = port.hardwarePort ?? port.boardConnectorLabel
  return `SERIAL${port.portNumber}${hardware ? ` (${hardware})` : ''}`
}

export function ReceiverSetupCard({
  snapshot,
  serialPorts,
  canApplyDraftParameters,
  busyAction,
  rebootPending,
  onApply
}: ReceiverSetupCardProps): ReactElement | null {
  const values = useMemo(() => new Map(snapshot.parameters.map((parameter) => [parameter.id, parameter.value])), [snapshot.parameters])
  const read = (paramId: string): number | undefined => values.get(paramId)
  // A receiver is never on USB, which some boards also list as a second SERIAL port (OTG2).
  const usablePorts = serialPorts.filter(
    (port) => port.portNumber > 0 && port.protocolParameter !== undefined && !/OTG|USB/i.test(port.hardwarePort ?? '')
  )
  const portNumbers = usablePorts.map((port) => port.portNumber)
  const family = boardFamilyFromName(BOARD_NAMES_BY_ID[boardIdFromBoardVersion(snapshot.hardware.board?.boardVersion) ?? -1])

  // What is set up now is shown as picked; it is a reading, not a change.
  const [picked, setPicked] = useState<ReceiverSetupChoice | undefined>(undefined)
  const [cleared, setCleared] = useState(false)
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const [showAll, setShowAll] = useState(false)
  const choice = picked ?? (cleared ? undefined : detectReceiverChoice(read, portNumbers, family))

  if (!values.has('RC_PROTOCOLS') && usablePorts.length === 0) {
    return null
  }

  const choose = (next: ReceiverSetupChoice): void => {
    setPicked(next)
    setOverrides({})
  }
  const pickRadio = (radio: ReceiverRadio): void => {
    if (!choice) {
      return
    }
    choose(
      choice.kind === 'mavlink'
        ? { ...choice, radio, baud: radio === 'mlrs' ? defaultMlrsBaud(read, choice.port) : undefined }
        : { ...choice, radio }
    )
  }
  const pickPort = (value: string, key: 'port' | 'sticksPort'): void => {
    if (!choice) {
      return
    }
    const port: ReceiverPort | undefined = value === '' ? undefined : value === 'pin' ? 'pin' : Number(value)
    const next = { ...choice, [key]: port }
    choose(choice.kind === 'mavlink' && choice.radio === 'mlrs' ? { ...next, baud: defaultMlrsBaud(read, port) } : next)
  }

  const labelOf = (port: number): string => {
    const found = usablePorts.find((entry) => entry.portNumber === port)
    return found ? portName(found) : `SERIAL${port}`
  }
  const plan = choice ? planReceiverSetup(choice, read, portNumbers, labelOf) : undefined
  const edited = plan ? receiverSetupValues(plan, overrides) : {}
  const drafts = deriveParameterDraftEntries(snapshot.parameters, edited)
  const staged = drafts.filter((entry) => entry.status === 'staged')
  const invalid = drafts.filter((entry) => entry.status === 'invalid')
  const bitLabels = (paramId: string): Record<number, string> =>
    Object.fromEntries(
      (snapshot.parameters.find((parameter) => parameter.id === paramId)?.definition?.options ?? []).map((option) => [option.value, option.label])
    )
  const rows = plan ? receiverSetupDisplayRows(plan, edited, read, bitLabels) : []
  const needsReboot = staged.some((entry) => draftNeedsReboot(entry, undefined))
  const draftById = new Map(drafts.map((entry) => [entry.id, entry]))
  const applying = busyAction === RECEIVER_SETUP_BUSY_KEY
  const allSet = choice !== undefined && choice.kind !== 'other' && plan?.missing === undefined && staged.length === 0 && invalid.length === 0

  const portSelect = (key: 'port' | 'sticksPort', label: string, withPin: boolean): ReactElement => (
    <label className="receiver-setup__field">
      <span>{label}</span>
      <select
        value={choice?.[key] === undefined ? '' : String(choice[key])}
        data-testid={`receiver-setup-${key === 'port' ? 'port' : 'sticks-port'}`}
        onChange={(event) => pickPort(event.target.value, key)}
      >
        <option value="">Pick a port…</option>
        {withPin ? <option value="pin">RC input pin (RCIN / SBUS pad)</option> : null}
        {usablePorts.map((port) => (
          <option key={port.portNumber} value={port.portNumber}>
            {portName(port)}: {port.protocolLabel}
          </option>
        ))}
      </select>
    </label>
  )

  const allFields = ['RC_PROTOCOLS', 'RC_OPTIONS', ...(typeof choice?.port === 'number' ? [`SERIAL${choice.port}_OPTIONS`] : [])]
    .map((paramId) => snapshot.parameters.find((parameter) => parameter.id === paramId))
    .filter((parameter) => parameter !== undefined)

  return (
    <section className="receiver-setup" data-testid="receiver-setup-card">
      <div className="receiver-setup__top">
        <strong>Which receiver do you have?</strong>
        <p>Sets the port, the signal the flight controller listens for, and the options that suit the receiver.</p>
      </div>
      <div className="receiver-setup__kinds" role="group" aria-label="Receiver type">
        {KINDS.map((entry) => (
          <button
            key={entry.kind}
            type="button"
            className={`receiver-setup__kind${choice?.kind === entry.kind ? ' is-set' : ''}`}
            aria-pressed={choice?.kind === entry.kind}
            data-testid={`receiver-setup-kind-${entry.kind}`}
            onClick={() => choose(defaultReceiverChoice(entry.kind, read, portNumbers, family))}
          >
            <span>{entry.label}</span>
            <small>{entry.hint}</small>
          </button>
        ))}
      </div>

      {choice && choice.kind !== 'other' ? (
        <div className="receiver-setup__fields">
          {RADIOS[choice.kind] ? (
            <div className="receiver-setup__field">
              <span>Radio system</span>
              <div className="receiver-setup__segments">
                {RADIOS[choice.kind]?.map((entry) => (
                  <button
                    key={entry.radio}
                    type="button"
                    className={choice.radio === entry.radio ? 'is-set' : ''}
                    aria-pressed={choice.radio === entry.radio}
                    data-testid={`receiver-setup-radio-${entry.radio}`}
                    onClick={() => pickRadio(entry.radio)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {portSelect('port', choice.kind === 'sport' ? 'S.Port wire on' : 'Wired to', choice.kind === 'sbus')}
          {choice.kind === 'sport' ? portSelect('sticksPort', 'SBUS wire (sticks) on', true) : null}
          {choice.kind === 'fport' || choice.kind === 'sport' ? (
            <div className="receiver-setup__field">
              <span>Connected to</span>
              <div className="receiver-setup__segments">
                {frskyWiringChoices(family).map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    className={choice.wiring === entry ? 'is-set' : ''}
                    aria-pressed={choice.wiring === entry}
                    data-testid={`receiver-setup-wiring-${entry}`}
                    onClick={() => choose({ ...choice, wiring: entry })}
                  >
                    {FRSKY_WIRING_LABELS[entry]}
                    {family === undefined ? <small>{entry === 'tx' || entry === 'rx' ? ' F7 / H7' : ' F4'}</small> : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {choice.kind === 'mavlink' && choice.radio === 'mlrs' ? (
            <label className="receiver-setup__field">
              <span>Baud, as Rx Ser Baudrate</span>
              <select
                value={String(choice.baud ?? MLRS_BAUDS[0])}
                data-testid="receiver-setup-baud"
                onChange={(event) => choose({ ...choice, baud: Number(event.target.value) })}
              >
                <option value="57">57,600 (mLRS default)</option>
                <option value="115">115,200</option>
                <option value="230">230,400</option>
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      {plan?.missing ? (
        <p className="receiver-setup__missing" data-testid="receiver-setup-missing">
          {plan.missing}
        </p>
      ) : null}

      {rows.length > 0 ? (
        <div className="receiver-setup__rows" data-testid="receiver-setup-rows">
          {rows.map((entry) => (
            <div className="receiver-setup__row" key={entry.paramId} data-testid={`receiver-setup-row-${entry.paramId}`}>
              <code>{entry.paramId}</code>
              <span className="receiver-setup__value">
                {entry.from} <span aria-hidden="true">→</span> <b>{entry.to}</b>
              </span>
              <div className="receiver-setup__change">
                {entry.lines.map((line) => (
                  <span key={line.text}>
                    {line.sign ? <i aria-hidden="true">{line.sign === '+' ? '+' : '−'} </i> : null}
                    {line.text} {line.hint ? <small>{line.hint}</small> : null}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {allSet ? (
        <p className="receiver-setup__all-set" data-testid="receiver-setup-all-set">
          {rebootPending ? '✓ Set up for this receiver. Reboot to use it.' : '✓ The flight controller is already set up for this receiver.'}
        </p>
      ) : null}
      {choice?.kind === 'other' ? (
        <p className="receiver-setup__note">
          Nothing is changed for you. Set the port in Ports, and the protocol and options here under Show all options.
        </p>
      ) : null}
      {plan && !plan.missing && (plan.notes.length > 0 || plan.warnings.length > 0) ? (
        <ul className="receiver-setup__notes">
          {plan.warnings.map((text) => (
            <li key={text} className="is-warning">
              {text}
            </li>
          ))}
          {plan.notes.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : null}

      {showAll ? (
        <div className="receiver-setup__all" data-testid="receiver-setup-all">
          {allFields.map((parameter) => (
            <ScopedBitmaskField
              key={parameter.id}
              parameter={parameter}
              liveValue={parameter.value}
              editedValues={edited}
              draftStatusById={draftById}
              onChange={(paramId, value) => {
                // An option ticked before a receiver is picked is a choice of its own.
                if (!choice) {
                  setPicked({ kind: 'other' })
                }
                setOverrides((existing) => ({ ...existing, [paramId]: value }))
              }}
            />
          ))}
        </div>
      ) : null}

      <div className="receiver-setup__foot">
        {staged.length > 0 || invalid.length > 0 || plan?.missing !== undefined ? (
          <>
            <button
              type="button"
              style={buttonStyle('primary')}
              data-testid="receiver-setup-apply"
              disabled={!canApplyDraftParameters || busyAction !== undefined || plan?.missing !== undefined || staged.length === 0 || invalid.length > 0}
              onClick={() => {
                void onApply(drafts).then(() => setOverrides({}))
              }}
            >
              {applying ? 'Applying…' : staged.length > 0 ? `Apply receiver settings (${staged.length})` : 'Apply receiver settings'}
            </button>
            {staged.length > 0 ? (
              <button
                type="button"
                style={buttonStyle('secondary')}
                data-testid="receiver-setup-keep"
                disabled={busyAction !== undefined}
                onClick={() => {
                  setPicked(undefined)
                  setCleared(true)
                  setOverrides({})
                }}
              >
                Keep as it is
              </button>
            ) : null}
            {needsReboot ? <span className="receiver-setup__reboot-note">Needs a reboot after applying.</span> : null}
          </>
        ) : null}
        {allFields.length > 0 ? (
          <button type="button" className="receiver-setup__toggle" aria-expanded={showAll} data-testid="receiver-setup-show-all" onClick={() => setShowAll(!showAll)}>
            {showAll ? '▾ Hide all options' : '▸ Show all options'}
          </button>
        ) : null}
      </div>
    </section>
  )
}
