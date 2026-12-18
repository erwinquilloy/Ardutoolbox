import { describe, expect, it, vi } from 'vitest'

import { ArduPilotConfiguratorRuntime } from './runtime.js'

describe('runGuidedAction("request-parameters")', () => {
  it('asks for a clean full download, never a resumed partial one', async () => {
    const requestParameterList = vi.fn().mockResolvedValue(undefined)
    const fake = Object.create(ArduPilotConfiguratorRuntime.prototype) as ArduPilotConfiguratorRuntime
    ;(fake as unknown as { requestParameterList: typeof requestParameterList }).requestParameterList = requestParameterList

    await fake.runGuidedAction('request-parameters')

    expect(requestParameterList).toHaveBeenCalledTimes(1)
    expect(requestParameterList).toHaveBeenCalledWith({ fresh: true })
  })
})
