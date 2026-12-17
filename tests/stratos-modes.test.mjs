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
