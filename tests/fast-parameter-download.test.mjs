import assert from 'node:assert/strict'
import test from 'node:test'

import { ArduPilotConfiguratorRuntime } from '../packages/ardupilot-core/dist/index.js'
import { arducopterMetadata } from '../packages/param-metadata/dist/index.js'
import { MavlinkSession, MavlinkV2Codec, createArduCopterMockScenario, decodeSingleV2Envelope } from '../packages/protocol-mavlink/dist/index.js'
import { MockTransport } from '../packages/transport/dist/index.js'

// Connects to the mock Copter and syncs its parameters, counting the PARAM_REQUEST_LIST
// requests and PARAM_VALUE frames, so a test can tell the packed MAVFTP read from the stream.
async function sync(scenarioOptions, mutateScenario) {
  const scenario = createArduCopterMockScenario(scenarioOptions)
  const sent = { requestList: 0 }
  const respondToOutbound = (frame) => {
    try {
      if (decodeSingleV2Envelope(frame).message.type === 'PARAM_REQUEST_LIST') sent.requestList += 1
    } catch {
      // frames the decoder does not know are the mock's business
    }
    return scenario.respondToOutbound(frame)
  }
  const transport = new MockTransport('mock-fast-params', {
    initialFrames: scenario.initialFrames,
    respondToOutbound: mutateScenario ? mutateScenario(respondToOutbound) : respondToOutbound,
    frameIntervalMs: 1,
    responseDelayMs: 1,
    chunkSize: 0
  })
  const runtime = new ArduPilotConfiguratorRuntime(new MavlinkSession(transport, new MavlinkV2Codec()), arducopterMetadata)
  try {
    await runtime.connect()
    await runtime.waitForVehicle({ timeoutMs: 1000 })
    await runtime.requestParameterList({ timeoutMs: 1000 })
    await runtime.waitForParameterSync({ timeoutMs: 15000 })
    const snapshot = runtime.getSnapshot()
    return { sent, snapshot, params: new Map(snapshot.parameters.map((p) => [p.id, p])) }
  } finally {
    await runtime.disconnect().catch(() => {})
    runtime.destroy()
  }
}

test('with param.pck on the board the table arrives in one packed read, no PARAM_REQUEST_LIST', async () => {
  const fast = await sync({ paramPack: true })
  assert.equal(fast.sent.requestList, 0)
  assert.equal(fast.snapshot.parameterStats.status, 'complete')
  assert.ok(fast.snapshot.parameterStats.total > 500)
  assert.equal(fast.snapshot.parameterStats.downloaded, fast.snapshot.parameterStats.total)
})

test('the packed read gives the same parameters and values as the stream', async () => {
  const fast = await sync({ paramPack: true })
  const streamed = await sync({})
  assert.ok(streamed.sent.requestList >= 1)
  const real = (m) => [...m.values()].filter((p) => !p.aliasedFrom)
  assert.equal(real(fast.params).length, real(streamed.params).length)
  for (const p of real(streamed.params)) {
    const q = fast.params.get(p.id)
    assert.ok(q, `${p.id} missing from the packed read`)
    assert.ok(Math.abs(q.value - p.value) < 1e-4 * Math.max(1, Math.abs(p.value)), `${p.id}: ${q.value} vs ${p.value}`)
  }
})

test('a board without param.pck falls back to the stream', async () => {
  const r = await sync({})
  assert.ok(r.sent.requestList >= 1)
  assert.equal(r.snapshot.parameterStats.status, 'complete')
})
