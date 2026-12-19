// While firmware is being written, nothing else in the app may be touched:
// a stray click on another tab, a Disconnect chip or an Apply bar would drop
// the link or start a second write under the flasher. `inert` removes the
// parts outside the flasher from clicks, keyboard focus and assistive tech in
// one go; it is applied to the DOM nodes (the header, sidebar, draft bar,
// status bar and the Wizard's return bar) and lifted the moment the flash and
// its verify step have finished, or failed.

import { useEffect } from 'react'

import { useUnloadGuard } from './use-unload-guard'

const LOCKED_SELECTOR = 'main.app-shell > :not(.workspace-layout), .workspace-sidebar, .setup-return-wrap'

export function useFlashLock(locked: boolean): void {
  // A refresh or close mid-flash asks first; choosing Stay drops it.
  useUnloadGuard(locked)

  useEffect(() => {
    if (!locked || typeof document === 'undefined') {
      return undefined
    }
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(LOCKED_SELECTOR))
    for (const node of nodes) {
      node.setAttribute('inert', '')
    }
    document.body.classList.add('flash-locked')
    return () => {
      for (const node of nodes) {
        node.removeAttribute('inert')
      }
      document.body.classList.remove('flash-locked')
    }
  }, [locked])
}
