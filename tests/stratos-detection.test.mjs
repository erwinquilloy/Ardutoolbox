// Stratos (ArduPlane custom fork) is told apart from stock ArduPilot by parameters, not by the banner:
// a real Stratos build prints the stock "ArduPlane V4.7.3". Any fork-only parameter marks it.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

import { STRATOS_DETECTION_PARAM_IDS, detectStratos } from '../packages/ardupilot-core/dist/index.js'

test('a stock ArduPlane parameter list is not Stratos', () => {
  assert.equal(detectStratos(['ARSPD_TYPE', 'FLTMODE1', 'OSD1_ASPEED_EN', 'RTL_ALTITUDE']), false)
  assert.equal(detectStratos([]), false)
})

test('any one fork-only parameter marks the build as Stratos', () => {
  for (const id of STRATOS_DETECTION_PARAM_IDS) {
    assert.equal(detectStratos(['FLTMODE1', id, 'ARSPD_TYPE']), true, id)
  }
})

test('the Stratos metadata delta describes the radar and ADS-B OSD elements and every detection parameter', () => {
  const delta = JSON.parse(readFileSync(new URL('../apps/web/src/generated/param-stratos/arduplane.json', import.meta.url), 'utf8'))
  for (const id of ['OSD1_RADAR_EN', 'OSD1_ADSB_EN', 'RADAR_TYPE', 'PTCH_TRIM_SPD1', 'FS_ELAND_DELAY']) {
    assert.ok(delta[id], `${id} missing from the Stratos metadata`)
  }
  for (const id of STRATOS_DETECTION_PARAM_IDS) assert.ok(delta[id], `${id} (a detection parameter) has no Stratos metadata`)
})
