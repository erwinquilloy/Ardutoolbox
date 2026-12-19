import { describe, expect, it } from 'vitest'

import { isNewerVersion } from './android-update'

describe('isNewerVersion', () => {
  it('compares dotted versions numerically', () => {
    expect(isNewerVersion('0.1.4', '0.1.3')).toBe(true)
    expect(isNewerVersion('0.1.10', '0.1.9')).toBe(true)
    expect(isNewerVersion('1.0.0', '0.9.9')).toBe(true)
    expect(isNewerVersion('0.1.4', '0.1.4')).toBe(false)
    expect(isNewerVersion('0.1.3', '0.1.4')).toBe(false)
    expect(isNewerVersion('v0.2.0', '0.1.9')).toBe(true)
  })
})
