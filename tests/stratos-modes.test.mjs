import assert from 'node:assert/strict'
import test from 'node:test'
import { applyStratosModeCatalogOverrides } from '../packages/ardupilot-core/dist/index.js'

const base = () => ({
  parameters: {
    FLTMODE1: { id: 'FLTMODE1', label: 'Flight Mode 1', category: 'modes', options: [{ value: 5, label: 'FBWA' }, { value: 26, label: 'Autoland' }] },
    PTCH_TRIM_DEG: { id: 'PTCH_TRIM_DEG', label: 'x', category: 'x' }
  }
})

test('stock Plane catalog is returned untouched', () => {
  const c = base()
  assert.equal(applyStratosModeCatalogOverrides(c, false), c)
})

test('Stratos replaces Autoland with Course Hold and adds Auto Trim', () => {
  const out = applyStratosModeCatalogOverrides(base(), true)
  const o = out.parameters.FLTMODE1.options
  assert.deepEqual(o.filter((x) => x.value >= 26), [{ value: 26, label: 'Course Hold' }, { value: 27, label: 'Auto Trim' }])
  assert.ok(o.some((x) => x.value === 5))
  assert.equal(applyStratosModeCatalogOverrides(out, true), out)
})

test('per-definition override: FLTMODE slots only, Autoland 26 becomes Course Hold', async () => {
  const { applyStratosModeOverride } = await import('../packages/ardupilot-core/dist/index.js')
  const other = { id: 'ARSPD_TYPE', label: 'x', category: 'x', options: [{ value: 26, label: 'y' }] }
  assert.equal(applyStratosModeOverride(other), other)
  const slot = { id: 'FLTMODE4', label: 'Flight Mode 4', category: 'modes', options: [{ value: 11, label: 'RTL' }, { value: 26, label: 'Autoland' }] }
  const out = applyStratosModeOverride(slot)
  assert.deepEqual(out.options, [{ value: 11, label: 'RTL' }, { value: 26, label: 'Course Hold' }, { value: 27, label: 'Auto Trim' }])
  assert.equal(applyStratosModeOverride(out), out)
  assert.equal(slot.options[1].label, 'Autoland')
})
