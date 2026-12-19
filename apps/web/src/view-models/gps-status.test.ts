import { describe, expect, it } from 'vitest'
import { describeGpsStatus } from './gps-status'

describe('describeGpsStatus', () => {
  it('words a 3D fix with satellites and HDOP', () => {
    const out = describeGpsStatus({ detected: true, fixType: 3, satellitesVisible: 14, hdop: 0.9, lastSeenAtMs: 1000 }, 2000)
    expect(out.summary).toBe('3D fix · 14 satellites · HDOP 0.9')
    expect(out.live).toBe(true)
  })
  it('shows 99.99 for an unknown HDOP before there is a fix, like Mission Planner', () => {
    const out = describeGpsStatus({ detected: true, fixType: 1, satellitesVisible: 6, hdop: 99.99, lastSeenAtMs: 1000 }, 1500)
    expect(out.summary).toBe('No fix · 6 satellites · HDOP 99.99')
    expect(out.hdop).toBe('99.99')
  })
  it('says no data when nothing arrived or it went stale', () => {
    expect(describeGpsStatus({ detected: false }).summary).toBe('No GPS data')
    expect(describeGpsStatus(undefined).summary).toBe('No GPS data')
    expect(describeGpsStatus({ detected: true, fixType: 3, satellitesVisible: 10, hdop: 1, lastSeenAtMs: 0 }, 9000).live).toBe(false)
  })
  it('singular satellite and unknown HDOP', () => {
    expect(describeGpsStatus({ detected: true, fixType: 3, satellitesVisible: 1, lastSeenAtMs: 0 }, 100).summary).toBe('3D fix · 1 satellite · HDOP --')
  })
})
