// One place that words the GPS receiver's live state (fix type, satellites,
// HDOP), so the Peripherals GPS card and the top-bar GPS chip never disagree.

import type { GpsReceiverState } from '@arduconfig/ardupilot-core'

/** Receiver data older than this counts as "no GPS data". */
export const GPS_DATA_STALE_MS = 5000

export interface GpsStatusText {
  /** True while GPS_RAW_INT is arriving. */
  live: boolean
  fix: string
  satellites: string
  hdop: string
  /** One line for a tooltip: "3D fix · 14 satellites · HDOP 0.9". */
  summary: string
}

const FIX_LABELS: Record<number, string> = {
  0: 'No GPS',
  1: 'No fix',
  2: '2D fix',
  3: '3D fix',
  4: 'DGPS fix',
  5: 'RTK float',
  6: 'RTK fixed',
  7: 'Static fix',
  8: 'PPP fix'
}

export function describeGpsStatus(gps: GpsReceiverState | undefined, nowMs: number = Date.now()): GpsStatusText {
  const fresh =
    gps?.detected === true && (gps.lastSeenAtMs === undefined || nowMs - gps.lastSeenAtMs <= GPS_DATA_STALE_MS)
  if (!gps || !fresh) {
    return { live: false, fix: '--', satellites: '--', hdop: '--', summary: 'No GPS data' }
  }
  const fixType = gps.fixType
  const fix = fixType === undefined ? '--' : FIX_LABELS[fixType] ?? `Fix type ${fixType}`
  const satellites = gps.satellitesVisible === undefined ? '--' : String(gps.satellitesVisible)
  // Shown whenever the receiver is talking. With no fix and no satellites yet
  // ArduPilot sends its "unknown" maximum, which reads 99.99, as in Mission Planner.
  const hdop = gps.hdop === undefined ? '--' : gps.hdop >= 99.99 ? '99.99' : gps.hdop.toFixed(1)
  const satText = gps.satellitesVisible === undefined ? 'satellites --' : `${gps.satellitesVisible} satellite${gps.satellitesVisible === 1 ? '' : 's'}`
  return { live: true, fix, satellites, hdop, summary: `${fix} · ${satText} · HDOP ${hdop}` }
}
