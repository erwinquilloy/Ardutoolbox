// "What's new": the desktop app's release notes, shown once after an update.
//
// The desktop main process decides when (it remembers the last version that
// ran, see apps/desktop/src/auto-update.ts) and answers only once per update,
// so this component just asks on mount and shows what it gets. The web app has
// no bridge and never shows it.

import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { getDesktopBridge, type DesktopWhatsNew } from '../desktop-bridge'

// One ask per page load (React StrictMode mounts effects twice in development).
let asked = false

export function WhatsNewOnUpdate() {
  const [whatsNew, setWhatsNew] = useState<DesktopWhatsNew | undefined>()

  useEffect(() => {
    const bridge = getDesktopBridge()
    if (asked || !bridge?.whatsNew) return
    asked = true
    void bridge
      .whatsNew()
      .then((value) => setWhatsNew(value))
      .catch(() => undefined)
  }, [])

  return whatsNew ? <WhatsNewDialog whatsNew={whatsNew} onClose={() => setWhatsNew(undefined)} /> : null
}

export function WhatsNewDialog({ whatsNew, onClose }: { whatsNew: DesktopWhatsNew; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="about-dialog__backdrop" onClick={onClose} data-testid="whats-new-dialog">
      <div
        className="about-dialog whats-new-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`What's new in Ardutoolbox ${whatsNew.version}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="about-dialog__head">
          <img src="/ardutoolbox-logo.png" alt="" width={56} height={56} />
          <div>
            <h2>Updated to {whatsNew.version}</h2>
            <p>What&apos;s new in this version.</p>
          </div>
        </header>

        <div className="whats-new-dialog__notes" data-testid="whats-new-notes">
          {whatsNew.notes ? renderNotes(whatsNew.notes) : <p>The release notes could not be loaded.</p>}
        </div>

        <p className="about-dialog__note">
          <a href={whatsNew.url} target="_blank" rel="noreferrer">
            Release page on GitHub
          </a>
        </p>
        <button type="button" className="about-dialog__close" onClick={onClose} data-testid="whats-new-close">
          Close
        </button>
      </div>
    </div>,
    document.body
  )
}

/** The small Markdown the release notes use: headings, bold lines, bullets, **bold**, `code`, [links](url). */
export function renderNotes(markdown: string): ReactNode[] {
  const blocks: ReactNode[] = []
  let bullets: string[] = []
  const flush = () => {
    if (bullets.length === 0) return
    const items = bullets
    bullets = []
    blocks.push(
      <ul key={`ul-${blocks.length}`}>
        {items.map((item, index) => (
          <li key={index}>{inline(item)}</li>
        ))}
      </ul>
    )
  }
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd()
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)
    if (bullet) {
      bullets.push(bullet[1]!)
      continue
    }
    flush()
    if (line.trim() === '') continue
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    // The notes' first "## Ardutoolbox x.y.z" repeats the dialog title.
    if (heading && blocks.length === 0 && /^Ardutoolbox\s/i.test(heading[1]!)) continue
    const boldLine = /^\*\*(.+)\*\*$/.exec(line.trim())
    if (heading || boldLine) blocks.push(<h3 key={`h-${blocks.length}`}>{inline((heading ?? boldLine)![1]!)}</h3>)
    else blocks.push(<p key={`p-${blocks.length}`}>{inline(line)}</p>)
  }
  flush()
  return blocks
}

function inline(text: string): ReactNode {
  const parts: ReactNode[] = []
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const key = parts.length
    if (match[1] !== undefined) parts.push(<strong key={key}>{match[1]}</strong>)
    else if (match[2] !== undefined) parts.push(<code key={key}>{match[2]}</code>)
    else
      parts.push(
        <a key={key} href={match[4]} target="_blank" rel="noreferrer">
          {match[3]}
        </a>
      )
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <Fragment>{parts}</Fragment>
}
