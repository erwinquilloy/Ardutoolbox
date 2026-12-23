import { describe, expect, it } from 'vitest'
import { deriveParameterDraftEntries } from '@arduconfig/ardupilot-core'
import { arducopterMetadata, arduplaneMetadata } from '@arduconfig/param-metadata'

import {
  boardFamilyFromName,
  defaultReceiverChoice,
  detectReceiverChoice,
  frskyWiringChoices,
  planReceiverSetup,
  receiverSetupDisplayRows,
  receiverSetupValues
} from './receiver-setup'
import type { ReceiverSetupChoice } from './receiver-setup'

// A fresh board: telemetry on 1 and 2, GPS on 3, the rest free.
const FRESH: Record<string, number> = {
  RC_PROTOCOLS: 1,
  RC_OPTIONS: 32,
  RSSI_TYPE: 0,
  ...Object.fromEntries(
    [2, 2, 5, -1, -1].flatMap((protocol, index) => [
      [`SERIAL${index + 1}_PROTOCOL`, protocol],
      [`SERIAL${index + 1}_BAUD`, 57],
      [`SERIAL${index + 1}_OPTIONS`, 0]
    ])
  )
}
const PORTS = [0, 1, 2, 3, 4, 5]
const reader = (values: Record<string, number>) => (id: string) => values[id]
const planOf = (choice: ReceiverSetupChoice, values: Record<string, number> = {}) =>
  planReceiverSetup(choice, reader({ ...FRESH, ...values }), PORTS)
const writes = (choice: ReceiverSetupChoice, values: Record<string, number> = {}) =>
  Object.fromEntries(planOf(choice, values).rows.map((row) => [row.paramId, row.to]))

