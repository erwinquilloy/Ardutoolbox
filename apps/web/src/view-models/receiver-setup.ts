// The Receiver step's "Which receiver do you have?" card: from the receiver and
// the port it is wired to, the parameter values that make it work.
//
// Pure: it reads the live values and returns the writes. Nothing is staged or
// sent here; the card shows the plan and the operator applies it.
//
// Where the values come from (ArduPilot 4.7.3 source and the ArduPilot wiki):
//   - RC_PROTOCOLS bit = AP_RCProtocol::rcprotocol_t + 1 (protocol_enabled());
//     bit 0 = all.
//   - RCIN and FrSky ports set their own baud rate (AP_SerialManager::init,
//     AP_RCProtocol), so there is nothing to choose for them.
//   - Only one port may be RCIN: the first one wins ("duplicate RCIN not
//     permitted").
//   - FrSky SERIALn_OPTIONS by wiring: common-FPort-receivers and
//     common-connecting-sport-fport.
//   - ELRS MAVLink: SERIALn_BAUD 460, RSSI_TYPE 5 (expresslrs.org, MAVLink).
//   - mLRS: Rx Ser Baudrate is 57600 from the factory (mLRS docs, Parameters).

import { formatArducopterSerialProtocol } from '@arduconfig/param-metadata'

export type ReceiverKind = 'crsf' | 'mavlink' | 'fport' | 'sport' | 'sbus' | 'other'
export type ReceiverRadio = 'elrs' | 'crossfire' | 'mlrs'
/** How a FrSky single-wire signal (F.Port / S.Port) reaches the UART. */
export type FrskyWiring = 'tx' | 'rx' | 'inverter' | 'uninverted'
export type BoardFamily = 'f4' | 'f7h7' | undefined
/** A SERIALn number, or the board's own RC input pin (SBUS only). */
export type ReceiverPort = number | 'pin'

export interface ReceiverSetupChoice {
  kind: ReceiverKind
  radio?: ReceiverRadio
  wiring?: FrskyWiring
  /** The port the receiver (or, for S.Port, its telemetry wire) is on. */
  port?: ReceiverPort
  /** S.Port only: where the SBUS wire with the sticks goes. */
  sticksPort?: ReceiverPort
  /** SERIALn_BAUD value; mLRS only, where it has to match the receiver. */
  baud?: number
}

export interface ReceiverSetupRow {
  paramId: string
  from: number
  to: number
  /** What the new value means, in words. */
  text: string
  hint?: string
  /** RC_OPTIONS only: why each option changes, by bit. */
  reasons?: Readonly<Record<number, string>>
}

/** One line of the card's list: what a row changes, in words. */
export interface ReceiverSetupLine {
  sign?: '+' | '-'
  text: string
  hint?: string
}

export interface ReceiverSetupDisplayRow {
  paramId: string
  from: number
  to: number
  lines: ReceiverSetupLine[]
}

export interface ReceiverSetupPlan {
  rows: ReceiverSetupRow[]
  /** What still has to be picked before this can be applied. */
  missing?: string
  /** Things to do on the receiver or the wiring; no parameter for them. */
  notes: string[]
  /** What the operator should know before applying. */
  warnings: string[]
}

export type ParameterReader = (paramId: string) => number | undefined

export const SERIAL_PROTOCOL_NONE = -1
export const SERIAL_PROTOCOL_MAVLINK2 = 2
export const SERIAL_PROTOCOL_FRSKY_D = 3
export const SERIAL_PROTOCOL_FRSKY_SPORT = 4
export const SERIAL_PROTOCOL_SPORT_PASSTHROUGH = 10
export const SERIAL_PROTOCOL_RCIN = 23

const PROTOCOLS_ALL = 1 << 0
// Both: behind a board's own inverter the RC input pin sees "SBUS (non-inverted)".
const PROTOCOLS_SBUS = (1 << 3) | (1 << 4)
const PROTOCOLS_CRSF = 1 << 9
const PROTOCOLS_FPORT = (1 << 11) | (1 << 12)
const PROTOCOLS_MAVLINK_RADIO = 1 << 16

