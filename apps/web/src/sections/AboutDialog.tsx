// The About dialog: what Ardutoolbox is, where its code lives, and who it builds on.

import { useEffect } from 'react'
import { createPortal } from 'react-dom'

const LINKS = {
  toolbox: 'https://github.com/erwinquilloy/Ardutoolbox',
  upstream: 'https://github.com/j-w9/arduconfigurator',
  stratos: 'https://github.com/erwinquilloy/ardupilot-upstream',
  stratosDownloads: 'https://erwinquilloy.github.io/firmware-tools/stratos/',
  ardupilot: 'https://ardupilot.org/',
  license: 'https://www.gnu.org/licenses/gpl-3.0.html'
}

export function AboutDialog({ version, onClose }: { version: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Rendered on <body>, not inside the rail: the rail is its own stacking context and would trap the dialog under the page.
  return createPortal(
    <div className="about-dialog__backdrop" onClick={onClose} data-testid="about-dialog">
      <div className="about-dialog" role="dialog" aria-modal="true" aria-label="About Ardutoolbox" onClick={(event) => event.stopPropagation()}>
        <header className="about-dialog__head">
          <img src="/ardutoolbox-logo.png" alt="" width={56} height={56} />
          <div>
            <h2>Ardutoolbox</h2>
            <p className="about-dialog__version" data-testid="about-version">Version {version}</p>
            <p>A beginner-friendly configurator for ArduPilot, with built-in support for Stratos.</p>
          </div>
        </header>

        <section>
          <h3>Source code</h3>
          <p>
            Ardutoolbox is free software under the{' '}
            <a href={LINKS.license} target="_blank" rel="noreferrer">GNU GPL v3</a>.
          </p>
          <ul>
            <li><a href={LINKS.toolbox} target="_blank" rel="noreferrer">Ardutoolbox repository</a></li>
          </ul>
        </section>

        <section>
          <h3>Stratos</h3>
          <p>Stratos is a custom ArduPlane firmware. Ardutoolbox detects it and shows its extra parameters and OSD elements.</p>
          <ul>
            <li><a href={LINKS.stratos} target="_blank" rel="noreferrer">Stratos source</a></li>
            <li><a href={LINKS.stratosDownloads} target="_blank" rel="noreferrer">Stratos firmware downloads</a></li>
          </ul>
        </section>

        <section data-testid="about-support">
          <h3>Support</h3>
          <p>
            Ardutoolbox is free. If it helps you fly, a coffee keeps it going: PayPal{' '}
            <a href="https://paypal.me/iamwinq/10USD" target="_blank" rel="noreferrer">$10</a> ·{' '}
            <a href="https://paypal.me/iamwinq" target="_blank" rel="noreferrer">any amount</a>, or{' '}
            <a href="https://ko-fi.com/windfpv" target="_blank" rel="noreferrer">Ko-fi</a>.
          </p>
        </section>

        <section>
          <h3>Credits</h3>
          <ul>
            <li>
              Forked from <a href={LINKS.upstream} target="_blank" rel="noreferrer">ArduConfigurator</a> by j-w9 (GPL-3.0). Most of the
              configurator&apos;s foundation, including the MAVLink stack, parameter handling and setup tools, comes from that project.
            </li>
            <li>
              Built for <a href={LINKS.ardupilot} target="_blank" rel="noreferrer">ArduPilot</a>. Parameter descriptions come from the ArduPilot
              project and its contributors.
            </li>
          </ul>
          <p className="about-dialog__note">Ardutoolbox is an independent project. It is not made or endorsed by ArduPilot or by ArduConfigurator&apos;s author.</p>
        </section>

        <button type="button" className="about-dialog__close" onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body
  )
}