describe('planReceiverSetup', () => {
  it('sets an ELRS receiver up over CRSF', () => {
    expect(writes({ kind: 'crsf', radio: 'elrs', port: 4 })).toEqual({
      SERIAL4_PROTOCOL: 23,
      RC_PROTOCOLS: 512,
      RC_OPTIONS: 32 + 256 + 512 + 8192,
      RSSI_TYPE: 3
    })
  })

  it('turns the ELRS baud off again for Crossfire', () => {
    expect(writes({ kind: 'crsf', radio: 'crossfire', port: 4 }, { RC_OPTIONS: 8192 + 32 })).toMatchObject({ RC_OPTIONS: 32 + 256 })
  })

  it('never leaves two RC input ports', () => {
    expect(writes({ kind: 'crsf', radio: 'elrs', port: 4 }, { SERIAL5_PROTOCOL: 23 })).toMatchObject({ SERIAL4_PROTOCOL: 23, SERIAL5_PROTOCOL: -1 })
  })

  it('keeps the other protocols when multiple receivers is on', () => {
    expect(writes({ kind: 'crsf', radio: 'elrs', port: 4 }, { RC_OPTIONS: 1024, RC_PROTOCOLS: 8 })).toMatchObject({ RC_PROTOCOLS: 8 + 512 })
    expect(writes({ kind: 'crsf', radio: 'elrs', port: 4 }, { RC_OPTIONS: 1024 })).not.toHaveProperty('RC_PROTOCOLS')
  })

  it('uses the baud each MAVLink radio runs at', () => {
    expect(writes({ kind: 'mavlink', radio: 'elrs', port: 4 })).toEqual({ SERIAL4_PROTOCOL: 2, SERIAL4_BAUD: 460, RSSI_TYPE: 5 })
    expect(writes({ kind: 'mavlink', radio: 'mlrs', port: 4, baud: 115 })).toEqual({ SERIAL4_PROTOCOL: 2, SERIAL4_BAUD: 115, RSSI_TYPE: 5 })
  })

  it('lets the sticks in over MAVLink', () => {
    expect(writes({ kind: 'mavlink', radio: 'mlrs', port: 1 }, { RC_PROTOCOLS: 512, RC_OPTIONS: 32 + 2 })).toMatchObject({
      RC_PROTOCOLS: 512 + 65536,
      RC_OPTIONS: 32
    })
  })

  it('sets the FrSky wiring as the ArduPilot wiki does', () => {
    const options = (wiring: ReceiverSetupChoice['wiring']) => writes({ kind: 'fport', port: 4, wiring }).SERIAL4_OPTIONS
    expect([options('tx'), options('rx'), options('inverter'), options('uninverted')]).toEqual([7, 15, 160, 4])
    expect(writes({ kind: 'fport', port: 4, wiring: 'tx' })).toEqual({
      SERIAL4_PROTOCOL: 23,
      SERIAL4_OPTIONS: 7,
      RC_PROTOCOLS: 2048 + 4096,
      RSSI_TYPE: 3
    })
  })

  it('puts S.Port telemetry and the SBUS sticks on their own ports', () => {
    expect(writes({ kind: 'sport', port: 4, sticksPort: 5, wiring: 'tx' })).toEqual({
      SERIAL4_PROTOCOL: 10,
      SERIAL4_OPTIONS: 7,
      SERIAL5_PROTOCOL: 23,
      // SBUS and SBUS (non-inverted): a board's own inverter turns one into the other.
      RC_PROTOCOLS: 8 + 16
    })
    expect(writes({ kind: 'sport', port: 4, sticksPort: 'pin', wiring: 'tx' })).not.toHaveProperty('SERIAL5_PROTOCOL')
    expect(planOf({ kind: 'sport', port: 4, sticksPort: 4, wiring: 'tx' }).missing).toContain('cannot share')
  })

  it('frees an old FrSky telemetry port, which would stop the passthrough data', () => {
    // AP_Frsky_Telem::init only ever runs the first FrSky D / S.Port / passthrough port.
    for (const protocol of [3, 4, 10]) {
      expect(writes({ kind: 'crsf', radio: 'elrs', port: 4 }, { SERIAL5_PROTOCOL: protocol })).toMatchObject({ SERIAL5_PROTOCOL: -1 })
      expect(writes({ kind: 'fport', wiring: 'tx', port: 4 }, { SERIAL5_PROTOCOL: protocol })).toMatchObject({ SERIAL5_PROTOCOL: -1 })
      expect(writes({ kind: 'sport', wiring: 'tx', port: 4, sticksPort: 'pin' }, { SERIAL5_PROTOCOL: protocol })).toMatchObject({ SERIAL5_PROTOCOL: -1 })
      expect(writes({ kind: 'sbus', port: 'pin' }, { SERIAL5_PROTOCOL: protocol })).not.toHaveProperty('SERIAL5_PROTOCOL')
    }
  })

  it('keeps the port options that are not about the wiring', () => {
    // Bits 0 and 2 are wiring (off for CRSF), bit 10 is MAVLink forwarding.
    expect(writes({ kind: 'crsf', radio: 'elrs', port: 4 }, { SERIAL4_OPTIONS: 1024 + 5 })).toMatchObject({ SERIAL4_OPTIONS: 1024 })
  })

  it('asks before it plans', () => {
    expect(planOf({ kind: 'crsf', radio: 'elrs' })).toMatchObject({ rows: [], missing: expect.stringContaining('port') })
    expect(planOf({ kind: 'crsf', port: 4 })).toMatchObject({ rows: [], missing: expect.stringContaining('ELRS') })
    expect(planOf({ kind: 'fport', port: 4 })).toMatchObject({ rows: [], missing: expect.stringContaining('connected') })
  })

  it('says what a port it takes over was used for', () => {
    expect(planOf({ kind: 'crsf', radio: 'elrs', port: 3 }).warnings.join()).toContain('GPS')
    expect(planOf({ kind: 'crsf', radio: 'elrs', port: 1 }).warnings.join()).toContain('MAVLink')
    expect(planOf({ kind: 'crsf', radio: 'elrs', port: 4 }).warnings).toEqual([])
    // Already MAVLink, but at another rate: the far end has to follow.
    expect(planOf({ kind: 'mavlink', radio: 'elrs', port: 1 }).warnings.join()).toContain('baud rate')
    expect(planOf({ kind: 'mavlink', radio: 'mlrs', port: 1, baud: 57 }).warnings).toEqual([])
  })

  it('writes nothing the firmware does not have', () => {
    const plan = planReceiverSetup({ kind: 'crsf', radio: 'elrs', port: 4 }, reader({ SERIAL4_PROTOCOL: -1 }), PORTS)
    expect(plan.rows.map((row) => row.paramId)).toEqual(['SERIAL4_PROTOCOL'])
  })

  it('is done once the values are written', () => {
    const choices: ReceiverSetupChoice[] = [
      { kind: 'crsf', radio: 'elrs', port: 4 },
      { kind: 'crsf', radio: 'crossfire', port: 4 },
      { kind: 'mavlink', radio: 'mlrs', port: 4, baud: 57 },
      { kind: 'mavlink', radio: 'elrs', port: 4 },
      { kind: 'fport', port: 4, wiring: 'rx' },
      { kind: 'sport', port: 4, sticksPort: 5, wiring: 'inverter' },
      { kind: 'sbus', port: 'pin' }
    ]
    for (const choice of choices) {
      expect(planOf(choice, writes(choice)).rows).toEqual([])
    }
  })

  it.each([
    ['Copter', arducopterMetadata],
    ['Plane', arduplaneMetadata]
  ])('every write is a value the %s metadata accepts', (_name, metadata) => {
    const parameters = Object.entries({ ...FRESH, RC_OPTIONS: 32 }).map(([id, value], index) => ({
      id,
      value,
      index,
      count: 0,
      definition: metadata.parameters[id]
    })) as any
    const choices: ReceiverSetupChoice[] = [
      { kind: 'crsf', radio: 'elrs', port: 4 },
      { kind: 'mavlink', radio: 'elrs', port: 4 },
      { kind: 'mavlink', radio: 'mlrs', port: 4, baud: 230 },
      { kind: 'fport', port: 4, wiring: 'rx' },
      { kind: 'sport', port: 4, sticksPort: 5, wiring: 'inverter' },
      { kind: 'sbus', port: 5 }
    ]
    for (const choice of choices) {
      const entries = deriveParameterDraftEntries(parameters, receiverSetupValues(planOf(choice), {}))
      expect(entries.length).toBeGreaterThan(1)
      expect(entries.filter((entry) => entry.status !== 'staged').map((entry) => `${entry.id}: ${entry.reason}`)).toEqual([])
      // The wiki: "Any configuration change to a UART requires a re-boot".
      expect(entries.some((entry) => entry.definition?.rebootRequired)).toBe(true)
    }
    expect(metadata.parameters.RC_PROTOCOLS?.bitmask).toBe(true)
  })
})