// RC_OPTIONS bit numbers.
const OPTION_IGNORE_RECEIVER = 0
const OPTION_IGNORE_OVERRIDES = 1
const OPTION_CRSF_PASSTHROUGH = 8
const OPTION_CRSF_SUPPRESS_MESSAGES = 9
const OPTION_MULTIPLE_RECEIVERS = 10
const OPTION_ELRS_420K = 13

/** AP_Frsky_Telem::init runs the first of these ports and nothing else. With
 *  one set, the passthrough data for F.Port and CRSF is never made. */
const FRSKY_TELEMETRY_PROTOCOLS = [SERIAL_PROTOCOL_FRSKY_D, SERIAL_PROTOCOL_FRSKY_SPORT, SERIAL_PROTOCOL_SPORT_PASSTHROUGH] as const

const RSSI_RECEIVER_PROTOCOL = 3
const RSSI_TELEMETRY_RADIO = 5

/** Bits 0-7 of SERIALn_OPTIONS are the wiring (inversion, half duplex, swap,
 *  pulls). The rest (DMA, FIFO, MAVLink forwarding) is the operator's own. */
const SERIAL_OPTIONS_WIRING_MASK = 0xff

const FRSKY_WIRING_OPTIONS: Record<FrskyWiring, { value: number; text: string }> = {
  tx: { value: 7, text: 'Inverted, one wire (half duplex)' },
  rx: { value: 15, text: 'Inverted, one wire (half duplex), RX and TX swapped' },
  inverter: { value: 160, text: 'Pull-ups for the external inverter' },
  uninverted: { value: 4, text: 'One wire (half duplex), not inverted' }
}

export const FRSKY_WIRING_LABELS: Record<FrskyWiring, string> = {
  tx: 'TX pin',
  rx: 'RX pin',
  inverter: 'Through an inverter',
  uninverted: 'Uninverted pad to TX'
}

/** SERIALn_BAUD values the mLRS receiver offers (Rx Ser Baudrate). */
export const MLRS_BAUDS = [57, 115, 230] as const
const ELRS_MAVLINK_BAUD = 460

/** F4 UARTs cannot invert or swap pins; F7 and H7 can. Read from the board name. */
export function boardFamilyFromName(name: string | undefined): BoardFamily {
  if (!name) {
    return undefined
  }
  if (/[FH]7/i.test(name)) {
    return 'f7h7'
  }
  return /F4/i.test(name) ? 'f4' : undefined
}

export function frskyWiringChoices(family: BoardFamily): FrskyWiring[] {
  if (family === 'f4') {
    return ['inverter', 'uninverted']
  }
  return family === 'f7h7' ? ['tx', 'rx'] : ['tx', 'rx', 'inverter', 'uninverted']
}

function serialPortsWithProtocol(read: ParameterReader, ports: readonly number[], protocols: readonly number[]): number[] {
  return ports.filter((port) => {
    const protocol = read(`SERIAL${port}_PROTOCOL`)
    return protocol !== undefined && protocols.includes(Math.round(protocol))
  })
}

/** The choice a kind starts with: the port already set up for it, and the
 *  answers that need no question on this board. */
export function defaultReceiverChoice(
  kind: ReceiverKind,
  read: ParameterReader,
  ports: readonly number[],
  family: BoardFamily,
  radio?: ReceiverRadio
): ReceiverSetupChoice {
  const usable = ports.filter((port) => port > 0)
  const rcin = serialPortsWithProtocol(read, usable, [SERIAL_PROTOCOL_RCIN])[0]
  const wiring = family === 'f7h7' ? 'tx' : family === 'f4' ? 'inverter' : undefined
  switch (kind) {
    case 'crsf':
      return { kind, radio: radio ?? 'elrs', port: rcin }
    case 'mavlink': {
      const chosen = radio ?? 'mlrs'
      const mavlink = serialPortsWithProtocol(read, usable, [1, SERIAL_PROTOCOL_MAVLINK2])
      // More than one MAVLink port: which one has the receiver is a guess.
      const port = mavlink.length === 1 ? mavlink[0] : undefined
      return { kind, radio: chosen, port, baud: chosen === 'mlrs' ? defaultMlrsBaud(read, port) : ELRS_MAVLINK_BAUD }
    }
    case 'fport':
      return { kind, wiring, port: rcin }
    case 'sport':
      return {
        kind,
        wiring,
        port: serialPortsWithProtocol(read, usable, [SERIAL_PROTOCOL_SPORT_PASSTHROUGH, SERIAL_PROTOCOL_FRSKY_SPORT])[0],
        sticksPort: rcin ?? 'pin'
      }
    case 'sbus':
      return { kind, port: rcin ?? 'pin' }
    default:
      return { kind }
  }
}

