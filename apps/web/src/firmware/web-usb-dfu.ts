// Browser glue between WebUSB (navigator.usb) and the firmware-flash package's
// transport-agnostic DfuSeDevice. When an ArduPilot board is in DFU mode it
// re-enumerates as an STM32 system-bootloader USB DFU device; this picks that
// device, claims its DFU interface, and exposes the class control transfers the
// DfuSeDevice needs. Mirrors web-serial-bootloader.ts (which does the same for
// the serial bootloader). WebUSB is Chrome/Edge-only, same as Web Serial.

import {
  DfuSeDevice,
  DfuProtectedSectorError,
  parseDfuSeMemoryLayout,
  type DfuProtectedSector,
  type DfuFlashProgress,
  type DfuUsbInterface,
  type IntelHexSegment
} from '@arduconfig/firmware-flash'

import { createDfuClock } from './dfu-clock'

// USB DFU interface descriptor (class 0xFE = application-specific, subclass 1 = DFU).
const DFU_INTERFACE_CLASS = 0xfe
const DFU_INTERFACE_SUBCLASS = 0x01
// STM32 system bootloader (ST-Microelectronics) VID — the fallback device filter.
const STM32_VENDOR_ID = 0x0483
// DFU functional descriptor type; carries wTransferSize.
const DFU_FUNCTIONAL_DESCRIPTOR = 0x21
const DEFAULT_TRANSFER_SIZE = 2048
const GET_DESCRIPTOR = 0x06
const CONFIGURATION_DESCRIPTOR = 0x0200
const STRING_DESCRIPTOR = 0x0300
const INTERFACE_DESCRIPTOR_TYPE = 0x04
const CONFIGURATION_HEADER_BYTES = 9
const MAX_CONFIGURATION_BYTES = 4096
// String languages to ask for: 0 as INAV and Betaflight do, then US English.
const STRING_LANGUAGES = [0, 0x0409]

// Minimal WebUSB shims — lib.dom's WebUSB types aren't guaranteed in this
// tsconfig, and we only touch a small slice of the surface.
interface UsbControlSetup {
  requestType: 'standard' | 'class' | 'vendor'
  recipient: 'device' | 'interface' | 'endpoint' | 'other'
  request: number
  value: number
  index: number
}
interface UsbInTransferResult {
  status?: string
  data?: DataView
}
interface UsbOutTransferResult {
  status?: string
}
interface UsbAlternateInterface {
  alternateSetting: number
  interfaceClass: number
  interfaceSubclass: number
  interfaceName?: string
}
interface UsbInterface {
  interfaceNumber: number
  alternates: UsbAlternateInterface[]
}
interface UsbConfiguration {
  interfaces: UsbInterface[]
}
interface UsbDeviceLike {
  productName?: string
  configuration?: UsbConfiguration
  open(): Promise<void>
  close(): Promise<void>
  selectConfiguration(configurationValue: number): Promise<void>
  claimInterface(interfaceNumber: number): Promise<void>
  releaseInterface(interfaceNumber: number): Promise<void>
  selectAlternateInterface(interfaceNumber: number, alternateSetting: number): Promise<void>
  controlTransferIn(setup: UsbControlSetup, length: number): Promise<UsbInTransferResult>
  controlTransferOut(setup: UsbControlSetup, data?: BufferSource): Promise<UsbOutTransferResult>
}
interface UsbLike {
  requestDevice(options: { filters: Array<{ classCode?: number; subclassCode?: number; vendorId?: number }> }): Promise<UsbDeviceLike>
}

function getUsb(): UsbLike | undefined {
  if (typeof navigator === 'undefined') {
    return undefined
  }
  return (navigator as unknown as { usb?: UsbLike }).usb
}

export function isWebUsbSupported(): boolean {
  return getUsb() !== undefined
}

