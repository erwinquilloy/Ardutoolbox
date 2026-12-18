import { describe, expect, it } from 'vitest'

import { deriveParameterDraftEntries } from './parameter-drafts.js'
import type { ParameterState } from './types.js'

const param = (id: string, value: number, options?: Array<{ value: number; label: string }>): ParameterState =>
  ({ id, value, definition: options ? { id, label: id, options } : undefined }) as unknown as ParameterState

const RC_OPTIONS = [
  { value: 0, label: 'Do Nothing' },
  { value: 4, label: 'RTL' }
]

describe('enum validation by firmware', () => {
  it('stock ArduPilot flags an RCx_OPTION value that is not in the list', () => {
    const [entry] = deriveParameterDraftEntries([param('RC15_OPTION', 0, RC_OPTIONS)], { RC15_OPTION: '251' })
    expect(entry.status).toBe('invalid')
    expect(entry.reason).toMatch(/outside the known enum values/)
  })

  it('a Stratos build (detected from its own parameters) accepts RC15_OPTION = 251', () => {
    const [entry] = deriveParameterDraftEntries(
      [param('RC15_OPTION', 0, RC_OPTIONS), param('PTCH_TRIM_SPD1', 0)],
      { RC15_OPTION: '251' }
    )
    expect(entry.status).toBe('staged')
  })
})
