import { afterEach, describe, expect, it, vi } from 'vitest'

import { flashSegmentsOverDfu } from './web-usb-dfu'

// An STM32F405 bootloader as Chromium on Windows shows it: the alternates carry
// no interfaceName, so the flash map is only in the board's own descriptors.
const F405_NAMES = [
  '@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg',
  '@Option Bytes  /0x1FFFC000/01*016 e',
  '@OTP Memory /0x1FFF7800/01*512 e,01*016 e',
  '@Device Feature/0xFFFF0000/01*004 e'
]
const FIRST_STRING = 4

function configurationDescriptor(): number[] {
  const body = [
    ...F405_NAMES.flatMap((_name, alt) => [9, 4, 0, alt, 0, 0xfe, 1, 2, FIRST_STRING + alt]),
    ...[9, 0x21, 0x0b, 0xff, 0, 0x00, 0x08, 0x1a, 0x01]
  ]
  return [9, 2, 9 + body.length, 0, 1, 1, 0, 0xc0, 50, ...body]
}

function fakeF405({ stringsFail = false } = {}) {
  const flash = new Map<number, number>()
  const erased: number[] = []
  let massErases = 0
  let address = 0
  let state = 2
  const ok = (bytes: ArrayLike<number>) => ({ status: 'ok', data: new DataView(Uint8Array.from(bytes).buffer) })
  const device = {
    productName: 'STM32  BOOTLOADER',
    configuration: {
      interfaces: [
        {
          interfaceNumber: 0,
          alternates: F405_NAMES.map((_name, alternateSetting) => ({ alternateSetting, interfaceClass: 0xfe, interfaceSubclass: 1 }))
        }
      ]
    },
    open: async () => {},
    close: async () => {},
    selectConfiguration: async () => {},
    claimInterface: async () => {},
    releaseInterface: async () => {},
    selectAlternateInterface: vi.fn(async () => {}),
    controlTransferIn: async (setup: { requestType: string; request: number; value: number }, length: number) => {
      if (setup.requestType === 'standard') {
        if (setup.value === 0x0200) return ok(configurationDescriptor().slice(0, length))
        if (stringsFail) throw new DOMException('A transfer error has occurred.', 'NetworkError')
        const text = F405_NAMES[(setup.value & 0xff) - FIRST_STRING]
        // The wrong bLength some of these bootloaders send.
        return ok([255, 3, ...[...text].flatMap((char) => [char.charCodeAt(0), 0])].slice(0, length))
      }
      if (setup.request === 3) return ok([0, 0, 0, 0, state, 0])
      const base = address + (setup.value - 2) * 2048
      return ok(Array.from({ length }, (_unused, i) => flash.get(base + i) ?? 0xff))
    },
    controlTransferOut: async (setup: { request: number; value: number }, data?: ArrayBuffer) => {
      const bytes = new Uint8Array(data ?? new ArrayBuffer(0))
      state = setup.request === 1 ? 5 : 2
      if (setup.request !== 1) return { status: 'ok' }
      const target = bytes.length === 5 ? new DataView(bytes.buffer).getUint32(1, true) : 0
      if (setup.value === 0 && bytes[0] === 0x41) {
        if (bytes.length === 1) massErases += 1
        else erased.push(target)
      } else if (setup.value === 0 && bytes[0] === 0x21) {
        address = target
      } else if (setup.value >= 2) {
        bytes.forEach((byte, i) => flash.set(address + (setup.value - 2) * 2048 + i, byte))
      }
      return { status: 'ok' }
    }
  }
  vi.stubGlobal('navigator', { usb: { requestDevice: async () => device } })
  return { device, erased, massErases: () => massErases }
}

afterEach(() => vi.unstubAllGlobals())

const image = [{ address: 0x08000000, data: new Uint8Array(5000).fill(0xab) }]

describe('flashSegmentsOverDfu', () => {
  it('reads the flash map from the board when the browser gives no interface name', async () => {
    const board = fakeF405()
    const log: string[] = []
    const result = await flashSegmentsOverDfu(image, undefined, { fullErase: true, log: (line) => log.push(line) })
    expect(result.transferSize).toBe(2048)
    expect(board.massErases()).toBe(0)
    // Every F405 sector, one at a time: 4 x 16K, 64K, 7 x 128K.
    expect(board.erased).toHaveLength(12)
    expect(board.erased.slice(0, 6)).toEqual([0x08000000, 0x08004000, 0x08008000, 0x0800c000, 0x08010000, 0x08020000])
    expect(board.device.selectAlternateInterface).not.toHaveBeenCalled()
    expect(log.join('\n')).toContain('@Internal Flash  /0x08000000/04*016Kg')
  })

  it('still flashes, with a mass erase, when the board gives no names either', async () => {
    const board = fakeF405({ stringsFail: true })
    const log: string[] = []
    await flashSegmentsOverDfu(image, undefined, { fullErase: true, log: (line) => log.push(line) })
    expect(board.massErases()).toBe(1)
    expect(board.erased).toHaveLength(0)
    expect(log.join('\n')).toContain('could not read the name of alternate 0')
  })
})
