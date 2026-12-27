import { basename, resolve, sep } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'

import type { VehicleType } from '@arduconfig/firmware-flash'

import { createDesktopWebPreferences } from './electron-window-options.js'
import { listBoardFirmware, listDronecanNodeFirmware, downloadFirmwareApj, firmwareIndex } from './firmware-fetch.js'
import { NativeSocketManager, type SocketOpenOptions } from './native-socket-manager.js'
import { confinedExistingPath } from './save-path.js'
import { noteRunVersion, scheduleUpdateCheck, takeWhatsNew } from './auto-update.js'
import { isDfuBootloader, PickedUsbDevices, usbDeviceLabel } from './usb-picker.js'
import { startHostedWebUi, type HostedWebUi } from './web-ui-server.js'

const DESKTOP_DEV_SERVER_URL = process.env.ARDUCONFIG_DESKTOP_DEV_SERVER_URL
const DESKTOP_DEVTOOLS = process.env.ARDUCONFIG_DESKTOP_DEVTOOLS === '1'
// Preload is bundled to CommonJS (preload.cjs): Electron loads preload scripts
// as CJS, so the tsc ESM output (preload.js) silently fails to load and the
// whole context bridge goes missing. See the esbuild step in package.json.
const PRELOAD_PATH = fileURLToPath(new URL('./preload.cjs', import.meta.url))

let hostedWebUi: HostedWebUi | undefined
const socketManager = new NativeSocketManager()

app.name = 'Ardutoolbox'

void app.whenReady().then(async () => {
  noteRunVersion()
  ipcMain.handle('desktop:whats-new', async () => takeWhatsNew())
  registerDesktopSnapshotFileHandlers()
  registerDesktopFirmwareHandlers()
  registerDesktopSocketHandlers()
  hostedWebUi = DESKTOP_DEV_SERVER_URL ? undefined : await startHostedWebUi()
  await createMainWindow(hostedWebUi?.url ?? DESKTOP_DEV_SERVER_URL ?? 'http://127.0.0.1:4173')
  scheduleUpdateCheck(
    () => BrowserWindow.getAllWindows()[0],
    async () => {
      // Let go of the serial port, the sockets and the UI port, then wait a
      // moment so the OS has released them before the new copy starts.
      preparingInstall = true // closing the windows must not quit before the installer is started
      for (const window of BrowserWindow.getAllWindows()) window.destroy()
      await socketManager.closeAll().catch(() => {})
      await hostedWebUi?.close().catch(() => {})
      hostedWebUi = undefined
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }
  )

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow(hostedWebUi?.url ?? DESKTOP_DEV_SERVER_URL ?? 'http://127.0.0.1:4173')
    }
  })
})

let preparingInstall = false

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !preparingInstall) {
    app.quit()
  }
})

app.on('before-quit', () => {
  void hostedWebUi?.close().catch(() => {})
  void socketManager.closeAll().catch(() => {})
})

async function createMainWindow(startUrl: string): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    title: 'Ardutoolbox',
    autoHideMenuBar: true,
    backgroundColor: '#0b1014',
    webPreferences: createDesktopWebPreferences(PRELOAD_PATH)
  })

  configurePermissions(window)

  const appOrigin = (() => {
    try {
      return new URL(startUrl).origin
    } catch {
      return undefined
    }
  })()

  window.webContents.setWindowOpenHandler(({ url }) => {
    // Only hand http(s) to the OS. Without a scheme allow-list, content
    // (a future XSS, or proxy/manifest-driven markup) could open
    // file:// / smb:// / ms-msdt: / custom-protocol URLs — a classic
    // Electron openExternal → local-code/protocol-handler abuse vector.
    let scheme = ''
    try {
      scheme = new URL(url).protocol
    } catch {
      scheme = ''
    }
    if (scheme === 'https:' || scheme === 'http:') {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  // Keep the main window pinned to the trusted loopback origin. A
  // top-level navigation away (JS sets location, a proxy/manifest
  // redirect) would otherwise host arbitrary content while the
  // preload bridge (snapshot open/save) is still exposed to it.
  const blockOffOriginNavigation = (event: { preventDefault: () => void }, url: string): void => {
    if (!appOrigin) {
      return
    }
    let targetOrigin: string | undefined
    try {
      targetOrigin = new URL(url).origin
    } catch {
      targetOrigin = undefined
    }
    if (targetOrigin !== appOrigin) {
      event.preventDefault()
    }
  }
  // The page arms a beforeunload guard while a flash is running. A browser
  // shows its own "Leave site?"; Electron instead drops the reload / close
  // silently unless this event is handled, so ask the same question here.
  // preventDefault() on this event is what LETS the unload go ahead.
  window.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning',
      buttons: ['Stay', 'Leave'],
      defaultId: 0,
      cancelId: 0,
      title: 'Ardutoolbox',
      message: 'A firmware flash is in progress.',
      detail: 'Leaving now can leave the board half written. Stay on this page until the flash and verify finish.'
    })
    if (choice === 1) event.preventDefault()
  })
  window.webContents.on('will-navigate', (event, url) => blockOffOriginNavigation(event, url))
  window.webContents.on('will-redirect', (event, url) => blockOffOriginNavigation(event, url))

  await window.loadURL(startUrl)
  window.setTitle('Ardutoolbox')

  if (DESKTOP_DEVTOOLS) {
    window.webContents.openDevTools({ mode: 'detach' })
  }

  return window
}

