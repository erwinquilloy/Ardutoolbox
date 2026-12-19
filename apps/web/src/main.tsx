import React from 'react'
import ReactDOM from 'react-dom/client'

// Side-effect import, first: installs the Android socket bridge before any
// module reads `window.arduconfigDesktop` at load time.
import './android-bridge'
import { App } from './App'
import { ErrorBoundary } from './error-boundary'
import { registerServiceWorker } from './sw-update'
import { applyTheme, getStoredTheme } from './theme'
import './styles.css'

// Apply the persisted UI theme before React renders so there's no dark→light
// repaint on load for light-mode users.
applyTheme(getStoredTheme())

// Register the service worker so the browser can offer "Install
// ArduConfigurator" and the built app shell boots from cache when
// offline. Skipped on localhost (vite dev) — see sw-update.ts.
if (!window.arduconfigDesktop || window.arduconfigDesktop.platform !== 'android') {
  registerServiceWorker()
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
