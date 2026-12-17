// Mission protocol (MAVLink mission microservice): download, upload and clear the vehicle's waypoint list.
//
// Items are exchanged as MISSION_ITEM_INT (lat/lon in degE7). The service holds no state between operations: each
// call subscribes to the session for its own replies, runs the handshake with per-step timeouts and retries, and
// unsubscribes when it finishes or fails.
//
// ArduPilot keeps HOME as item 0; this service does not hide that. The editor decides how to show it.

import type { GenericMavlinkMessage, MavlinkEnvelope, MavlinkSession } from '@arduconfig/protocol-mavlink'

import type { VehicleIdentity } from './types.js'

export interface MissionItem {
  seq: number
  /** MAV_FRAME: 0 global (AMSL), 3 global relative alt, 10 global terrain alt. */
  frame: number
  /** MAV_CMD id: 16 waypoint, 22 takeoff, 21 land, 20 RTL, 17/18/19 loiter, 178 speed, ... */
  command: number
  param1: number
  param2: number
  param3: number
  param4: number
  /** Latitude in degrees. */
  lat: number
  /** Longitude in degrees. */
  lon: number
  /** Altitude in metres (frame decides the datum). */
  alt: number
  autocontinue: boolean
}

export class MissionError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message)
    this.name = 'MissionError'
  }
}

export interface MissionServiceOptions {
  session: Pick<MavlinkSession, 'send' | 'onMessage'>
  getVehicle: () => Pick<VehicleIdentity, 'systemId' | 'componentId'> | undefined
  /** How long to wait for each reply before asking again. */
  stepTimeoutMs?: number
  /** Extra asks per step before giving up. */
  retries?: number
}

const MAV_MISSION_TYPE_MISSION = 0
const MAV_MISSION_ACCEPTED = 0

/** MAV_MISSION_RESULT, for readable errors. */
const MISSION_RESULT_TEXT: Record<number, string> = {
  1: 'error',
  2: 'unsupported frame',
  3: 'unsupported command',
  4: 'item not supported',
  5: 'no space for the mission',
  6: 'invalid parameter',
  7: 'invalid parameter 1',
  8: 'invalid parameter 2',
  9: 'invalid parameter 3',
  10: 'invalid parameter 4',
  11: 'invalid latitude (x)',
  12: 'invalid longitude (y)',
  13: 'invalid altitude (z)',
  14: 'invalid sequence number',
  15: 'the mission is not current',
  16: 'the vehicle refused (denied)',
  17: 'the upload was cancelled',
  18: 'operation not supported'
}

export function describeMissionResult(code: number): string {
  return MISSION_RESULT_TEXT[code] ?? `result ${code}`
}

type Pending = { name: string; match: (fields: GenericMavlinkMessage['fields']) => boolean; resolve: (m: GenericMavlinkMessage) => void }

export class MissionService {
  private readonly stepTimeoutMs: number
  private readonly retries: number
  private busy = false

  constructor(private readonly options: MissionServiceOptions) {
    this.stepTimeoutMs = options.stepTimeoutMs ?? 1500
    this.retries = options.retries ?? 4
  }

  async download(): Promise<MissionItem[]> {
    return this.exclusive(async (target) => {
      const count = await this.ask(
        () => this.sendGeneric('MISSION_REQUEST_LIST', { target_system: target.systemId, target_component: target.componentId, mission_type: MAV_MISSION_TYPE_MISSION }),
        { name: 'MISSION_COUNT', match: () => true },
        'The vehicle did not answer the mission request.'
      )
      const total = Number(count.fields.count)
      const items: MissionItem[] = []
      for (let seq = 0; seq < total; seq += 1) {
        const reply = await this.ask(
          () => this.sendGeneric('MISSION_REQUEST_INT', { seq, target_system: target.systemId, target_component: target.componentId, mission_type: MAV_MISSION_TYPE_MISSION }),
          { name: 'MISSION_ITEM_INT', match: (fields) => Number(fields.seq) === seq },
          `The vehicle stopped answering at waypoint ${seq} of ${total}.`
        )
        items.push(itemFromFields(reply.fields))
      }
      await this.sendGeneric('MISSION_ACK', { target_system: target.systemId, target_component: target.componentId, type: MAV_MISSION_ACCEPTED, mission_type: MAV_MISSION_TYPE_MISSION })
      return items
    })
  }

  /** Upload a full mission. Items are sent in the order given and renumbered 0..n-1. */
  async upload(items: readonly MissionItem[]): Promise<void> {
    return this.exclusive(async (target) => {
      const ordered = items.map((item, index) => ({ ...item, seq: index }))
      await this.sendGeneric('MISSION_COUNT', { count: ordered.length, target_system: target.systemId, target_component: target.componentId, mission_type: MAV_MISSION_TYPE_MISSION })
      await this.serveUpload(target, ordered)
    })
  }

  async clear(): Promise<void> {
    return this.exclusive(async (target) => {
      const ack = await this.ask(
        () => this.sendGeneric('MISSION_CLEAR_ALL', { target_system: target.systemId, target_component: target.componentId, mission_type: MAV_MISSION_TYPE_MISSION }),
        { name: 'MISSION_ACK', match: () => true },
        'The vehicle did not confirm clearing the mission.'
      )
      const type = Number(ack.fields.type)
      if (type !== MAV_MISSION_ACCEPTED) throw new MissionError(`Clearing the mission failed: ${describeMissionResult(type)}.`, type)
    })
  }