/** The port's own rate when it is one mLRS offers, else the mLRS factory rate. */
export function defaultMlrsBaud(read: ParameterReader, port: ReceiverPort | undefined): number {
  const current = typeof port === 'number' ? read(`SERIAL${port}_BAUD`) : undefined
  const isMavlink = typeof port === 'number' && [1, SERIAL_PROTOCOL_MAVLINK2].includes(Math.round(read(`SERIAL${port}_PROTOCOL`) ?? 0))
  return isMavlink && current !== undefined && (MLRS_BAUDS as readonly number[]).includes(current) ? current : MLRS_BAUDS[0]
}

const BAUD_TEXT: Record<number, string> = { 57: '57,600', 115: '115,200', 230: '230,400', 460: '460,800' }

export function planReceiverSetup(
  choice: ReceiverSetupChoice,
  read: ParameterReader,
  ports: readonly number[],
  portLabel: (port: number) => string = (port) => `SERIAL${port}`
): ReceiverSetupPlan {
  const plan: ReceiverSetupPlan = { rows: [], notes: [], warnings: [] }
  const { kind } = choice
  if (kind === 'other') {
    return plan
  }

  // A row only for a parameter this firmware has, and only when it changes.
  const row = (paramId: string, to: number, text: string, hint?: string): void => {
    const from = read(paramId)
    if (from !== undefined && Math.round(from) !== to) {
      plan.rows.push({ paramId, from: Math.round(from), to, text, hint })
    }
  }

  const frsky = kind === 'fport' || kind === 'sport'
  const needsPort = choice.port === undefined || (choice.port === 'pin' && kind !== 'sbus')
  if (needsPort) {
    plan.missing = 'Pick the port it is wired to.'
    return plan
  }
  if (kind === 'crsf' && !choice.radio) {
    plan.missing = 'Pick ELRS or Crossfire.'
    return plan
  }
  if (frsky && !choice.wiring) {
    plan.missing = 'Pick how the wire is connected.'
    return plan
  }
  if (kind === 'sport' && choice.sticksPort === choice.port) {
    plan.missing = 'S.Port and SBUS cannot share a port. Pick another one for the sticks.'
    return plan
  }

  const setPort = (port: ReceiverPort | undefined, protocol: number, text: string, wiringOptions: number, optionsText: string, baud?: number): void => {
    if (typeof port !== 'number') {
      return
    }
    const current = read(`SERIAL${port}_PROTOCOL`)
    const rounded = current === undefined ? undefined : Math.round(current)
    const baudChanges = baud !== undefined && Math.round(read(`SERIAL${port}_BAUD`) ?? baud) !== baud
    if (rounded === protocol && protocol === SERIAL_PROTOCOL_MAVLINK2 && baudChanges) {
      plan.warnings.push(`If you are connected through ${portLabel(port)}, its other end needs the new baud rate too.`)
    }
    if (rounded !== undefined && rounded !== protocol) {
      if (rounded === 1 || rounded === SERIAL_PROTOCOL_MAVLINK2) {
        plan.warnings.push(
          `${portLabel(port)} is a MAVLink port now. If you are connected through it, the connection is gone after the reboot.`
        )
      } else if (rounded > 0) {
        plan.warnings.push(`${portLabel(port)} is set to ${formatArducopterSerialProtocol(rounded)} now. Applying this replaces it.`)
      }
    }
    row(`SERIAL${port}_PROTOCOL`, protocol, text)
    if (baud !== undefined) {
      row(`SERIAL${port}_BAUD`, baud, `${BAUD_TEXT[baud] ?? baud * 1000} baud`)
    }
    const options = Math.round(read(`SERIAL${port}_OPTIONS`) ?? 0)
    row(`SERIAL${port}_OPTIONS`, (options & ~SERIAL_OPTIONS_WIRING_MASK) | wiringOptions, optionsText)
  }
  // The first port with a protocol wins, so the same one elsewhere has to go.
  const releaseOthers = (keep: ReceiverPort | undefined, protocols: readonly number[], text: string): void => {
    if (typeof keep !== 'number') {
      return
    }
    serialPortsWithProtocol(read, ports, protocols)
      .filter((port) => port !== keep)
      .forEach((port) => row(`SERIAL${port}_PROTOCOL`, SERIAL_PROTOCOL_NONE, 'None', text))
  }
  const onlyOneRcin = 'only one port can be the RC input'
  const blocksPassthrough = 'it would stop the passthrough telemetry here'

  const rcOptions = Math.round(read('RC_OPTIONS') ?? 0)
  // With "multiple receivers" on, another receiver may need its own protocol.
  const keepsOthers = ((rcOptions >> OPTION_MULTIPLE_RECEIVERS) & 1) !== 0
  const allowProtocol = (mask: number, name: string, only = `${name} only`): void => {
    const current = Math.round(read('RC_PROTOCOLS') ?? PROTOCOLS_ALL)
    if (keepsOthers) {
      if ((current & PROTOCOLS_ALL) === 0) {
        row('RC_PROTOCOLS', (current | mask) >>> 0, `${name} added`, 'the others stay: multiple receivers is on')
      }
      return
    }
    row('RC_PROTOCOLS', mask, only, (current & PROTOCOLS_ALL) !== 0 ? 'instead of All (auto-detect)' : undefined)
  }
  /** Turns options on and off by bit, each with its reason. */
  const changeOptions = (on: Record<number, string>, off: Record<number, string>): void => {
    const withOn = Object.keys(on).reduce((value, bit) => value | (1 << Number(bit)), rcOptions)
    const to = Object.keys(off).reduce((value, bit) => value & ~(1 << Number(bit)), withOn)
    if (read('RC_OPTIONS') !== undefined && to !== rcOptions) {
      plan.rows.push({ paramId: 'RC_OPTIONS', from: rcOptions, to, text: '', reasons: { ...on, ...off } })
    }
  }
  const useReceiver = { [OPTION_IGNORE_RECEIVER]: 'the receiver would do nothing' }

  switch (kind) {
    case 'crsf': {
      setPort(choice.port, SERIAL_PROTOCOL_RCIN, 'RC input (RCIN)', 0, 'None', undefined)
      releaseOthers(choice.port, [SERIAL_PROTOCOL_RCIN], onlyOneRcin)
      releaseOthers(choice.port, FRSKY_TELEMETRY_PROTOCOLS, blocksPassthrough)
      allowProtocol(PROTOCOLS_CRSF, 'CRSF')
      const telemetry = { [OPTION_CRSF_PASSTHROUGH]: 'for OmniDeck and Yaapu' }
      if (choice.radio === 'crossfire') {
        changeOptions(telemetry, { ...useReceiver, [OPTION_ELRS_420K]: 'Crossfire uses 416k' })
      } else {
        changeOptions(
          {
            ...telemetry,
            [OPTION_CRSF_SUPPRESS_MESSAGES]: 'no message at every rate change',
            [OPTION_ELRS_420K]: 'the speed ELRS receivers use'
          },
          useReceiver
        )
      }
      row('RSSI_TYPE', RSSI_RECEIVER_PROTOCOL, 'From the receiver')
      plan.notes.push('Baud rate: automatic, nothing to set.')
      plan.notes.push('Two wires, crossed: receiver TX to the RX pin, receiver RX to the TX pin. Best on a UART with DMA.')
      break
    }
    case 'mavlink': {
      const elrs = choice.radio === 'elrs'
      const baud = elrs ? ELRS_MAVLINK_BAUD : choice.baud ?? defaultMlrsBaud(read, choice.port)
      setPort(choice.port, SERIAL_PROTOCOL_MAVLINK2, 'MAVLink 2', 0, 'None', baud)
      const protocols = read('RC_PROTOCOLS')
      const current = Math.round(protocols ?? PROTOCOLS_ALL)
      if (!elrs && (current & (PROTOCOLS_ALL | PROTOCOLS_MAVLINK_RADIO)) === 0) {
        row('RC_PROTOCOLS', (current | PROTOCOLS_MAVLINK_RADIO) >>> 0, 'MAVLink Radio added', 'the sticks come in over MAVLink')
      }
      changeOptions({}, { ...useReceiver, [OPTION_IGNORE_OVERRIDES]: 'the sticks may come in as overrides' })
      row('RSSI_TYPE', RSSI_TELEMETRY_RADIO, 'From the telemetry radio')
      plan.notes.push(
        elrs
          ? 'ELRS 3.5 or later on both ends, with Link Mode set to MAVLink on the radio.'
          : 'On the mLRS receiver: Rx Ser Link Mode = mavlink or mavlinkX, and Rx Snd RcChannel = rc channels (rc override on a board with 1 MB of flash).'
      )
      break
    }
    case 'fport':
    case 'sport': {
      const wiring = FRSKY_WIRING_OPTIONS[choice.wiring as FrskyWiring]
      if (kind === 'fport') {
        setPort(choice.port, SERIAL_PROTOCOL_RCIN, 'RC input (RCIN)', wiring.value, wiring.text)
        releaseOthers(choice.port, [SERIAL_PROTOCOL_RCIN], onlyOneRcin)
        releaseOthers(choice.port, FRSKY_TELEMETRY_PROTOCOLS, blocksPassthrough)
        allowProtocol(PROTOCOLS_FPORT, 'F.Port and F.Port 2')
        changeOptions({}, useReceiver)
        row('RSSI_TYPE', RSSI_RECEIVER_PROTOCOL, 'From the receiver')
        plan.notes.push('Baud rate: automatic, nothing to set.')
        plan.notes.push('One wire carries the sticks and the passthrough telemetry.')
      } else {
        setPort(choice.port, SERIAL_PROTOCOL_SPORT_PASSTHROUGH, 'FrSky S.Port passthrough', wiring.value, wiring.text)
        releaseOthers(choice.port, FRSKY_TELEMETRY_PROTOCOLS, 'only one port can be FrSky telemetry')
        setPort(choice.sticksPort, SERIAL_PROTOCOL_RCIN, 'RC input (RCIN) for SBUS', 0, 'None')
        releaseOthers(choice.sticksPort, [SERIAL_PROTOCOL_RCIN], onlyOneRcin)
        allowProtocol(PROTOCOLS_SBUS, 'SBUS', 'SBUS only, inverted or not')
        changeOptions({}, useReceiver)
        plan.notes.push('Baud rate: 57,600 and automatic, nothing to set.')
        plan.notes.push('S.Port is telemetry only. The sticks come in on the SBUS wire.')
      }
      break
    }
    case 'sbus': {
      setPort(choice.port, SERIAL_PROTOCOL_RCIN, 'RC input (RCIN)', 0, 'None')
      releaseOthers(choice.port, [SERIAL_PROTOCOL_RCIN], onlyOneRcin)
      allowProtocol(PROTOCOLS_SBUS, 'SBUS', 'SBUS only, inverted or not')
      changeOptions({}, useReceiver)
      plan.notes.push('Baud rate: automatic, nothing to set.')
      plan.notes.push('F4 boards need an inverter for SBUS: use the pad marked SBUS. SBUS carries no telemetry.')
      break
    }
  }
  return plan
}

