import assert from 'node:assert/strict'
import test from 'node:test'

import { deriveParameterDraftEntries } from '../packages/ardupilot-core/dist/index.js'

// A bitmask with documented bits 0..15 (max 65535) and a plain ranged parameter.
const flightOptions = { id: 'FLIGHT_OPTIONS', value: 0, definition: { id: 'FLIGHT_OPTIONS', label: 'Flight options', bitmask: true, maximum: 65535, options: [] } }
const ranged = { id: 'SOME_RANGED', value: 1, definition: { id: 'SOME_RANGED', label: 'Ranged', minimum: 0, maximum: 10 } }
const stratosMarker = { id: 'RADAR_TYPE', value: 0 }

const drafts = { FLIGHT_OPTIONS: '8388608', SOME_RANGED: '50' }

test('stock ArduPilot refuses a value above the documented maximum', () => {
  const entries = deriveParameterDraftEntries([flightOptions, ranged], drafts)
  for (const entry of entries) {
    assert.equal(entry.status, 'invalid', entry.id)
    assert.match(entry.reason, /above the documented maximum/)
  }
})

test('Stratos (detected by its own parameters) does not apply the upper limit', () => {
  const entries = deriveParameterDraftEntries([flightOptions, ranged, stratosMarker], drafts)
  for (const entry of entries) {
    assert.equal(entry.status, 'staged', entry.id)
  }
})

test('Stratos still refuses a value below the documented minimum', () => {
  const entries = deriveParameterDraftEntries([ranged, stratosMarker], { SOME_RANGED: '-5' })
  assert.equal(entries[0].status, 'invalid')
  assert.match(entries[0].reason, /below the documented minimum/)
})
