import { registerPlugin } from '@capacitor/core'

// navigator.usb for the Android app. The Android WebView has no WebUSB, so this
// puts a small implementation on top of the NativeUsb plugin (Android's USB host
// API). The app's WebUSB serial transport and DFU flasher then run unchanged: they
// only use requestDevice / getDevices and open, claim, control and bulk transfers.
// Installed from android-bridge.ts, only inside the Android app.

interface PluginEndpoint {
  endpointNumber: number
  direction: 'in' | 'out'
  type: 'bulk' | 'interrupt' | 'isochronous'
  packetSize: number
}
interface PluginAlternate {
  alternateSetting: number
  interfaceClass: number
  interfaceSubclass: number
  interfaceProtocol: number
  interfaceName?: string
  endpoints: PluginEndpoint[]
}
interface PluginInterface {
  interfaceNumber: number
  alternates: PluginAlternate[]
}
interface PluginConfiguration {
  configurationValue: number
  interfaces: PluginInterface[]
}
interface PluginDevice {
  name: string
  vendorId: number
  productId: number
  deviceClass: number
  productName?: string | null
  manufacturerName?: string | null
  serialNumber?: string | null
  configurations: PluginConfiguration[]
}

interface Handle {
  remove: () => Promise<void>
}
interface NativeUsb {
  list(): Promise<{ devices: PluginDevice[] }>
  grant(options: { name: string }): Promise<PluginDevice>
  requestDevice(options: { filters: unknown[] }): Promise<PluginDevice>
  open(options: { name: string }): Promise<void>
  close(options: { name: string }): Promise<void>
  selectConfiguration(options: { name: string; value: number }): Promise<void>
  claimInterface(options: { name: string; number: number }): Promise<void>
  releaseInterface(options: { name: string; number: number }): Promise<void>
  selectAlternate(options: { name: string; number: number; alternate: number }): Promise<void>
  controlTransfer(options: {
    name: string
    requestType: number
    request: number
    value: number
    index: number
    data?: string
    length?: number
  }): Promise<{ bytes: number; data?: string }>
  transferIn(options: { name: string; endpoint: number; length: number }): Promise<{ data: string }>
  transferOut(options: { name: string; endpoint: number; data: string }): Promise<{ bytesWritten: number }>
  addListener(
    event: 'attached' | 'detached',
    listener: (event: { name: string; vendorId?: number; productId?: number; permitted?: boolean }) => void
  ): Promise<Handle>
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function viewBytes(data?: ArrayBufferView | ArrayBuffer): Uint8Array {
  if (!data) return new Uint8Array(0)
  return data instanceof ArrayBuffer
    ? new Uint8Array(data)
    : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

function dataView(bytes: Uint8Array): DataView {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return new DataView(copy.buffer)
}

const REQUEST_TYPES = { standard: 0, class: 1, vendor: 2 } as const
const RECIPIENTS = { device: 0, interface: 1, endpoint: 2, other: 3 } as const

interface Setup {
  requestType: keyof typeof REQUEST_TYPES
  recipient: keyof typeof RECIPIENTS
  request: number
  value: number
  index: number
}

class AndroidUsbDevice {
  readonly vendorId: number
  readonly productId: number
  readonly deviceClass: number
  readonly productName?: string
  readonly manufacturerName?: string
  readonly serialNumber?: string
  readonly configurations: PluginConfiguration[] & unknown[]
  opened = false
  configuration: unknown = null
  readonly name: string
  private readonly plugin: NativeUsb

  constructor(plugin: NativeUsb, raw: PluginDevice) {
    this.plugin = plugin
    this.name = raw.name
    this.vendorId = raw.vendorId
    this.productId = raw.productId
    this.deviceClass = raw.deviceClass
    this.productName = raw.productName ?? undefined
    this.manufacturerName = raw.manufacturerName ?? undefined
    this.serialNumber = raw.serialNumber ?? undefined
    this.configurations = raw.configurations.map(toWebConfiguration) as never
  }

  async open(): Promise<void> {
    await this.plugin.open({ name: this.name })
    this.opened = true
    // Android has already put the device in a configuration (the first, normally).
    this.configuration ??= this.configurations[0] ?? null
  }

  async close(): Promise<void> {
    await this.plugin.close({ name: this.name })
    this.opened = false
  }

  async selectConfiguration(value: number): Promise<void> {
    const wanted = (this.configurations as unknown as Array<{ configurationValue: number }>).find(
      (config) => config.configurationValue === value
    )
    if (wanted && wanted === this.configuration) return
    await this.plugin.selectConfiguration({ name: this.name, value })
    this.configuration = wanted ?? null
  }

  claimInterface(number: number): Promise<void> {
    return this.plugin.claimInterface({ name: this.name, number })
  }

  releaseInterface(number: number): Promise<void> {
    return this.plugin.releaseInterface({ name: this.name, number })
  }

  async selectAlternateInterface(number: number, alternate: number): Promise<void> {
    await this.plugin.selectAlternate({ name: this.name, number, alternate })
    const config = this.configuration as { interfaces: Array<{ interfaceNumber: number; alternate: unknown; alternates: Array<{ alternateSetting: number }> }> } | null
    const iface = config?.interfaces.find((candidate) => candidate.interfaceNumber === number)
    const next = iface?.alternates.find((candidate) => candidate.alternateSetting === alternate)
    if (iface && next) iface.alternate = next
  }

  async controlTransferIn(setup: Setup, length: number): Promise<{ status: 'ok'; data: DataView }> {
    const result = await this.plugin.controlTransfer({
      name: this.name,
      requestType: 0x80 | (REQUEST_TYPES[setup.requestType] << 5) | RECIPIENTS[setup.recipient],
      request: setup.request,
      value: setup.value,
      index: setup.index,
      length
    })
    return { status: 'ok', data: dataView(result.data ? fromBase64(result.data) : new Uint8Array(0)) }
  }

  async controlTransferOut(setup: Setup, data?: ArrayBufferView | ArrayBuffer): Promise<{ status: 'ok'; bytesWritten: number }> {
    const bytes = viewBytes(data)
    await this.plugin.controlTransfer({
      name: this.name,
      requestType: (REQUEST_TYPES[setup.requestType] << 5) | RECIPIENTS[setup.recipient],
      request: setup.request,
      value: setup.value,
      index: setup.index,
      data: toBase64(bytes),
      length: bytes.length
    })
    return { status: 'ok', bytesWritten: bytes.length }
  }

  async transferIn(endpoint: number, length: number): Promise<{ status: 'ok'; data: DataView }> {
    const result = await this.plugin.transferIn({ name: this.name, endpoint, length })
    return { status: 'ok', data: dataView(fromBase64(result.data)) }
  }

  async transferOut(endpoint: number, data: ArrayBufferView | ArrayBuffer): Promise<{ status: 'ok'; bytesWritten: number }> {
    const bytes = viewBytes(data)
    const result = await this.plugin.transferOut({ name: this.name, endpoint, data: toBase64(bytes) })
    return { status: 'ok', bytesWritten: result.bytesWritten }
  }
}

function toWebConfiguration(raw: PluginConfiguration): unknown {
  return {
    configurationValue: raw.configurationValue,
    interfaces: raw.interfaces.map((iface) => ({
      interfaceNumber: iface.interfaceNumber,
      alternates: iface.alternates,
      alternate: iface.alternates[0],
      claimed: false
    }))
  }
}

/** USB vendors of boards this app talks to; the same list as the manifest's device filter. */
const FLIGHT_CONTROLLER_VENDORS = new Set([0x1209, 0x0483, 0x2dae, 0x26ac, 0x3162, 0x2e3c, 0x2e8a])

class AndroidUsb extends EventTarget {
  private readonly devices = new Map<string, AndroidUsbDevice>()
  private readonly plugin: NativeUsb

  constructor(plugin: NativeUsb) {
    super()
    this.plugin = plugin
    void plugin.addListener('detached', (event) => {
      const device = this.devices.get(event.name)
      if (!device) return
      device.opened = false
      this.devices.delete(event.name)
      this.dispatch('disconnect', device)
    })
    void plugin.addListener('attached', (event) => void this.onAttached(event))
  }

  private dispatch(type: 'connect' | 'disconnect', device: AndroidUsbDevice): void {
    const event = new Event(type) as Event & { device?: AndroidUsbDevice }
    event.device = device
    this.dispatchEvent(event)
  }

  /**
   * A board appeared (plugged in, or re-enumerated as its bootloader). Boards
   * we know get their permission asked for at once, so the page sees a 'connect'
   * event the way a desktop browser's would; other USB devices are left alone.
   */
  private async onAttached(event: { name: string; vendorId?: number; productId?: number; permitted?: boolean }): Promise<void> {
    if (event.vendorId === undefined || !FLIGHT_CONTROLLER_VENDORS.has(event.vendorId)) {
      return
    }
    let raw: PluginDevice | undefined
    for (let attempt = 0; attempt < 6 && !raw; attempt += 1) {
      // The system may grant permission itself (the attach intent); give it a moment.
      await new Promise((resolve) => setTimeout(resolve, 250))
      const { devices } = await this.plugin.list().catch(() => ({ devices: [] as PluginDevice[] }))
      raw = devices.find((candidate) => candidate.name === event.name)
    }
    if (!raw) {
      raw = await this.plugin.grant({ name: event.name }).catch(() => undefined)
    }
    if (raw) {
      this.dispatch('connect', this.remember(raw))
    }
  }

  private remember(raw: PluginDevice): AndroidUsbDevice {
    const known = this.devices.get(raw.name)
    if (known) return known
    const device = new AndroidUsbDevice(this.plugin, raw)
    this.devices.set(raw.name, device)
    return device
  }

  async getDevices(): Promise<AndroidUsbDevice[]> {
    const { devices } = await this.plugin.list()
    return devices.map((raw) => this.remember(raw))
  }

  async requestDevice(options: { filters?: unknown[] } = {}): Promise<AndroidUsbDevice> {
    const raw = await this.plugin.requestDevice({ filters: options.filters ?? [] })
    // The permission was just granted, so the descriptor now carries the product name.
    const device = this.devices.get(raw.name)
    if (device) return device
    return this.remember(raw)
  }
}

export function androidUsbDevices(): AndroidUsb | undefined {
  return (navigator as unknown as { usb?: AndroidUsb }).usb
}

export type { AndroidUsbDevice, AndroidUsb }

/** Define navigator.usb inside the Android app; a no-op anywhere it already exists. */
export function installAndroidUsb(): void {
  if (typeof navigator === 'undefined' || (navigator as { usb?: unknown }).usb) {
    return
  }
  const plugin = registerPlugin<NativeUsb>('NativeUsb')
  Object.defineProperty(navigator, 'usb', { value: new AndroidUsb(plugin), configurable: true })
}
