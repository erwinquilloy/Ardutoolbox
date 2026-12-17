// The workspace sidebar (tab rail). A dumb presentational component (the
// established sections/ pattern): it imports no runtime / transport / MAVLink
// modules — App passes the visible nav descriptors and an onSelectView
// callback, and this renders the rail.
//
// It is ONLY the rail now. The identity caption and the Active Baseline panel
// that used to sit above it were removed: see the comment in the body.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppViewId } from '@arduconfig/param-metadata'
import { NavIcon } from './nav-icons'
import { AboutDialog } from './AboutDialog'
import { APP_VERSION } from '../build-info'
import { StatusBadge } from '@arduconfig/ui-kit'

import type { AppViewDescriptor } from '../app-types'

export interface WorkspaceSidebarProps {
  visibleAppViews: readonly AppViewDescriptor[]
  activeViewId: AppViewId
  onSelectView: (id: AppViewId) => void
  /** The Find-a-setting box, above the rail (sections/FeatureSearch.tsx). */
  searchSlot?: ReactNode
}

// Ardutoolbox orders the rail as a journey with headings: look at the aircraft, get it ready to fly, wire and
// configure the hardware, tune it, then keep a record and update firmware. A view not listed here falls into "More",
// so a tab added later is never lost.
const NAV_GROUPS: { label: string; ids: readonly string[] }[] = [
  { label: 'Start', ids: ['setup', 'flash', 'elrs-flash', 'guided-setup', 'config'] },
  { label: 'Ports', ids: ['ports'] },
  { label: 'Get ready to fly', ids: ['receiver', 'modes', 'motors', 'failsafe', 'power'] },
  { label: 'Hardware', ids: ['servos', 'peripherals', 'osd', 'rc-mixer'] },
  { label: 'Tune', ids: ['tuning'] },
  { label: 'Records', ids: ['logs', 'parameters', 'files', 'can'] }
]

// Logs is not a page of this app: it opens the Ardutoolbox Log Analyzer, which runs in the browser on the tools site.
const LOG_ANALYZER_URL = 'https://erwinquilloy.github.io/ardupilot-tools/log-analyzer.html'

// Ardutoolbox's own tab names.
const NAV_LABELS: Record<string, string> = { 'guided-setup': 'Wizard', files: 'MavFTP', can: 'CAN Bus', flash: 'Firmware Flasher', motors: 'Outputs', receiver: 'Inputs' }

function groupViews(views: readonly AppViewDescriptor[]) {
  const placed = new Set<string>()
  const groups = NAV_GROUPS.map((group) => {
    const items = group.ids.flatMap((id) => views.filter((view) => view.id === id))
    items.forEach((view) => placed.add(view.id))
    return { label: group.label, items }
  })
  const rest = views.filter((view) => !placed.has(view.id))
  if (rest.length > 0) groups.push({ label: 'More', items: rest })
  return groups.filter((group) => group.items.length > 0)
}

export function WorkspaceSidebar({ visibleAppViews, activeViewId, onSelectView, searchSlot }: WorkspaceSidebarProps) {
  const asideRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = asideRef.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const apply = () => {
      document.documentElement.style.setProperty('--mobile-nav-height', `${Math.round(node.getBoundingClientRect().height)}px`)
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const [aboutOpen, setAboutOpen] = useState(false)

  return (
    <aside ref={asideRef} className="workspace-sidebar">
      <div className="workspace-sidebar__shell">
        {searchSlot}
        {/* The sidebar used to open with a "Connected Tabs" caption naming the
            vehicle and transport, and an Active Baseline panel. Both were
            saying something already on screen: the header carries the vehicle,
            the battery and the transport picker, the status bar carries the
            link state, and the Snapshots NAV ITEM already badges the drift
            count ("3 diff" / "5 saved", with tone) — which was this panel's one
            job that the Snapshots tab itself does not do while you are on
            another tab. The detail lives in Snapshots. */}

        <nav className="workspace-nav workspace-nav--flat" aria-label="Configurator tabs">
          {groupViews(visibleAppViews).map((group) => (
            <div key={group.label} className="workspace-nav__group" role="group" aria-label={group.label}>
              {group.items.map((view) => view.id === 'logs' ? (
                <a
                  key={view.id}
                  data-testid="view-button-logs"
                  className="workspace-nav__item workspace-nav__item--tab"
                  href={LOG_ANALYZER_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open the Log Analyzer (new tab)"
                >
                  <NavIcon viewId={view.id} />
                  <span className="workspace-nav__item-copy">
                    <strong>Log Analyzer ↗</strong>
                  </span>
                </a>
              ) : (
                <button
                  key={view.id}
                  type="button"
                  data-testid={`view-button-${view.id}`}
                  className={`workspace-nav__item workspace-nav__item--tab${view.id === activeViewId ? ' is-active' : ''}`}
                  onClick={() => onSelectView(view.id)}
                >
                  {/* A symbol, not a letter code ("CFG"): it reads at a glance. */}
                  <NavIcon viewId={view.id} />
                  <span className="workspace-nav__item-copy">
                    <strong>{NAV_LABELS[view.id] ?? view.label}</strong>
                  </span>
                  {/* The rail stays quiet: badges live in the active-view header, not
                      here. Guided Setup is the one exception, for its "beta"
                      under-development flag.

                      A Snapshots drift badge was tried and removed. It read as the
                      one thing the deleted Active Baseline panel did that the
                      Snapshots tab cannot — tell you about drift while you are
                      elsewhere — but a count like "94 diff" is wider than the rail
                      has room for, so it sat on top of the label. Drift is on the
                      Snapshots tab, which is where you act on it. */}
                  {view.id === 'guided-setup' && view.badge ? (
                    <span className="workspace-nav__badge">
                      <StatusBadge tone={view.tone}>{view.badge}</StatusBadge>
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}
          <div className="workspace-nav__group">
            <button type="button" data-testid="about-button" className="workspace-nav__item workspace-nav__item--tab" onClick={() => setAboutOpen(true)}>
              <NavIcon viewId="about" />
              <span className="workspace-nav__item-copy">
                <strong>About</strong>
              </span>
            </button>
          </div>
        </nav>
      </div>
      {aboutOpen ? <AboutDialog version={APP_VERSION} onClose={() => setAboutOpen(false)} /> : null}
    </aside>
  )
}
