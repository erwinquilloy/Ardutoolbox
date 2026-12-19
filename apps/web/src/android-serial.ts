import { findCdcSerialPorts, type UsbConfigurationLike } from '@arduconfig/transport'

import { androidUsbDevices, type AndroidUsbDevice } from './android-usb'

// navigator.serial for the Android app, on top of the navigator.usb layer in
// android-usb.ts: a USB CDC-ACM port presented as a Web Serial port, so the
// .apj bootloader flasher and the Web Serial connection (written for desktop
// Chrome) run unchanged. Only the pieces they use are provided: requestPort,
// getPorts, connect/disconnect events, and a port with open/close/getInfo and
// readable/writable byte streams.

const CDC_SET_LINE_CODING = 0x20
const CDC_SET_CONTROL_LINE_STATE = 0x22
const READ_PACKETS = 16

interface SerialOpenOptions {
  baudRate: number
  dataBits?: number
  stopBits?: number
  parity?: 'none' | 'even' | 'odd'
}

function lineCoding(options: SerialOpenOptions): Uint8Array {
  const bytes = new Uint8Array(7)
  new DataView(bytes.buffer).setUint32(0, options.baudRate >>> 0, true)
  bytes[4] = options.stopBits === 2 ? 2 : 0
  bytes[5] = options.parity === 'odd' ? 1 : options.parity === 'even' ? 2 : 0
  bytes[6] = options.dataBits ?? 8
  return bytes
}

export class AndroidSerialPort extends EventTarget {
  readable: ReadableStream<Uint8Array> | null = null
  writable: WritableStream<Uint8Array> | null = null
  readonly device: AndroidUsbDevice
  private claimedComm?: number
  private claimedData?: number
  private closing = false

  constructor(device: AndroidUsbDevice) {
    super()
    this.device = device
  }

  getInfo(): { usbVendorId: number; usbProductId: number } {
    return { usbVendorId: this.device.vendorId, usbProductId: this.device.productId }
  }

  async open(options: SerialOpenOptions): Promise<void> {
    if (this.readable) {
      throw new DOMException('The port is already open.', 'InvalidStateError')
    }
    const device = this.device
    this.closing = false
    if (!device.opened) await device.open()
    const configuration = (device.configuration ?? device.configurations[0]) as UsbConfigurationLike | undefined
    const cdc = configuration ? findCdcSerialPorts(configuration)[0] : undefined
    if (!cdc) {
      throw new DOMException('This USB device has no serial (CDC) interface.', 'NotFoundError')
    }
    if (cdc.controlInterfaceNumber !== undefined) {
      try {
        await device.claimInterface(cdc.controlInterfaceNumber)
        this.claimedComm = cdc.controlInterfaceNumber
      } catch {
        this.claimedComm = undefined
      }
    }
    try {
      await device.claimInterface(cdc.interfaceNumber)
    } catch (error) {
      if (this.claimedComm !== undefined) await device.releaseInterface(this.claimedComm).catch(() => undefined)
      this.claimedComm = undefined
      throw new DOMException(error instanceof Error ? error.message : 'Could not claim the serial interface.', 'NetworkError')
    }
    this.claimedData = cdc.interfaceNumber
    if (cdc.alternateSetting !== 0) await device.selectAlternateInterface(cdc.interfaceNumber, cdc.alternateSetting)

    // Both are best effort: some boards (ArduPilot's among them) refuse them and still talk.
    const index = cdc.controlInterfaceNumber ?? cdc.interfaceNumber
    await device
      .controlTransferOut(
        { requestType: 'class', recipient: 'interface', request: CDC_SET_LINE_CODING, value: 0, index },
        lineCoding(options)
      )
      .catch(() => undefined)
    await device
      .controlTransferOut({ requestType: 'class', recipient: 'interface', request: CDC_SET_CONTROL_LINE_STATE, value: 0x03, index })
      .catch(() => undefined)

    const readSize = Math.max(cdc.inPacketSize, 64) * READ_PACKETS
    this.readable = new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        try {
          const result = await device.transferIn(cdc.inEndpoint, readSize)
          if (result.data.byteLength > 0) {
            controller.enqueue(new Uint8Array(result.data.buffer.slice(result.data.byteOffset, result.data.byteOffset + result.data.byteLength)))
          }
        } catch (error) {
          if (this.closing) {
            controller.close()
          } else {
            controller.error(error)
          }
        }
      }
    })
    this.writable = new WritableStream<Uint8Array>({
      write: async (chunk) => {
        await device.transferOut(cdc.outEndpoint, chunk)
      }
    })
  }

  async close(): Promise<void> {
    if (!this.readable && !this.writable) return
    this.closing = true
    // Mirror Web Serial: the caller must have released its stream locks first.
    if (this.readable?.locked || this.writable?.locked) {
      this.closing = false
      throw new TypeError('Cannot close the port while its streams are locked.')
    }
    const readable = this.readable
    this.readable = null
    this.writable = null
    await readable?.cancel().catch(() => undefined)
    if (this.claimedData !== undefined) await this.device.releaseInterface(this.claimedData).catch(() => undefined)
    if (this.claimedComm !== undefined) await this.device.releaseInterface(this.claimedComm).catch(() => undefined)
    this.claimedData = undefined
    this.claimedComm = undefined
    await this.device.close().catch(() => undefined)
  }

  async forget(): Promise<void> {
    await this.close().catch(() => undefined)
  }
}

