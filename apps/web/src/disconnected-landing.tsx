import type { ChangeEvent, ReactNode } from 'react'

import { BAUD_RATES } from './hooks/use-transport-selection'

export type LandingTransportMode =
  | 'demo'
  | 'demo-plane'
  | 'demo-rover'
  | 'demo-sub'
  | 'web-serial'
  | 'web-usb-serial'
  | 'websocket'
  | 'udp'
  | 'tcp'

export interface DisconnectedLandingProps {
  transportMode: LandingTransportMode
  baudRate: number
  onBaudRateChange: (rate: number) => void
  onTransportModeChange: (mode: LandingTransportMode) => void
  webSerialSupported: boolean
  /** WebUSB serial is reachable (Android). Adds the USB (WebUSB) option. */
  webUsbSerialAvailable?: boolean
  websocketUrl: string
  onWebsocketUrlChange: (url: string) => void
  websocketUrlPlaceholder: string
  /** True only in the desktop app or an Isolated Web App, where raw UDP/TCP work. */
  udpSupported: boolean
  tcpSupported: boolean
  udpTarget: string
  onUdpTargetChange: (target: string) => void
  udpTargetPlaceholder: string
  tcpTarget: string
  onTcpTargetChange: (target: string) => void
  tcpTargetPlaceholder: string
  connectLabel: string
  onConnect: () => void
  connectDisabled: boolean
  /** The aircraft model (it follows the vehicle once connected). */
  modelSlot?: ReactNode
  /** Live status rows shown beside the model. */
  statusRows?: readonly { label: string; value: string }[]
  /** Link state label, e.g. "disconnected". */
  linkLabel?: string
}