function configurePermissions(window: BrowserWindow): void {
  const allowedOriginPrefixes = ['http://127.0.0.1:', 'http://localhost:']

  window.webContents.session.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (permission === 'serial' || permission === 'usb') {
      return isAllowedOrigin(requestingOrigin, allowedOriginPrefixes)
    }

    return false
  })

  // navigator.serial.requestPort() has no picker in Electron: without this
  // handler the request is dropped and "Choose serial port" does nothing. The
  // list is the ports present RIGHT NOW, so a board plugged in after the app
  // started is offered too.
  window.webContents.session.on('select-serial-port', (event, portList, webContents, callback) => {
    event.preventDefault()
    const parent = BrowserWindow.fromWebContents(webContents) ?? undefined
    const label = (port: Electron.SerialPort): string =>
      [port.portName, port.displayName].filter((part, index, all) => part && all.indexOf(part) === index).join(' · ') || port.portId
    const ask = async (): Promise<string> => {
      if (portList.length === 0) {
        const options = {
          type: 'info' as const,
          buttons: ['OK'],
          title: 'Choose serial port',
          message: 'No serial port found.',
          detail: 'Plug in the flight controller (close Mission Planner or any other app using it), then click Choose serial port again.'
        }
        if (parent) await dialog.showMessageBox(parent, options)
        else await dialog.showMessageBox(options)
        return ''
      }
      const shown = portList.slice(0, 8)
      const options = {
        type: 'question' as const,
        buttons: [...shown.map(label), 'Cancel'],
        defaultId: 0,
        cancelId: shown.length,
        title: 'Choose serial port',
        message: 'Which serial port is the flight controller on?',
        detail: portList.length > shown.length ? `${portList.length - shown.length} more ports are not shown.` : undefined
      }
      const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
      return response < shown.length ? shown[response]!.portId : ''
    }
    void ask()
      .catch(() => '')
      .then((portId) => callback(portId))
  })

  // The same for navigator.usb.requestDevice(), which the .hex flash uses to
  // find a board in DFU mode: without this handler every request ends in "No
  // device selected".
  const pickedUsbDevices = new PickedUsbDevices()
  window.webContents.session.on('select-usb-device', (event, details, callback) => {
    event.preventDefault()
    const deviceList = details.deviceList.filter(isDfuBootloader)
    const ask = async (): Promise<string | undefined> => {
      if (deviceList.length === 0) {
        await dialog.showMessageBox(window, {
          type: 'info',
          buttons: ['OK'],
          title: 'Choose DFU device',
          message: 'No board in DFU mode found.',
          detail:
            'Hold the BOOT (DFU) button on the flight controller while plugging in USB, then start the flash again. ' +
            'On Windows the board also needs the WinUSB driver, which Zadig can install.'
        })
        return undefined
      }
      const shown = deviceList.slice(0, 8)
      const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        buttons: [...shown.map(usbDeviceLabel), 'Cancel'],
        defaultId: 0,
        cancelId: shown.length,
        title: 'Choose DFU device',
        message: 'Which USB device is the flight controller in DFU mode?',
        detail: deviceList.length > shown.length ? `${deviceList.length - shown.length} more devices are not shown.` : undefined
      })
      const device = shown[response]
      if (device) pickedUsbDevices.add(device)
      return device?.deviceId
    }
    void ask()
      .catch(() => undefined)
      .then((deviceId) => callback(deviceId))
  })

  window.webContents.session.setDevicePermissionHandler((details) => {
    if (!isAllowedOrigin(details.origin, allowedOriginPrefixes)) {
      return false
    }
    if (details.deviceType === 'usb') {
      return pickedUsbDevices.has(details.device as Electron.USBDevice)
    }
    return details.deviceType === 'serial'
  })
}