/** The plan as parameter edits, with the operator's own changes on top. */
export function receiverSetupValues(plan: ReceiverSetupPlan, overrides: Record<string, string>): Record<string, string> {
  return { ...Object.fromEntries(plan.rows.map((entry) => [entry.paramId, String(entry.to)])), ...overrides }
}

/** The rows as the card lists them: the plan's, with the options the operator
 *  changed by hand named as theirs. `labels` gives a bitmask parameter's names. */
export function receiverSetupDisplayRows(
  plan: ReceiverSetupPlan,
  edited: Readonly<Record<string, string>>,
  read: ParameterReader,
  labels: (paramId: string) => Readonly<Record<number, string>>
): ReceiverSetupDisplayRow[] {
  const own = 'your choice'
  const bits = Array.from({ length: 31 }, (_, bit) => bit)
  const describe = (paramId: string, from: number, to: number, row?: ReceiverSetupRow): ReceiverSetupLine[] => {
    const names = labels(paramId)
    const nameOf = (bit: number): string => names[bit] ?? `Bit ${bit}`
    if (paramId === 'RC_OPTIONS') {
      return bits
        .filter((bit) => (((from ^ to) >> bit) & 1) === 1)
        .map((bit) => {
          const on = ((to >> bit) & 1) === 1
          const planned = row !== undefined && ((row.to >> bit) & 1) === ((to >> bit) & 1)
          return { sign: on ? '+' : '-', text: on ? nameOf(bit) : `${nameOf(bit)} off`, hint: planned ? row.reasons?.[bit] : own }
        })
    }
    if (row !== undefined && row.to === to) {
      return [{ text: row.text, hint: row.hint }]
    }
    return [{ text: bits.filter((bit) => ((to >> bit) & 1) === 1).map(nameOf).join(', ') || 'None', hint: own }]
  }
  const planned = plan.rows.map((row) => ({ row, paramId: row.paramId, from: row.from }))
  const extra = Object.keys(edited)
    .filter((paramId) => !plan.rows.some((row) => row.paramId === paramId))
    .map((paramId) => ({ row: undefined, paramId, from: Math.round(read(paramId) ?? 0) }))
  return [...planned, ...extra]
    .map(({ row, paramId, from }) => ({ row, paramId, from, to: Number(edited[paramId]) }))
    .filter((entry) => Number.isFinite(entry.to) && entry.to !== entry.from)
    .map(({ row, paramId, from, to }) => ({ paramId, from, to, lines: describe(paramId, from, to, row) }))
}

