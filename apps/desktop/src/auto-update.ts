// Update check on start-up.
//
// Installed copy (NSIS): electron-updater reads latest.yml from the newest
// GitHub release, downloads the new installer in the background and asks to
// restart; "Later" installs it when the app quits.
//
// Portable copy (the zip of win-unpacked): it cannot replace itself, so it only
// asks GitHub for the newest release and offers the download page.
//
// Every failure is quiet: no network, GitHub rate limit or a release without
// latest.yml must never get in the way of using the app.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { app, dialog, shell, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'

const OWNER = 'erwinquilloy'
const REPO = 'Ardutoolbox'
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases/latest`
const START_DELAY_MS = 8000

/** NSIS leaves its uninstaller next to the exe; the portable zip has none. */
function isInstalledCopy(): boolean {
  if (process.platform !== 'win32') return false
  return existsSync(join(dirname(process.execPath), `Uninstall ${app.getName()}.exe`))
}

/** 0.1.10 > 0.1.9; a pre-release suffix is ignored. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const parse = (value: string) =>
    value
      .replace(/^v/i, '')
      .split(/[-+]/)[0]!
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0)
  const a = parse(candidate)
  const b = parse(current)
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0)
    if (diff !== 0) return diff > 0
  }
  return false
}

/**
 * Runs before the installer takes over: the caller closes the windows (which
 * releases a Web Serial port), the sockets and the local web server, and waits
 * for them. Without it the new copy starts while the old one still holds the
 * COM port or the fixed UI port, and cannot connect until restarted.
 */
let beforeInstall: (() => Promise<void>) | undefined

function startInstalledUpdater(getWindow: () => BrowserWindow | undefined): void {
  const { autoUpdater } = electronUpdater
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('error', (error) => {
    console.warn('[update] check failed:', error instanceof Error ? error.message : error)
  })
  autoUpdater.on('update-downloaded', (info) => {
    const window = getWindow()
    const options = {
      type: 'info' as const,
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update ready',
      message: `Ardutoolbox ${info.version} is ready to install.`,
      detail: 'Restart now to update, or choose Later and it installs when you close Ardutoolbox.'
    }
    const answer = window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)
    void answer.then(({ response }) => {
      if (response !== 0) return
      void (beforeInstall?.() ?? Promise.resolve())
        .catch(() => {})
        .then(() => autoUpdater.quitAndInstall())
    })
  })
  void autoUpdater.checkForUpdates().catch(() => {})
}

async function notifyPortableUpdate(getWindow: () => BrowserWindow | undefined): Promise<void> {
  try {
    const response = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Ardutoolbox' }
    })
    if (!response.ok) return
    const release = (await response.json()) as { tag_name?: string; html_url?: string }
    if (!release.tag_name || !isNewerVersion(release.tag_name, app.getVersion())) return
    const window = getWindow()
    const options = {
      type: 'info' as const,
      buttons: ['Download', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update available',
      message: `Ardutoolbox ${release.tag_name.replace(/^v/i, '')} is available.`,
      detail: `You have ${app.getVersion()}. This copy is the portable one, so download the new version and replace it.`
    }
    const { response: choice } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
    if (choice === 0) await shell.openExternal(release.html_url ?? RELEASES_URL)
  } catch (error) {
    console.warn('[update] portable check failed:', error instanceof Error ? error.message : error)
  }
}

/** Call once the main window exists. Does nothing in development. */
export function scheduleUpdateCheck(getWindow: () => BrowserWindow | undefined, prepareForInstall?: () => Promise<void>): void {
  beforeInstall = prepareForInstall
  if (!app.isPackaged || process.env.ARDUCONFIG_NO_UPDATE_CHECK === '1') return
  setTimeout(() => {
    if (isInstalledCopy()) startInstalledUpdater(getWindow)
    else void notifyPortableUpdate(getWindow)
  }, START_DELAY_MS)
}

// ---------------------------------------------------------------- what's new
// After an update the installed copy shows the new version's release notes
// once. The last version that ran is kept in userData; a first install (no
// file yet) and the portable copy show nothing. The file is rewritten at
// start-up, so the notes never come back on a later start.

const LAST_RUN_FILE = 'last-run-version.txt'
let pendingWhatsNew: string | undefined

/** Call once at start-up, before the window loads. */
export function noteRunVersion(): void {
  if (!app.isPackaged) return
  const file = join(app.getPath('userData'), LAST_RUN_FILE)
  let previous: string | undefined
  try {
    previous = readFileSync(file, 'utf8').trim() || undefined
  } catch {
    previous = undefined
  }
  const current = app.getVersion()
  if (previous !== current) {
    try {
      writeFileSync(file, current)
    } catch (error) {
      console.warn('[update] could not record the version:', error instanceof Error ? error.message : error)
    }
  }
  if (previous && isInstalledCopy() && isNewerVersion(current, previous)) pendingWhatsNew = current
}

export interface WhatsNew {
  version: string
  /** The release notes (Markdown), when GitHub answered. */
  notes?: string
  url: string
}

/** The notes to show after an update, once: later calls return undefined. */
export async function takeWhatsNew(): Promise<WhatsNew | undefined> {
  const version = pendingWhatsNew
  pendingWhatsNew = undefined
  if (!version) return undefined
  const url = `https://github.com/${OWNER}/${REPO}/releases/tag/v${version}`
  try {
    const response = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/v${version}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Ardutoolbox' },
      signal: AbortSignal.timeout(8000)
    })
    if (response.ok) {
      const release = (await response.json()) as { body?: string; html_url?: string }
      return { version, notes: release.body?.trim() || undefined, url: release.html_url ?? url }
    }
  } catch (error) {
    console.warn('[update] release notes unavailable:', error instanceof Error ? error.message : error)
  }
  return { version, url }
}