class AndroidSerial extends EventTarget {
  private readonly ports = new Map<string, AndroidSerialPort>()

  constructor() {
    super()
    const usb = androidUsbDevices()
    usb?.addEventListener('connect', (event) => {
      const port = this.portFor((event as Event & { device?: AndroidUsbDevice }).device)
      if (port) this.announce('connect', port)
    })
    usb?.addEventListener('disconnect', (event) => {
      const device = (event as Event & { device?: AndroidUsbDevice }).device
      const port = device ? this.ports.get(device.name) : undefined
      if (port) {
        this.ports.delete(device!.name)
        this.announce('disconnect', port)
      }
    })
  }

  private announce(type: 'connect' | 'disconnect', port: AndroidSerialPort): void {
    const event = new Event(type) as Event & { port?: AndroidSerialPort }
    event.port = port
    port.dispatchEvent(new Event(type))
    this.dispatchEvent(event)
  }

  private portFor(device: AndroidUsbDevice | undefined): AndroidSerialPort | undefined {
    if (!device) return undefined
    const config = (device.configuration ?? device.configurations[0]) as UsbConfigurationLike | undefined
    if (!config || findCdcSerialPorts(config).length === 0) return undefined
    let port = this.ports.get(device.name)
    if (!port) {
      port = new AndroidSerialPort(device)
      this.ports.set(device.name, port)
    }
    return port
  }

  async getPorts(): Promise<AndroidSerialPort[]> {
    const devices = (await androidUsbDevices()?.getDevices()) ?? []
    return devices.map((device) => this.portFor(device)).filter((port): port is AndroidSerialPort => port !== undefined)
  }

  async requestPort(options?: { filters?: Array<{ usbVendorId?: number; usbProductId?: number }> }): Promise<AndroidSerialPort> {
    const usb = androidUsbDevices()
    if (!usb) throw new DOMException('USB is not available.', 'NotSupportedError')
    const filters =
      options?.filters && options.filters.length > 0
        ? options.filters.map((filter) => ({ vendorId: filter.usbVendorId, productId: filter.usbProductId }))
        : [{ classCode: 0x02 }, { classCode: 0x0a }]
    const device = await usb.requestDevice({ filters })
    const port = this.portFor(device)
    if (!port) throw new DOMException('That USB device has no serial port.', 'NotFoundError')
    return port
  }
}

/** Define navigator.serial inside the Android app (after navigator.usb); a no-op where it exists. */
export function installAndroidSerial(): void {
  if (typeof navigator === 'undefined' || (navigator as { serial?: unknown }).serial || !androidUsbDevices()) {
    return
  }
  Object.defineProperty(navigator, 'serial', { value: new AndroidSerial(), configurable: true })
}
