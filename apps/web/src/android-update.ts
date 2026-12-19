// Update notice for the Android app. The pages are bundled in the APK, so there
// is no service worker to fetch a newer version: instead, once per launch, ask
// GitHub for the latest release and, if it is newer than this build, show a
// banner with a button that hands the APK download to the phone's browser.
// Android then installs it over the old copy (same signing key). Everything
// fails silently: no network, rate limit or an odd reply simply shows nothing.

import { APP_VERSION } from './build-info'

const LATEST_RELEASE_URL = 'https://api.github.com/repos/erwinquilloy/Ardutoolbox/releases/latest'
const DISMISSED_KEY = 'ardutoolbox.android.dismissedUpdate'

/** True when `a` is a newer dotted version than `b` (numeric parts only). */
export function isNewerVersion(a: string, b: string): boolean {
  const parse = (v: string): number[] => v.replace(/^v/i, '').split('.').map((p) => Number.parseInt(p, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

interface ReleaseInfo {
  tag_name?: string
  html_url?: string
  assets?: Array<{ name?: string; browser_download_url?: string }>
}

function showBanner(version: string, url: string): void {
  const bar = document.createElement('div')
  bar.setAttribute('role', 'status')
  bar.setAttribute('data-testid', 'android-update-banner')
  bar.style.cssText =
    'position:fixed;left:0;right:0;top:0;z-index:2147483000;display:flex;gap:10px;align-items:center;' +
    'padding:calc(env(safe-area-inset-top,0px) + 10px) 12px 10px;background:#1d3a14;color:#e8f6df;' +
    'font:600 14px/1.3 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.5)'

  const text = document.createElement('span')
  text.style.flex = '1'
  text.textContent = `Ardutoolbox ${version} is available (you have ${APP_VERSION}).`

  const get = document.createElement('button')
  get.type = 'button'
  get.textContent = 'Download'
  get.style.cssText = 'background:#8bc34a;color:#10200a;border:0;border-radius:8px;padding:8px 14px;font:700 14px system-ui'
  get.addEventListener('click', () => {
    window.location.href = url
  })

  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = 'Later'
  close.style.cssText = 'background:transparent;color:#e8f6df;border:1px solid #6e8f5a;border-radius:8px;padding:8px 12px;font:600 14px system-ui'
  close.addEventListener('click', () => {
    try {
      localStorage.setItem(DISMISSED_KEY, version)
    } catch {
      // storage unavailable: the banner just returns next launch
    }
    bar.remove()
  })

  bar.append(text, get, close)
  document.body.appendChild(bar)
}

export async function checkForAndroidUpdate(): Promise<void> {
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 8000)
    const response = await fetch(LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal
    })
    window.clearTimeout(timer)
    if (!response.ok) return
    const release = (await response.json()) as ReleaseInfo
    const version = (release.tag_name ?? '').replace(/^v/i, '')
    if (!version || !isNewerVersion(version, APP_VERSION)) return
    if (localStorage.getItem(DISMISSED_KEY) === version) return
    const apk = release.assets?.find((asset) => asset.name?.toLowerCase().endsWith('.apk'))
    const url = apk?.browser_download_url ?? release.html_url
    if (!url) return
    showBanner(version, url)
  } catch {
    // offline, blocked or malformed: no banner
  }
}
