// Ardutoolbox mark: a flying wing seen from above with its elevons picked out in the accent colour.
// Pure inline SVG with currentColor so it inverts with the theme (.app-header__mark sets color from --text).

export function AppHeaderLogo() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M24 8 44 33l-6 3-6-2.4L24 38l-8-4.4-6 2.4-6-3Z" fill="currentColor" fillOpacity="0.92" />
      <path d="M8.4 33.6 15.6 36.2 20.6 34.6 17 32Z" fill="var(--accent)" />
      <path d="M39.6 33.6 32.4 36.2 27.4 34.6 31 32Z" fill="var(--accent)" />
      <path d="M24 14v17" stroke="var(--surface-200)" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.55" />
    </svg>
  )
}
