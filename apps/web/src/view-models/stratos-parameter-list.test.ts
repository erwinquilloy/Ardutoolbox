import { describe, expect, it } from 'vitest'

import { arduplaneMetadata, mergeUpstreamParameters, overrideWithFirmwareParameters } from '@arduconfig/param-metadata'
import type { UpstreamParameterMap } from '@arduconfig/param-metadata'

import stratosPlane from '../generated/param-stratos/arduplane.json'
import upstreamPlane from '../generated/param-upstream/arduplane.json'

const stratos = stratosPlane as unknown as UpstreamParameterMap

describe('Stratos full parameter list', () => {
  const catalog = overrideWithFirmwareParameters(mergeUpstreamParameters(arduplaneMetadata.parameters, stratos), stratos)

  it('is the full list, not a delta', () => {
    expect(Object.keys(stratos).length).toBeGreaterThan(6000)
  })

  it('RCx_OPTION carries Stratos 251 (RTL Autoland Commit)', () => {
    for (const id of ['RC1_OPTION', 'RC15_OPTION', 'RC32_OPTION']) {
      expect(catalog[id]?.options?.some((o) => o.value === 251)).toBe(true)
    }
  })

  it('flight modes carry Course Hold 26 and Auto Trim 27, over the curated list', () => {
    const labels = Object.fromEntries((catalog.FLTMODE1?.options ?? []).map((o) => [o.value, o.label]))
    expect(labels[26]).toBe('Course Hold')
    expect(labels[27]).toBe('Auto Trim')
  })

  it('stock ArduPilot keeps the upstream list: no Stratos-only values', () => {
    const stock = mergeUpstreamParameters(arduplaneMetadata.parameters, upstreamPlane as unknown as UpstreamParameterMap)
    expect(stock.RC15_OPTION?.options?.some((o) => o.value === 251)).toBe(false)
    expect(stock.PTCH_TRIM_SPD1).toBeUndefined()
  })
})