  // The vehicle pulls items one by one (MISSION_REQUEST_INT, or the older MISSION_REQUEST) and ends with a MISSION_ACK.
  private serveUpload(target: { systemId: number; componentId: number }, items: MissionItem[]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let resends = 0
      let lastSent: GenericMavlinkMessage['fields'] | undefined
      const finish = (error?: Error) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        unsubscribe()
        if (error) reject(error)
        else resolve()
      }
      const armTimer = () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          if (resends >= this.retries) {
            finish(new MissionError('The vehicle stopped asking for waypoints during the upload.'))
            return
          }
          resends += 1
          // Nudge again: resend the last item, or the count if nothing was requested yet.
          if (lastSent) void this.sendGeneric('MISSION_ITEM_INT', lastSent).catch((e) => finish(asError(e)))
          else void this.sendGeneric('MISSION_COUNT', { count: items.length, target_system: target.systemId, target_component: target.componentId, mission_type: MAV_MISSION_TYPE_MISSION }).catch((e) => finish(asError(e)))
          armTimer()
        }, this.stepTimeoutMs)
      }
      const unsubscribe = this.options.session.onMessage((envelope: MavlinkEnvelope) => {
        const message = envelope.message
        if (message.type !== 'GENERIC') return
        if (message.name === 'MISSION_REQUEST_INT' || message.name === 'MISSION_REQUEST') {
          const seq = Number(message.fields.seq)
          const item = items[seq]
          if (!item) {
            finish(new MissionError(`The vehicle asked for waypoint ${seq}, which does not exist (the mission has ${items.length}).`))
            return
          }
          resends = 0
          lastSent = itemToFields(item, target)
          void this.sendGeneric('MISSION_ITEM_INT', lastSent).catch((e) => finish(asError(e)))
          armTimer()
        } else if (message.name === 'MISSION_ACK') {
          const type = Number(message.fields.type)
          if (type === MAV_MISSION_ACCEPTED) finish()
          else finish(new MissionError(`The vehicle rejected the mission: ${describeMissionResult(type)}.`, type))
        }
      })
      armTimer()
      // An empty mission needs no items: the ACK arrives straight after the count.
    })
  }

  private async exclusive<T>(run: (target: { systemId: number; componentId: number }) => Promise<T>): Promise<T> {
    const vehicle = this.options.getVehicle()
    if (!vehicle) throw new MissionError('No vehicle is connected.')
    if (this.busy) throw new MissionError('Another mission transfer is already running.')
    this.busy = true
    try {
      return await run(vehicle)
    } finally {
      this.busy = false
    }
  }

  private sendGeneric(name: string, fields: GenericMavlinkMessage['fields']): Promise<void> {
    return this.options.session.send({ type: 'GENERIC', name, messageId: 0, fields } as GenericMavlinkMessage)
  }

  /** Send, then wait for the matching reply; ask again on silence. */
  private ask(send: () => Promise<void>, pending: Omit<Pending, 'resolve'>, timeoutText: string): Promise<GenericMavlinkMessage> {
    return new Promise<GenericMavlinkMessage>((resolve, reject) => {
      let attempts = 0
      let timer: ReturnType<typeof setTimeout> | undefined
      let done = false
      const stop = (action: () => void) => {
        if (done) return
        done = true
        if (timer) clearTimeout(timer)
        unsubscribe()
        action()
      }
      const unsubscribe = this.options.session.onMessage((envelope: MavlinkEnvelope) => {
        const message = envelope.message
        if (message.type !== 'GENERIC') return
        if (message.name === 'MISSION_ACK' && pending.name !== 'MISSION_ACK') {
          const type = Number(message.fields.type)
          if (type !== MAV_MISSION_ACCEPTED) stop(() => reject(new MissionError(`The vehicle refused: ${describeMissionResult(type)}.`, type)))
          return
        }
        if (message.name === pending.name && pending.match(message.fields)) stop(() => resolve(message))
      })
      const attempt = () => {
        attempts += 1
        send().catch((e) => stop(() => reject(asError(e))))
        timer = setTimeout(() => {
          if (attempts > this.retries) stop(() => reject(new MissionError(timeoutText)))
          else attempt()
        }, this.stepTimeoutMs)
      }
      attempt()
    })
  }
}

function asError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e))
}

function itemFromFields(fields: GenericMavlinkMessage['fields']): MissionItem {
  return {
    seq: Number(fields.seq),
    frame: Number(fields.frame),
    command: Number(fields.command),
    param1: Number(fields.param1),
    param2: Number(fields.param2),
    param3: Number(fields.param3),
    param4: Number(fields.param4),
    lat: Number(fields.x) / 1e7,
    lon: Number(fields.y) / 1e7,
    alt: Number(fields.z),
    autocontinue: Number(fields.autocontinue) !== 0
  }
}

function itemToFields(item: MissionItem, target: { systemId: number; componentId: number }): Record<string, number> {
  return {
    param1: item.param1,
    param2: item.param2,
    param3: item.param3,
    param4: item.param4,
    x: Math.round(item.lat * 1e7),
    y: Math.round(item.lon * 1e7),
    z: item.alt,
    seq: item.seq,
    command: item.command,
    target_system: target.systemId,
    target_component: target.componentId,
    frame: item.frame,
    current: 0,
    autocontinue: item.autocontinue ? 1 : 0,
    mission_type: MAV_MISSION_TYPE_MISSION
  }
}