function isAllowedOrigin(origin: string, allowedOriginPrefixes: string[]): boolean {
  return allowedOriginPrefixes.some((prefix) => origin.startsWith(prefix))
}

function registerDesktopSnapshotFileHandlers(): void {
  ipcMain.handle('desktop:snapshots:open-file', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Open Snapshot or Library',
      properties: ['openFile'],
      filters: [
        { name: 'JSON files', extensions: ['json'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) {
      return undefined
    }

    const targetPath = result.filePaths[0]
    return {
      path: targetPath,
      name: basename(targetPath),
      contents: await readFile(targetPath, 'utf8')
    }
  })

  ipcMain.handle('desktop:snapshots:save-library', async (_event, request: DesktopSaveFileRequest) =>
    saveTextFileWithDialog(request, 'arduconfig-snapshot-library.json')
  )
  ipcMain.handle('desktop:snapshots:save-backup', async (_event, request: DesktopSaveFileRequest) =>
    saveTextFileWithDialog(request, 'arduconfig-snapshot.json')
  )
}

function registerDesktopSocketHandlers(): void {
  // Native UDP/TCP for the desktop app: the renderer can't open raw sockets, so
  // it drives a main-process UdpTransport/TcpTransport over IPC. Frames and
  // status stream back to the webContents that opened the socket.
  ipcMain.handle('desktop:socket:open', async (event, id: string, options: SocketOpenOptions) => {
    const sender = event.sender
    await socketManager.open(id, options, {
      onFrame: (frame) => {
        if (!sender.isDestroyed()) {
          sender.send('desktop:socket:frame', id, frame)
        }
      },
      onStatus: (status) => {
        if (!sender.isDestroyed()) {
          sender.send('desktop:socket:status', id, status)
        }
      }
    })
  })
  ipcMain.handle('desktop:socket:send', async (_event, id: string, frame: Uint8Array) => {
    await socketManager.send(id, frame)
  })
  ipcMain.handle('desktop:socket:close', async (_event, id: string) => {
    await socketManager.close(id)
  })
}

function registerDesktopFirmwareHandlers(): void {
  // The desktop main process can reach firmware.ardupilot.org directly (no
  // CORS), so it serves the renderer a board-filtered firmware list + the
  // chosen .apj bytes — the browser can't do either.
  ipcMain.handle('desktop:firmware:list', async (_event, boardId: number, vehicletype?: string) =>
    listBoardFirmware(boardId, vehicletype as VehicleType | undefined)
  )
  // AP_Periph firmware for a DroneCAN node, matched by its board id.
  ipcMain.handle('desktop:firmware:list-dronecan', async (_event, boardId: number) =>
    listDronecanNodeFirmware(boardId)
  )
  ipcMain.handle('desktop:firmware:download', async (_event, url: string) => downloadFirmwareApj(url))
  // The Flash tab finder's index: every current .apj build, compact rows.
  ipcMain.handle('desktop:firmware:index', async () => firmwareIndex())
}

interface DesktopSaveFileRequest {
  title: string
  suggestedName: string
  contents: string
  existingPath?: string
}

// Resolve symlinks on an already path-confined target and re-check it stays
// within the allowed roots, so a symlink planted inside Documents can't
// redirect a re-save outside them. A path that doesn't exist yet has no
// symlink to resolve and passes through unchanged.
function realpathConfined(target: string | undefined, roots: string[]): string | undefined {
  if (!target) {
    return undefined
  }
  let real: string
  try {
    real = realpathSync(target)
  } catch {
    return target
  }
  const confined = roots.some((root) => {
    const base = resolve(root)
    return real === base || real.startsWith(base + sep)
  })
  return confined ? real : undefined
}

async function saveTextFileWithDialog(
  request: DesktopSaveFileRequest,
  fallbackName: string
): Promise<{ path: string; name: string } | undefined> {
  const roots = [app.getPath('documents'), app.getPath('userData')]
  const targetPath =
    realpathConfined(confinedExistingPath(request.existingPath, roots), roots) ||
    (
      await dialog.showSaveDialog({
        title: request.title,
        defaultPath: request.suggestedName.trim() || fallbackName,
        filters: [
          { name: 'JSON files', extensions: ['json'] },
          { name: 'All files', extensions: ['*'] }
        ]
      })
    ).filePath

  if (!targetPath) {
    return undefined
  }

  await writeFile(targetPath, request.contents, 'utf8')
  return {
    path: targetPath,
    name: basename(targetPath)
  }
}
