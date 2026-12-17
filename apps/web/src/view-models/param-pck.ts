// The MAVFTP param.pck parser lives in ardupilot-core now: the runtime uses it for the fast parameter
// download as well as the "non-default parameters" export here.
export { isParamPck, parseParamPck } from '@arduconfig/ardupilot-core'
export type { ParamPckEntry, ParamPckResult } from '@arduconfig/ardupilot-core'
