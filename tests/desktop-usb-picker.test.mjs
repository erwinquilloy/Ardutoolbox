import assert from 'node:assert/strict'
import test from 'node:test'

import { isDfuBootloader, PickedUsbDevices, usbDeviceLabel } from '../apps/desktop/dist/usb-picker.js'

const DFU = { deviceId: 'guid-1', vendorId: 0x0483, productId: 0xdf11, productName: 'STM32  BOOTLOADER', serialNumber: '200364500000' }

test('usbDeviceLabel: names the device and its USB ids', () => {
  assert.equal(usbDeviceLabel(DFU), 'STM32 BOOTLOADER · 0483:DF11')
  assert.equal(usbDeviceLabel({ ...DFU, productName: '', vendorId: 0x2e, productId: 1 }), 'USB device · 002E:0001')
})

test('PickedUsbDevices: only a picked device is allowed', () => {
  const picked = new PickedUsbDevices()
  assert.equal(picked.has(DFU), false)
  picked.add(DFU)
  assert.equal(picked.has(DFU), true)
  assert.equal(picked.has({ ...DFU, serialNumber: 'other board' }), false)
  assert.equal(picked.has({ ...DFU, productId: 0x5740 }), false)
})

test('PickedUsbDevices: a serial number survives a replug, a bare connection does not', () => {
  const picked = new PickedUsbDevices()
  picked.add(DFU)
  assert.equal(picked.has({ ...DFU, deviceId: 'guid-2' }), true)
  const bare = { ...DFU, serialNumber: '', vendorId: 0x2e3c }
  picked.add(bare)
  assert.equal(picked.has(bare), true)
  assert.equal(picked.has({ ...bare, deviceId: 'guid-2' }), false)
})

const dfuInterface = (interfaceNumber) => ({
  interfaceNumber,
  alternate: { interfaceClass: 0xfe, interfaceSubclass: 1 }
})

test('isDfuBootloader: a board in DFU mode is offered', () => {
  assert.equal(isDfuBootloader({ ...DFU, configurations: [{ interfaces: dfuInterface(0) }] }), true)
  assert.equal(isDfuBootloader({ ...DFU, configurations: [{ interfaces: [dfuInterface(0)] }] }), true)
  assert.equal(isDfuBootloader(DFU), true)
})

test('isDfuBootloader: a webcam with a DFU function, or a running board, is not', () => {
  const webcam = { deviceId: 'cam', vendorId: 0x13d3, productId: 0x56eb }
  const video = { interfaceNumber: 0, alternate: { interfaceClass: 0x0e, interfaceSubclass: 1 } }
  assert.equal(isDfuBootloader({ ...webcam, configurations: [{ interfaces: dfuInterface(4) }] }), false)
  assert.equal(isDfuBootloader({ ...webcam, configurations: [{ interfaces: [video, dfuInterface(4)] }] }), false)
  assert.equal(isDfuBootloader(webcam), false)
  const serial = { interfaceNumber: 1, alternate: { interfaceClass: 0x0a, interfaceSubclass: 0 } }
  assert.equal(isDfuBootloader({ ...DFU, productId: 0x5740, configurations: [{ interfaces: serial }] }), false)
})
