// Mission protocol against a simulated vehicle: the fake session answers like ArduPilot's mission microservice.
import assert from 'node:assert/strict'
import test from 'node:test'

import { MissionService } from '../packages/ardupilot-core/dist/index.js'

const item = (seq, lat, lon, alt, command = 16) => ({
  seq, frame: 3, command, param1: 0, param2: 0, param3: 0, param4: 0, lat, lon, alt, autocontinue: true
})

function makeVehicle({ stored = [], rejectWith } = {}) {
  const listeners = new Set()
  const sent = []
  const reply = (name, fields) => queueMicrotask(() => listeners.forEach((l) => l({ header: {}, message: { type: 'GENERIC', name, messageId: 0, fields } })))
  const received = []
  const session = {
    onMessage(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    async send(message) {
      sent.push(message)
      const f = message.fields
      if (message.name === 'MISSION_REQUEST_LIST') reply('MISSION_COUNT', { count: stored.length })
      else if (message.name === 'MISSION_REQUEST_INT') {
        const i = stored[f.seq]
        reply('MISSION_ITEM_INT', { seq: f.seq, frame: i.frame, command: i.command, param1: i.param1, param2: i.param2, param3: i.param3, param4: i.param4, x: Math.round(i.lat * 1e7), y: Math.round(i.lon * 1e7), z: i.alt, autocontinue: 1 })
      } else if (message.name === 'MISSION_COUNT') {
        received.length = 0
        if (rejectWith !== undefined) reply('MISSION_ACK', { type: rejectWith })
        else if (f.count === 0) reply('MISSION_ACK', { type: 0 })
        else reply('MISSION_REQUEST_INT', { seq: 0 })
      } else if (message.name === 'MISSION_ITEM_INT') {
        received.push(f)
        if (f.seq + 1 < sentCount()) reply('MISSION_REQUEST_INT', { seq: f.seq + 1 })
        else reply('MISSION_ACK', { type: 0 })
      } else if (message.name === 'MISSION_CLEAR_ALL') reply('MISSION_ACK', { type: rejectWith ?? 0 })
    }
  }
  let count = 0
  const sentCount = () => count
  const origSend = session.send
  session.send = async (m) => { if (m.name === 'MISSION_COUNT') count = m.fields.count; return origSend(m) }
  return { session, sent, received }
}

const service = (v) => new MissionService({ session: v.session, getVehicle: () => ({ systemId: 1, componentId: 1 }), stepTimeoutMs: 50, retries: 1 })

test('downloads every waypoint and acknowledges', async () => {
  const stored = [item(0, -35.3632, 149.1652, 0, 16), item(1, -35.36, 149.17, 100, 22), item(2, -35.35, 149.18, 120)]
  const v = makeVehicle({ stored })
  const items = await service(v).download()
  assert.equal(items.length, 3)
  assert.equal(items[1].command, 22)
  assert.ok(Math.abs(items[2].lat - -35.35) < 1e-6)
  assert.equal(v.sent.at(-1).name, 'MISSION_ACK')
})

test('uploads items in order, renumbered', async () => {
  const v = makeVehicle()
  await service(v).upload([item(7, -35.3632, 149.1652, 0), item(9, -35.36, 149.17, 100), item(4, -35.35, 149.18, 120)])
  assert.deepEqual(v.received.map((f) => f.seq), [0, 1, 2])
  assert.equal(v.received[1].x, Math.round(-35.36 * 1e7))
})

test('uploading an empty mission just waits for the acknowledgement', async () => {
  await service(makeVehicle()).upload([])
})

test('a refused upload reports the reason', async () => {
  const v = makeVehicle({ rejectWith: 3 })
  await assert.rejects(service(v).upload([item(0, 0, 0, 0)]), /unsupported command/)
})

test('clearing is acknowledged, and a refusal is reported', async () => {
  await service(makeVehicle()).clear()
  await assert.rejects(service(makeVehicle({ rejectWith: 16 })).clear(), /denied/)
})

test('a silent vehicle times out instead of hanging', async () => {
  const session = { onMessage: () => () => {}, send: async () => {} }
  const s = new MissionService({ session, getVehicle: () => ({ systemId: 1, componentId: 1 }), stepTimeoutMs: 10, retries: 1 })
  await assert.rejects(s.download(), /did not answer/)
})
