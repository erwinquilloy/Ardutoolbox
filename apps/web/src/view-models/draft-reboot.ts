// Does writing this draft need a reboot?
//
// ArduPilot flags every SERVOn_FUNCTION "reboot required" (SRV_Channel.cpp), but
// the reason is narrow: DShot output groups are built at boot from which outputs
// carry a motor function. Moving servos around, or a motor on plain PWM, takes
// effect at once, so the Outputs wizard step and the Parameters page do not ask
// for a reboot there. RC_OPTIONS is the other way round: not flagged, but its
// ELRS 420kbaud bit is only read when the receiver port starts
// (AP_RCProtocol_CRSF::start_uart, process_handshake). Every other parameter
// keeps what its metadata says.

/** Motor functions: Throttle (70), Throttle Left/Right (73/74), Motor 1-8 (33-40). */
const MOTOR_FUNCTIONS: ReadonlySet<number> = new Set([70, 73, 74, 33, 34, 35, 36, 37, 38, 39, 40])
const SERVO_FUNCTION_RE = /^SERVO\d+_FUNCTION$/

const RC_OPTIONS_ELRS_420K = 1 << 13

export interface RebootDraftLike {
  id: string
  currentValue?: number
  nextValue?: number
  definition?: { rebootRequired?: boolean }
}

/** MOT_PWM_TYPE 4..7 is DShot150/300/600/1200. */
export function isDshotProtocol(motPwmType: number | undefined): boolean {
  return motPwmType !== undefined && motPwmType >= 4 && motPwmType <= 7
}

export function draftNeedsReboot(entry: RebootDraftLike, motPwmType: number | undefined): boolean {
  if (entry.id === 'RC_OPTIONS' && entry.currentValue !== undefined && entry.nextValue !== undefined) {
    return ((Math.round(entry.currentValue) ^ Math.round(entry.nextValue)) & RC_OPTIONS_ELRS_420K) !== 0
  }
  if (!entry.definition?.rebootRequired) return false
  if (SERVO_FUNCTION_RE.test(entry.id)) {
    return entry.nextValue !== undefined && MOTOR_FUNCTIONS.has(Math.round(entry.nextValue)) && isDshotProtocol(motPwmType)
  }
  return true
}
