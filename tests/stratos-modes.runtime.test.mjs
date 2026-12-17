import assert from 'node:assert/strict'
import test from 'node:test'

import { ArduPilotConfiguratorRuntime } from '../packages/ardupilot-core/dist/index.js'
import { arducopterMetadata, arduplaneMetadata } from '../packages/param-metadata/dist/index.js'
import { MavlinkSession, MavlinkV2Codec, createArduPlaneMockScenario, arduplaneMockParameters } from '../packages/protocol-mavlink/dist/index.js'
import { MockTransport } from '../packages/transport/dist/index.js'

// What the Modes dropdown lists for FLTMODE1: the runtime snapshot's definition.
async function fltmodeOptions(extraParameters) {
  const saved = { ...arduplaneMockParameters }
  Object.assign(arduplaneMockParameters, extraParameters)
  const scenario = createArduPlaneMockScenario()
  for (const key of Object.keys(arduplaneMockParameters)) {
    if (!(key in saved)) delete arduplaneMockParameters[key]
  }
  const transport = new MockTransport('mock-arduplane-stratos', {
    initialFrames: scenario.initialFrames,
    respondToOutbound: scenario.respondToOutbound,
    frameIntervalMs: 1,
    responseDelayMs: 1,
    chunkSize: 0
  })
  const runtime = new ArduPilotConfiguratorRuntime(new MavlinkSession(transport, new MavlinkV2Codec()), arducopterMetadata, {
    metadataByVehicle: { ArduCopter: arducopterMetadata, ArduPlane: arduplaneMetadata }
  })
  try {
    await runtime.connect()
    await runtime.waitForVehicle({ timeoutMs: 500 })
    await runtime.requestParameterList({ timeoutMs: 500 })
    await runtime.waitForParameterSync({ timeoutMs: 3000 })
    const slot = runtime.getSnapshot().parameters.find((p) => p.id === 'FLTMODE1')
    return new Map(slot.definition.options.map((o) => [o.value, o.label]))
  } finally {
    await runtime.disconnect().catch(() => {})
    runtime.destroy()
  }
}

test('stock ArduPlane: mode 26 stays Autoland, no Auto Trim', async () => {
  const options = await fltmodeOptions({})
  assert.equal(options.get(26), 'Autoland')
  assert.equal(options.has(27), false)
})

test('Stratos (FS_ELAND_DELAY present): mode 26 is Course Hold, 27 Auto Trim', async () => {
  const options = await fltmodeOptions({ FS_ELAND_DELAY: -1 })
  assert.equal(options.get(26), 'Course Hold')
  assert.equal(options.get(27), 'Auto Trim')
  assert.equal(options.get(5), 'FBWA')
})
