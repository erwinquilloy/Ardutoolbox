import { Capacitor, registerPlugin } from '@capacitor/core'

import { installAndroidSerial } from './android-serial'
import { checkForAndroidUpdate } from './android-update'
import { installAndroidUsb } from './android-usb'
import type { DesktopSocketApi, DesktopSocketOpenOptions } from './desktop-bridge'

// Android app (Capacitor): installs the same `window.arduconfigDesktop.socket`
// bridge the desktop app has, backed by the NativeSockets plugin (UDP / TCP in
// Java). The rest of the web app then treats it exactly like the desktop's
// native sockets. In a normal browser, or the desktop app, this does nothing.

interface ListenerHandle {
  remove: () => Promise<void>
}

interface NativeSocketsPlugin {
  open(options: DesktopSocketOpenOptions & { id: string }): Promise<void>
  send(options: { id: string; data: string }): Promise<void>
  close(options: { id: string }): Promise<void>
  addListener(event: 'frame', listener: (event: { id: string; data: string }) => void): Promise<ListenerHandle>
  addListener(event: 'status', listener: (event: { id: string; status: unknown }) => void): Promise<ListenerHandle>
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export function installAndroidBridge(): void {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform() || window.arduconfigDesktop) {
    return
  }
  // The app is bundled, so a web service worker only risks serving a stale copy.
  void navigator.serviceWorker?.getRegistrations().then((registrations) => registrations.forEach((r) => void r.unregister()))
  void globalThis.caches?.keys().then((keys) => keys.forEach((key) => void globalThis.caches.delete(key)))
  // Android's file picker greys out files whose MIME type it does not know (.apj,
  // .param, .bin ...) when an input says accept=".apj". Offer every file instead;
  // the pages read the file whatever it is called.
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target
      if (target instanceof HTMLInputElement && target.type === 'file' && target.accept) {
        target.accept = '*/*'
      }
    },
    true
  )
  installAndroidUsb()
  installAndroidSerial()
  // Tell the operator when a newer APK is on GitHub (once per launch, silent on failure).
  window.addEventListener('load', () => window.setTimeout(() => void checkForAndroidUpdate(), 2500))
  const plugin = registerPlugin<NativeSocketsPlugin>('NativeSockets')
  const frameSinks = new Map<string, (frame: Uint8Array) => void>()
  const statusSinks = new Map<string, (status: unknown) => void>()
  void plugin.addListener('frame', (event) => frameSinks.get(event.id)?.(fromBase64(event.data)))
  void plugin.addListener('status', (event) => statusSinks.get(event.id)?.(event.status))

  const socket: DesktopSocketApi = {
    open: (id, options) => plugin.open({ id, ...options }),
    send: (id, frame) => plugin.send({ id, data: toBase64(frame) }),
    close: (id) => plugin.close({ id }),
    subscribe: (id, onFrame, onStatus) => {
      frameSinks.set(id, onFrame)
      statusSinks.set(id, onStatus)
      return () => {
        frameSinks.delete(id)
        statusSinks.delete(id)
      }
    }
  }

  // Files: the page's own picker / download, which the Android WebView serves.
  const pickTextFile = (): Promise<{ path: string; name: string; contents: string } | undefined> =>
    new Promise((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.json,application/json'
      input.onchange = async () => {
        const file = input.files?.[0]
        resolve(file ? { path: file.name, name: file.name, contents: await file.text() } : undefined)
      }
      input.oncancel = () => resolve(undefined)
      input.click()
    })
  const saveTextFile = async (request: { suggestedName: string; contents: string }): Promise<{ path: string; name: string } | undefined> => {
    const url = URL.createObjectURL(new Blob([request.contents], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = request.suggestedName
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return { path: request.suggestedName, name: request.suggestedName }
  }

  window.arduconfigDesktop = {
    platform: 'android',
    openSnapshotFile: pickTextFile,
    saveSnapshotLibrary: saveTextFile,
    saveSnapshotBackup: saveTextFile,
    socket
  }
}

installAndroidBridge()