/** Prompt the user to pick a DFU device. Must run inside a user gesture. */
async function requestDfuDevice(): Promise<UsbDeviceLike> {
  const usb = getUsb()
  if (!usb) {
    throw new Error('This browser does not support WebUSB. Use Chrome or Edge to flash over DFU.')
  }
  return usb.requestDevice({
    filters: [
      { classCode: DFU_INTERFACE_CLASS, subclassCode: DFU_INTERFACE_SUBCLASS },
      { vendorId: STM32_VENDOR_ID }
    ]
  })
}

interface OpenDfuInterface {
  device: UsbDeviceLike
  iface: DfuUsbInterface
  memoryLayoutName: string
  transferSize: number
  close(): Promise<void>
}

/** Find the DFU interface (preferring the internal-flash alt), claim it, and
 *  wire up class control transfers. */
async function openDfuInterface(device: UsbDeviceLike, log: (line: string) => void): Promise<OpenDfuInterface> {
  await device.open()
  if (!device.configuration) {
    await device.selectConfiguration(1)
  }
  const config = device.configuration
  let interfaceNumber: number | undefined
  let alternate: UsbAlternateInterface | undefined
  for (const candidate of config?.interfaces ?? []) {
    for (const alt of candidate.alternates) {
      if (alt.interfaceClass !== DFU_INTERFACE_CLASS || alt.interfaceSubclass !== DFU_INTERFACE_SUBCLASS) {
        continue
      }
      // Prefer the "@Internal Flash" alt setting (the one we program); fall back
      // to the first DFU alt if names aren't exposed.
      const prefersInternal = (alt.interfaceName ?? '').startsWith('@Internal Flash')
      if (alternate === undefined || prefersInternal) {
        interfaceNumber = candidate.interfaceNumber
        alternate = alt
        if (prefersInternal) {
          break
        }
      }
    }
  }
  if (interfaceNumber === undefined || alternate === undefined) {
    await device.close().catch(() => undefined)
    throw new Error('No DFU interface found on this USB device. Is the board in DFU mode (re-plugged into the bootloader)?')
  }
  // A board's bootloader does nothing but DFU. Laptop webcams and other gear
  // also carry a DFU interface, next to their own; without a flash map the flash
  // would mass-erase them, so stop before touching one.
  if (config?.interfaces.some((candidate) => candidate.alternates.some((alt) => alt.interfaceClass !== DFU_INTERFACE_CLASS))) {
    await device.close().catch(() => undefined)
    throw new Error(
      `${device.productName?.trim() || 'That USB device'} is not a flight controller in DFU mode, so nothing was written. Pick the board's bootloader (for example "STM32 BOOTLOADER").`
    )
  }
  await device.claimInterface(interfaceNumber)
  const descriptors = await readConfigurationDescriptor(device).catch((caught: unknown) => {
    log(`[dfu] could not read the configuration descriptor: ${String(caught)}`)
    return new Uint8Array(0)
  })
  // The interface name is the board's flash map. Chromium often leaves it empty
  // (the Windows desktop app does); without it the flash can only mass-erase,
  // so ask the board itself, as INAV and webdfu do.
  if (!(alternate.interfaceName ?? '').startsWith('@')) {
    const named = await readDfuAlternateNames(device, interfaceNumber, descriptors, log)
    const best = named.find((alt) => alt.interfaceName?.startsWith('@Internal Flash')) ?? named.find((alt) => alt.interfaceName?.startsWith('@'))
    if (best) {
      alternate = best
      log('[dfu] flash map read from the board (the browser gave none)')
    }
  }
  if (alternate.alternateSetting !== 0) {
    await device.selectAlternateInterface(interfaceNumber, alternate.alternateSetting)
  }

  const targetInterface = interfaceNumber
  const iface: DfuUsbInterface = {
    async controlOut(request, value, data) {
      const result = await device.controlTransferOut(
        { requestType: 'class', recipient: 'interface', request, value, index: targetInterface },
        // Feed a fresh plain ArrayBuffer (unambiguously BufferSource) — passing
        // the Uint8Array directly trips the @types/node vs lib.dom mismatch.
        data.length > 0 ? data.slice().buffer : undefined
      )
      if (result.status !== 'ok') {
        throw new Error(`DFU control OUT failed (${result.status ?? 'no status'})`)
      }
    },
    async controlIn(request, value, length) {
      const result = await device.controlTransferIn(
        { requestType: 'class', recipient: 'interface', request, value, index: targetInterface },
        length
      )
      if (result.status !== 'ok' || !result.data) {
        throw new Error(`DFU control IN failed (${result.status ?? 'no status'})`)
      }
      return new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength)
    }
  }

  const transferSize = transferSizeFrom(descriptors)
  return {
    device,
    iface,
    memoryLayoutName: alternate.interfaceName ?? '',
    transferSize,
    close: async () => {
      await device.releaseInterface(targetInterface).catch(() => undefined)
      await device.close().catch(() => undefined)
    }
  }
}

