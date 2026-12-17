// Sidebar icons: one small symbol per tab, beside its label.
//
// Drawn for Ardutoolbox on a 24-unit grid with a 2-unit round stroke (GPL-3.0, like the rest of this app).
// Pure inline markup, no icon dependency.

import type { ReactElement } from 'react'

const ICON_MARKUP: Record<string, string> = {
  'status': '<rect x="3" y="4" width="18" height="13" rx="2" /> <path d="M6 11h3l2-4 3 7 2-3h2" /> <path d="M9 21h6" />',
  'flash': '<rect x="6" y="6" width="12" height="12" rx="2" /> <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /> <path d="M12 9v5M10 12.5l2 2 2-2" />',
  'setup': '<circle cx="7" cy="7" r="3" /> <circle cx="17" cy="17" r="3" /> <path d="M10 7h11M3 17h11" />',
  'ports': '<rect x="3" y="8" width="18" height="10" rx="2" /> <path d="M7 8V5h4v3M13 8V5h4v3" /> <path d="M7 13h.01M12 13h.01M17 13h.01" />',
  'inputs': '<rect x="3" y="3" width="18" height="18" rx="4" /> <circle cx="12" cy="12" r="3" /> <path d="M12 3v4M12 17v4M3 12h4M17 12h4" />',
  'modes': '<rect x="9" y="2" width="6" height="20" rx="3" /> <circle cx="12" cy="12" r="2" /> <path d="M4 6h2M4 12h2M4 18h2M18 6h2M18 12h2M18 18h2" />',
  'outputs': '<rect x="3" y="5" width="8" height="14" rx="2" /> <path d="M11 12h10M17 8l4 4-4 4" />',
  'failsafe': '<circle cx="12" cy="12" r="9" /> <circle cx="12" cy="12" r="3.5" /> <path d="m5.6 5.6 3.9 3.9M14.5 14.5l3.9 3.9M18.4 5.6l-3.9 3.9M9.5 14.5l-3.9 3.9" />',
  'battery': '<rect x="2" y="7" width="17" height="10" rx="2" /> <path d="M22 11v2M6 10v4M10 10v4M14 10v4" />',
  'peripherals': '<circle cx="12" cy="12" r="2" /> <path d="M12 14v8M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10M4 4a12 12 0 0 0 0 16M20 4a12 12 0 0 1 0 16" />',
  'osd': '<rect x="2" y="4" width="20" height="14" rx="2" /> <path d="M6 9h5M6 13h8M16 9h2" /> <path d="M8 21h8" />',
  'mixer': '<path d="M3 6h5l8 12h5M3 18h5l2-3M14 9l2-3h5" />',
  'tuning': '<path d="M4 18a8 8 0 1 1 16 0" /> <path d="m12 18 4-6" /> <path d="M12 6v1M6 9l1 1M18 9l-1 1" />',
  'logs': '<path d="M3 3v18h18" /> <path d="m7 15 4-5 3 3 5-7" />',
  'parameters': '<path d="M4 6h16M4 12h16M4 18h16" /> <circle cx="9" cy="6" r="1.5" /> <circle cx="15" cy="12" r="1.5" /> <circle cx="7" cy="18" r="1.5" />',
  'bus': '<path d="M3 12h18" /> <path d="M6 12V6M12 12V6M18 12V6M9 12v6M15 12v6" />',
  'wand': '<path d="m4 20 11-11" /> <path d="m13 5 2-2 6 6-2 2z" /> <path d="M6 4v3M4.5 5.5h3M18 16v3M16.5 17.5h3" />',
  'folder': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />',
  'scan': '<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4" /> <circle cx="12" cy="12" r="3" />',
  'info': '<circle cx="12" cy="12" r="9" /> <path d="M12 11v6M12 7.5v.01" />',
  'globe': '<circle cx="12" cy="12" r="9" /> <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />',
  'code': '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />',
}

const VIEW_ICON: Record<string, string> = {
  'setup': 'status',
  'guided-setup': 'wand',
  'config': 'setup',
  'peripherals': 'peripherals',
  'calibration': 'setup',
  'ports': 'ports',
  'receiver': 'inputs',
  'modes': 'modes',
  'motors': 'outputs',
  'servos': 'outputs',
  'power': 'battery',
  'failsafe': 'failsafe',
  'osd': 'osd',
  'vtx': 'osd',
  'tuning': 'tuning',
  'presets': 'parameters',
  'snapshots': 'logs',
  'logs': 'logs',
  'parameters': 'parameters',
  'can': 'bus',
  'networking': 'globe',
  'files': 'folder',
  'lua': 'code',
  'flash': 'flash',
  'elrs-flash': 'flash',
  'rc-mixer': 'mixer',
  'mavlink-inspector': 'scan',
  'ai-assistant': 'wand',
  'about': 'info',
}

/** The tab's icon (a neutral dot for a tab without one). Decorative: the label names the tab. */
export function NavIcon({ viewId }: { viewId: string }): ReactElement {
  const markup = ICON_MARKUP[VIEW_ICON[viewId] ?? '']
  return (
    <svg
      className="workspace-nav__icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      // Static path data from the table above -- never user input.
      dangerouslySetInnerHTML={{ __html: markup ?? '<circle cx="12" cy="12" r="2" />' }}
    />
  )
}
