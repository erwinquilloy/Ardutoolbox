// WebUSB device helpers for the desktop app's DFU flash. Kept free of Electron
// imports so the rules can be tested on their own.

export interface UsbDeviceIdentity {
  deviceId: string
  vendorId: number
  productId: number
  productName?: string
  serialNumber?: string
  configurations?: readonly unknown[]
}

interface UsbInterfaceInfo {
  interfaceNumber: number
  alternate: { interfaceClass: number; interfaceSubclass: number }
}

/**
 * True for a board waiting in its DFU bootloader: DFU is the only thing it
 * does, on interface 0. Other gear has a DFU function next to its normal ones
 * (many laptop webcams do) and must never be offered as a flash target.
 *
 * Electron 42 reports only a device's LAST interface, as an object instead of
 * the documented array, so the interface number is what tells the two apart.
 */
export function isDfuBootloader(device: UsbDeviceIdentity): boolean {
  const interfaces = (device.configurations ?? []).flatMap((configuration) => {
    const value = (configuration as { interfaces?: UsbInterfaceInfo | UsbInterfaceInfo[] }).interfaces
    return value === undefined ? [] : Array.isArray(value) ? value : [value]
  })
  if (interfaces.length === 0) {
    return device.productId === 0xdf11 // STM32 and AT32 bootloaders
  }
  return interfaces.every(
    ({ interfaceNumber, alternate }) =>
      interfaceNumber === 0 && alternate.interfaceClass === 0xfe && alternate.interfaceSubclass === 0x01
  )
}

const hex4 = (value: number): string => value.toString(16).toUpperCase().padStart(4, '0')

/** What the picker shows for a device, e.g. "STM32 BOOTLOADER · 0483:DF11". */
export function usbDeviceLabel(device: UsbDeviceIdentity): string {
  const name = device.productName?.replace(/\s+/g, ' ').trim() || 'USB device'
  return `${name} · ${hex4(device.vendorId)}:${hex4(device.productId)}`
}

/**
 * Remembers which USB devices the operator picked, so the page can open those
 * and no other. As in Chrome, a device with a serial number stays allowed when
 * it is plugged in again; one without is only known by its current connection.
 */
export class PickedUsbDevices {
  private readonly keys = new Set<string>()

  add(device: UsbDeviceIdentity): void {
    this.keys.add(PickedUsbDevices.key(device))
  }

  has(device: UsbDeviceIdentity): boolean {
    return this.keys.has(PickedUsbDevices.key(device))
  }

  private static key(device: UsbDeviceIdentity): string {
    return device.serialNumber
      ? `serial:${device.vendorId}:${device.productId}:${device.serialNumber}`
      : `connection:${device.deviceId}`
  }
}