async function readDescriptor(device: UsbDeviceLike, value: number, index: number, length: number): Promise<Uint8Array> {
  const result = await device.controlTransferIn(
    { requestType: 'standard', recipient: 'device', request: GET_DESCRIPTOR, value, index },
    length
  )
  if (result.status !== 'ok' || !result.data) {
    throw new Error(`GET_DESCRIPTOR 0x${value.toString(16)} failed (${result.status ?? 'no status'})`)
  }
  return new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength)
}

/** The whole configuration descriptor: its header says how long it is. */
async function readConfigurationDescriptor(device: UsbDeviceLike): Promise<Uint8Array> {
  const header = await readDescriptor(device, CONFIGURATION_DESCRIPTOR, 0, CONFIGURATION_HEADER_BYTES)
  const total = header.length >= 4 ? header[2] | (header[3] << 8) : 0
  return readDescriptor(device, CONFIGURATION_DESCRIPTOR, 0, Math.min(Math.max(total, 255), MAX_CONFIGURATION_BYTES))
}

/** The descriptors packed one after another inside a configuration descriptor. */
function splitDescriptors(blob: Uint8Array): Uint8Array[] {
  const parts: Uint8Array[] = []
  for (let i = 0; i + 1 < blob.length && blob[i] >= 2; i += blob[i]) {
    parts.push(blob.subarray(i, i + blob[i]))
  }
  return parts
}

/** wTransferSize from the DFU functional descriptor; default 2048 (STM32). */
function transferSizeFrom(descriptors: Uint8Array): number {
  const functional = splitDescriptors(descriptors).find((part) => part[1] === DFU_FUNCTIONAL_DESCRIPTOR && part.length >= 7)
  return (functional && functional[5] | (functional[6] << 8)) || DEFAULT_TRANSFER_SIZE
}

async function readString(device: UsbDeviceLike, stringIndex: number): Promise<string> {
  let failure: unknown
  for (const language of STRING_LANGUAGES) {
    try {
      const bytes = await readDescriptor(device, STRING_DESCRIPTOR | stringIndex, language, 255)
      // Some STM32 bootloaders report a wrong bLength; never read past what arrived.
      const end = Math.min(bytes[0] ?? 0, bytes.length)
      let text = ''
      for (let i = 2; i + 1 < end; i += 2) {
        text += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8))
      }
      text = text.replace(/[^\x20-\x7e]+/g, '')
      if (text) {
        return text
      }
    } catch (caught) {
      failure = caught
    }
  }
  throw failure ?? new Error(`string ${stringIndex} is empty`)
}