export function DisconnectedLanding(props: DisconnectedLandingProps) {
  const {
    transportMode,
    baudRate,
    onBaudRateChange,
    onTransportModeChange,
    webSerialSupported,
    webUsbSerialAvailable = false,
    websocketUrl,
    onWebsocketUrlChange,
    websocketUrlPlaceholder,
    udpSupported,
    tcpSupported,
    udpTarget,
    onUdpTargetChange,
    udpTargetPlaceholder,
    tcpTarget,
    onTcpTargetChange,
    tcpTargetPlaceholder,
    connectLabel,
    onConnect,
    connectDisabled,
    modelSlot,
    statusRows,
    linkLabel
  } = props

  const handleTransportChange = (event: ChangeEvent<HTMLSelectElement>) => {
    onTransportModeChange(event.target.value as LandingTransportMode)
  }

  return (
    <section className="landing" data-testid="disconnected-landing">
      <div className="landing__hero">
        <h1 className="landing__title">Configure your ArduPilot flight controller.</h1>
      </div>

      <div className="landing__stage">
        <div className="landing__model" data-testid="landing-model">
          {modelSlot}
        </div>
        <div className="landing__side">
          <div className="landing__connect" role="group" aria-label="Connect to a flight controller">
            <div className="landing__connect-copy">
              <h2>Connect a flight controller</h2>
              <p>Pick a transport, then connect. The aircraft on the left follows your vehicle once it is connected.</p>
            </div>

            <div className="landing__connect-form">
              <label className="landing__field">
                <span>Transport</span>
                <select
                  data-testid="landing-transport-select"
                  value={transportMode}
                  onChange={handleTransportChange}
                  disabled={connectDisabled}
                >
                  <option
                    value="web-serial"
                    disabled={!webSerialSupported}
                    title={
                      webSerialSupported
                        ? undefined
                        : 'This browser has no Web Serial API. It is desktop-only — Chrome or Edge on Windows, macOS, Linux or ChromeOS.'
                    }
                  >
                    Serial{webSerialSupported ? '' : ' (n/a)'}
                  </option>
                  {/* Only where Web Serial is missing: on the desktop the OS owns
                    * the CDC interface and claiming it fails, so this would be a
                    * button that cannot work beside one that does. */}
                  {webUsbSerialAvailable ? <option value="web-usb-serial">USB (WebUSB)</option> : null}
                  <option value="websocket">WebSocket</option>
                  {udpSupported ? <option value="udp">UDP (direct)</option> : null}
                  {tcpSupported ? <option value="tcp">TCP (direct)</option> : null}
                </select>
                {/* "(n/a)" on its own reads as a bug on a phone or tablet, which is
                  * where it is most often seen: Web Serial is desktop-only (Chrome
                  * 89+ on ChromeOS, Linux, macOS and Windows), and Chrome for
                  * Android does not implement it at all. Name the alternative that
                  * does work rather than leaving the reader to guess. */}
                {/* Android is the awkward case: Chrome now HAS navigator.serial
                  * there (M148/149), but USB serial ports only work on devices with
                  * the new Android Serial API — everywhere else the picker opens
                  * empty and reports "No port selected by user". Say which one to
                  * pick rather than leaving that to be discovered. */}
                {webUsbSerialAvailable ? (
                  <small className="landing__hint" data-testid="landing-serial-unavailable-hint">
                    On Android, pick <strong>USB (WebUSB)</strong> for a board on a cable. <em>Serial</em> exists in this
                    browser but its port list is empty on most phones — Chrome's USB serial support there is still rolling
                    out — so it opens a picker with nothing in it.
                  </small>
                ) : !webSerialSupported ? (
                  <small className="landing__hint" data-testid="landing-serial-unavailable-hint">
                    No serial in this browser — the Web Serial API is desktop-only (Chrome or Edge on Windows, macOS,
                    Linux, ChromeOS). Run the WebSocket bridge on a machine with the board plugged in and connect to it
                    over the network, or use the desktop app.
                  </small>
                ) : null}
              </label>

              {transportMode === 'web-serial' ? (
                <label className="landing__field">
                  <span>Baud rate</span>
                  <select
                    data-testid="landing-baud-select"
                    value={baudRate}
                    onChange={(event) => onBaudRateChange(Number(event.target.value))}
                    disabled={connectDisabled}
                  >
                    {BAUD_RATES.map((rate) => (
                      <option key={rate} value={rate}>{rate}</option>
                    ))}
                  </select>
                </label>
              ) : null}

              {transportMode === 'web-serial' ? (
                <label className="landing__field">
                  <span>Baud rate</span>
                  <select
                    data-testid="landing-baud-select"
                    value={baudRate}
                    onChange={(event) => onBaudRateChange(Number(event.target.value))}
                    disabled={connectDisabled}
                  >
                    {BAUD_RATES.map((rate) => (
                      <option key={rate} value={rate}>{rate}</option>
                    ))}
                  </select>
                </label>
              ) : null}

              {transportMode === 'websocket' ? (
                <label className="landing__field landing__field--wide">
                  <span>WebSocket URL</span>
                  <input
                    data-testid="landing-websocket-url-input"
                    type="text"
                    value={websocketUrl}
                    onChange={(event) => onWebsocketUrlChange(event.target.value)}
                    placeholder={websocketUrlPlaceholder}
                    spellCheck={false}
                    disabled={connectDisabled}
                  />
                  <small className="landing__hint" data-testid="landing-websocket-hint">
                    A WebSocket isn't a UDP connection — a browser tab can't open a raw UDP, TCP, or serial link.
                    For a UDP or TCP link (ELRS, SITL), use the downloadable app.
                  </small>
                </label>
              ) : null}

              {transportMode === 'udp' ? (
                <label className="landing__field landing__field--wide">
                  <span>UDP address</span>
                  <input
                    data-testid="landing-udp-input"
                    type="text"
                    value={udpTarget}
                    onChange={(event) => onUdpTargetChange(event.target.value)}
                    placeholder={udpTargetPlaceholder}
                    spellCheck={false}
                    disabled={connectDisabled}
                  />
                  <small className="landing__hint" data-testid="landing-udp-hint">
                    Raw UDP, no bridge needed. <code>:14550</code> listens for a MAVLink feed (ELRS, or a Mission
                    Planner-style UDP stream); <code>host:14550</code> connects to a fixed sender.
                  </small>
                </label>
              ) : null}

              {transportMode === 'tcp' ? (
                <label className="landing__field landing__field--wide">
                  <span>TCP address</span>
                  <input
                    data-testid="landing-tcp-input"
                    type="text"
                    value={tcpTarget}
                    onChange={(event) => onTcpTargetChange(event.target.value)}
                    placeholder={tcpTargetPlaceholder}
                    spellCheck={false}
                    disabled={connectDisabled}
                  />
                  <small className="landing__hint" data-testid="landing-tcp-hint">
                    Raw TCP, no bridge needed. <code>host:5760</code> connects to a MAVLink TCP endpoint (e.g. SITL).
                  </small>
                </label>
              ) : null}

              <button
                type="button"
                data-testid="landing-connect-button"
                className="landing__connect-button"
                onClick={onConnect}
                disabled={connectDisabled}
              >
                {connectLabel}
              </button>

            </div>
          </div>

          {statusRows && statusRows.length > 0 ? (
            <div className="landing__status" data-testid="landing-status">
              <div className="landing__status-head">
                <strong>Status</strong>
                {linkLabel ? <span className="landing__status-link">{linkLabel}</span> : null}
              </div>
              <dl className="landing__status-list">
                {statusRows.map((row) => (
                  <div key={row.label} className="landing__status-row">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>


    </section>
  )
}