/** What the live values say is set up now, or undefined when they fit no kind. */
export function detectReceiverChoice(
  read: ParameterReader,
  ports: readonly number[],
  family: BoardFamily
): ReceiverSetupChoice | undefined {
  const protocols = Math.round(read('RC_PROTOCOLS') ?? PROTOCOLS_ALL)
  const options = Math.round(read('RC_OPTIONS') ?? 0)
  const usable = ports.filter((port) => port > 0)
  const rcin = serialPortsWithProtocol(read, usable, [SERIAL_PROTOCOL_RCIN])[0]
  if (rcin !== undefined && protocols === PROTOCOLS_CRSF) {
    return { kind: 'crsf', radio: ((options >> OPTION_ELRS_420K) & 1) !== 0 ? 'elrs' : undefined, port: rcin }
  }
  const only = (mask: number): boolean => protocols !== 0 && (protocols & ~mask) === 0
  const wiringOf = (port: number): FrskyWiring | undefined => {
    const wiringBits = Math.round(read(`SERIAL${port}_OPTIONS`) ?? 0) & SERIAL_OPTIONS_WIRING_MASK
    return frskyWiringChoices(family).find((entry) => FRSKY_WIRING_OPTIONS[entry].value === wiringBits)
  }
  if (rcin !== undefined && only(PROTOCOLS_FPORT)) {
    return { kind: 'fport', wiring: wiringOf(rcin), port: rcin }
  }
  if (only(PROTOCOLS_SBUS)) {
    const sport = serialPortsWithProtocol(read, usable, [SERIAL_PROTOCOL_SPORT_PASSTHROUGH])[0]
    return sport === undefined
      ? { kind: 'sbus', port: rcin ?? 'pin' }
      : { kind: 'sport', wiring: wiringOf(sport), port: sport, sticksPort: rcin ?? 'pin' }
  }
  return undefined
}