/** The DFU alternates of one interface, with the names the board gives them. */
async function readDfuAlternateNames(
  device: UsbDeviceLike,
  interfaceNumber: number,
  descriptors: Uint8Array,
  log: (line: string) => void
): Promise<UsbAlternateInterface[]> {
  const alternates: UsbAlternateInterface[] = []
  for (const part of splitDescriptors(descriptors)) {
    if (part[1] !== INTERFACE_DESCRIPTOR_TYPE || part.length < 9 || part[2] !== interfaceNumber) {
      continue
    }
    const [, , , alternateSetting, , interfaceClass, interfaceSubclass, , stringIndex] = part
    if (interfaceClass !== DFU_INTERFACE_CLASS || interfaceSubclass !== DFU_INTERFACE_SUBCLASS || stringIndex === 0) {
      continue
    }
    try {
      const interfaceName = await readString(device, stringIndex)
      alternates.push({ alternateSetting, interfaceClass, interfaceSubclass, interfaceName })
    } catch (caught) {
      log(`[dfu] could not read the name of alternate ${alternateSetting}: ${String(caught)}`)
    }
  }
  return alternates
}

/**
 * Prompt for a DFU device and flash the given Intel-HEX segments to it. Must be
 * invoked from a user gesture (it calls navigator.usb.requestDevice). Returns
 * the picked device's product name for the success message.
 */
export async function flashSegmentsOverDfu(
  segments: readonly IntelHexSegment[],
  onProgress?: (progress: DfuFlashProgress) => void,
  options?: {
    fullErase?: boolean
    /**
     * Asked when the board reports that sectors this image needs are write
     * protected. Return true to attempt the flash anyway.
     *
     * A callback rather than a plain boolean so the operator sees the actual
     * sectors and decides in the moment — a pre-set "force" flag would be
     * armed long before anyone knew there was anything to force.
     */
    confirmProtectedSectors?: (protectedSectors: readonly DfuProtectedSector[]) => Promise<boolean> | boolean
    /**
     * Where the `[dfu]` field-report lines go. Defaults to console.info; the
     * Flash card's debug log passes its own sink so a user can copy them.
     */
    log?: (line: string) => void
  }
): Promise<{ deviceName: string; transferSize: number }> {
  const log = options?.log ?? ((line: string) => console.info(line))
  const device = await requestDfuDevice()
  const open = await openDfuInterface(device, log)
  // Waits run on a worker's clock so the flash keeps pace in a background tab.
  const clock = createDfuClock()
  try {
    const memory = parseDfuSeMemoryLayout(open.memoryLayoutName)
    // What the board says about itself, for a field report: its block size and
    // flash map vary by chip (the H743's block size is not documented).
    log(`[dfu] ${device.productName ?? 'DFU device'}: ${open.transferSize}-byte blocks, layout "${open.memoryLayoutName}"`)
    const dfu = new DfuSeDevice(open.iface, memory, open.transferSize, clock.sleep)

    // Check before erasing anything. A board with option-byte write protection
    // (nWRP) accepts the erase command and then fails partway, which is the
    // worst moment to find out — the old firmware is already gone.
    const blocked = dfu.protectedSectorsFor(segments)
    let allowProtectedSectors = false
    if (blocked.length > 0) {
      allowProtectedSectors = (await options?.confirmProtectedSectors?.(blocked)) ?? false
      if (!allowProtectedSectors) {
        throw new DfuProtectedSectorError(blocked)
      }
    }

    // How long each phase really took on this board, for field reports (an
    // erase that finishes suspiciously fast, a write that crawls).
    let phase: DfuFlashProgress['phase'] | undefined
    let phaseStarted = performance.now()
    const logPhase = () => {
      if (phase) log(`[dfu] ${phase}: ${((performance.now() - phaseStarted) / 1000).toFixed(1)} s`)
    }
    const timedProgress = (progress: DfuFlashProgress) => {
      if (progress.phase !== phase) {
        logPhase()
        phase = progress.phase
        phaseStarted = performance.now()
      }
      onProgress?.(progress)
    }
    await dfu.flash(segments, timedProgress, { fullErase: options?.fullErase, allowProtectedSectors })
    logPhase()
    return { deviceName: device.productName ?? 'DFU device', transferSize: open.transferSize }
  } finally {
    clock.close()
    await open.close()
  }
}