describe('receiverSetupDisplayRows', () => {
  const labels = (id: string) =>
    Object.fromEntries((arducopterMetadata.parameters[id]?.options ?? []).map((option) => [option.value, option.label]))
  const shown = (choice: ReceiverSetupChoice, overrides: Record<string, string> = {}, values: Record<string, number> = {}) => {
    const plan = planOf(choice, values)
    return Object.fromEntries(
      receiverSetupDisplayRows(plan, receiverSetupValues(plan, overrides), reader({ ...FRESH, ...values }), labels).map((row) => [
        row.paramId,
        `${row.from} > ${row.to}: ${row.lines.map((line) => `${line.sign ?? ''}${line.text}${line.hint ? ` (${line.hint})` : ''}`).join('; ')}`
      ])
    )
  }
  const elrs: ReceiverSetupChoice = { kind: 'crsf', radio: 'elrs', port: 4 }

  it('names every option that changes, with the reason', () => {
    expect(shown(elrs)).toEqual({
      SERIAL4_PROTOCOL: '-1 > 23: RC input (RCIN)',
      RC_PROTOCOLS: '1 > 512: CRSF only (instead of All (auto-detect))',
      RC_OPTIONS:
        '32 > 8992: +CRSF custom telemetry (for OmniDeck and Yaapu); +Suppress CRSF mode/rate messages (no message at every rate change); +ELRS 420kbaud (the speed ELRS receivers use)',
      RSSI_TYPE: '0 > 3: From the receiver'
    })
  })

  it('names what the operator changed by hand as theirs', () => {
    // LQ as RSSI ticked, the suggested message option unticked, the arming check turned off.
    expect(shown(elrs, { RC_OPTIONS: String(256 + 2048 + 8192) }).RC_OPTIONS).toBe(
      '32 > 10496: -Arming check throttle off (your choice); +CRSF custom telemetry (for OmniDeck and Yaapu); +Use CRSF LQ as RSSI (your choice); +ELRS 420kbaud (the speed ELRS receivers use)'
    )
    expect(shown(elrs, { RC_PROTOCOLS: String(512 + 2) }).RC_PROTOCOLS).toBe('1 > 514: PPM, CRSF (your choice)')
  })

  it('lists a hand-made change to something the plan leaves alone, and drops a row set back', () => {
    expect(shown(elrs, { SERIAL4_OPTIONS: '256' }).SERIAL4_OPTIONS).toBe('0 > 256: RX No DMA (your choice)')
    expect(shown(elrs, { RC_PROTOCOLS: '1' })).not.toHaveProperty('RC_PROTOCOLS')
    expect(shown({ kind: 'other' }, { RC_PROTOCOLS: '32' })).toEqual({ RC_PROTOCOLS: '1 > 32: DSM (your choice)' })
  })
})

describe('defaults and detection', () => {
  it('knows the board family from its name', () => {
    expect(['MatekF405-Wing', 'QioTekZealotF427', 'KakuteH7v2', 'MatekF765-SE', 'F4BY_H743', 'CubeOrange', undefined].map(boardFamilyFromName)).toEqual([
      'f4', 'f4', 'f7h7', 'f7h7', 'f7h7', undefined, undefined
    ])
    expect(frskyWiringChoices('f7h7')).toEqual(['tx', 'rx'])
    expect(frskyWiringChoices('f4')).toEqual(['inverter', 'uninverted'])
  })

  it('starts on the port already set up for the kind', () => {
    const read = reader({ ...FRESH, SERIAL5_PROTOCOL: 23, SERIAL4_PROTOCOL: 10 })
    expect(defaultReceiverChoice('crsf', read, PORTS, 'f7h7')).toEqual({ kind: 'crsf', radio: 'elrs', port: 5 })
    expect(defaultReceiverChoice('sport', read, PORTS, 'f7h7')).toEqual({ kind: 'sport', wiring: 'tx', port: 4, sticksPort: 5 })
    // Two MAVLink ports: no guess. One: that one, at its own mLRS rate.
    expect(defaultReceiverChoice('mavlink', read, PORTS, undefined).port).toBeUndefined()
    expect(defaultReceiverChoice('mavlink', reader({ ...FRESH, SERIAL2_PROTOCOL: -1, SERIAL1_BAUD: 115 }), PORTS, undefined)).toMatchObject({ port: 1, baud: 115 })
  })

  it('reads back what is set up now', () => {
    expect(detectReceiverChoice(reader(FRESH), PORTS, 'f7h7')).toBeUndefined()
    const elrs: ReceiverSetupChoice = { kind: 'crsf', radio: 'elrs', port: 4 }
    const fport: ReceiverSetupChoice = { kind: 'fport', wiring: 'rx', port: 4 }
    expect(detectReceiverChoice(reader({ ...FRESH, ...writes(elrs) }), PORTS, 'f7h7')).toEqual(elrs)
    expect(detectReceiverChoice(reader({ ...FRESH, ...writes(fport) }), PORTS, 'f7h7')).toEqual(fport)
    const sport: ReceiverSetupChoice = { kind: 'sport', wiring: 'tx', port: 4, sticksPort: 5 }
    const sbus: ReceiverSetupChoice = { kind: 'sbus', port: 'pin' }
    expect(detectReceiverChoice(reader({ ...FRESH, ...writes(sport) }), PORTS, 'f7h7')).toEqual(sport)
    expect(detectReceiverChoice(reader({ ...FRESH, ...writes(sbus) }), PORTS, 'f7h7')).toEqual(sbus)
  })
})
