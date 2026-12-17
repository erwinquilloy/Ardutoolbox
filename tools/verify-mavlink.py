#!/usr/bin/env python3
"""Check src/mavlink/codec.ts against the official MAVLink XML definitions.

Recomputes every message's CRC_EXTRA and payload size (and prints field offsets) with the official algorithm and compares
them with the tables in the codec, and checks the command numbers the app relies on.

    python3 tools/verify-mavlink.py /path/to/mavlink/message_definitions/v1.0
(for example a checkout of https://github.com/ArduPilot/mavlink). Exits non-zero on any mismatch.
"""
import re, sys, xml.etree.ElementTree as ET
from pathlib import Path

SIZE = {'char': 1, 'uint8_t': 1, 'int8_t': 1, 'uint16_t': 2, 'int16_t': 2, 'uint32_t': 4, 'int32_t': 4, 'float': 4,
        'uint64_t': 8, 'int64_t': 8, 'double': 8, 'uint8_t_mavlink_version': 1}

def load(root: Path, fn: str, seen=None):
    seen = seen if seen is not None else set()
    if fn in seen: return [], []
    seen.add(fn)
    r = ET.parse(root / fn).getroot()
    msgs, enums = [], []
    for inc in r.findall('include'):
        m, e = load(root, inc.text.strip(), seen); msgs += m; enums += e
    if r.find('messages') is not None: msgs += r.find('messages').findall('message')
    if r.find('enums') is not None: enums += r.find('enums').findall('enum')
    return msgs, enums

def crc16(data: bytes) -> int:
    crc = 0xffff
    for b in data:
        t = (b ^ (crc & 0xff)) & 0xff; t = (t ^ (t << 4)) & 0xff
        crc = ((crc >> 8) ^ (t << 8) ^ (t << 3) ^ (t >> 4)) & 0xffff
    return crc

def analyse(m):
    fields, ext = [], False
    for ch in m:
        if ch.tag == 'extensions': ext = True
        elif ch.tag == 'field':
            t = ch.get('type'); mm = re.match(r'(\w+)\[(\d+)\]', t)
            base, arr = (mm.group(1), int(mm.group(2))) if mm else (t, 1)
            fields.append(dict(name=ch.get('name'), base=base, arr=arr, isarr=bool(mm), ext=ext))
    core = sorted([f for f in fields if not f['ext']], key=lambda f: -SIZE[f['base']])  # stable sort
    order = core + [f for f in fields if f['ext']]
    s = m.get('name') + ' '
    for f in core:
        s += ('uint8_t' if f['base'] == 'uint8_t_mavlink_version' else f['base']) + ' ' + f['name'] + ' '
        if f['isarr']: s += chr(f['arr'])
    c = crc16(s.encode('latin1'))
    return (c & 0xff) ^ (c >> 8), sum(SIZE[f['base']] * f['arr'] for f in order)

def table(src: str, name: str):
    body = re.search(name + r"[^=]*=\s*\{([^}]*)\}", src).group(1)
    return {int(k): int(v) for k, v in re.findall(r"(\d+)\s*:\s*(\d+)", body)}

def main():
    if len(sys.argv) != 2: sys.exit(__doc__)
    root = Path(sys.argv[1]); code = Path(__file__).resolve().parent.parent / 'src'
    codec = (code / 'mavlink/codec.ts').read_text()
    extras, lens = table(codec, 'CRC_EXTRA'), table(codec, 'PAYLOAD_LEN')
    msgs, enums = load(root, 'ardupilotmega.xml')
    by_id = {int(m.get('id')): m for m in msgs}
    bad = 0
    for i in sorted(extras):
        e, l = analyse(by_id[i])
        ok = e == extras[i] and l == lens.get(i)
        bad += not ok
        print(f"{'OK      ' if ok else 'MISMATCH'} {by_id[i].get('name'):20s} id {i:3d} extra {extras[i]:3d}/{e:3d} len {lens.get(i)}/{l}")
    cmds = {e.get('name'): int(e.get('value')) for en in enums if en.get('name') == 'MAV_CMD' for e in en.findall('entry')}
    want = {'MAV_CMD_DO_SEND_BANNER': re.search(r"MAV_CMD_DO_SEND_BANNER\s*=\s*(\d+)", (code / 'firmware/detect.ts').read_text()),
            'MAV_CMD_PREFLIGHT_CALIBRATION': re.search(r"CMD_CALIBRATE\s*=\s*(\d+)", (code / 'wizard/apply.ts').read_text()),
            'MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN': re.search(r"CMD_REBOOT\s*=\s*(\d+)", (code / 'wizard/apply.ts').read_text())}
    for name, m in want.items():
        ok = bool(m) and int(m.group(1)) == cmds[name]; bad += not ok
        print(f"{'OK      ' if ok else 'MISMATCH'} {name} app={m.group(1) if m else '?'} spec={cmds[name]}")
    print('FAILED' if bad else 'all match'); sys.exit(1 if bad else 0)

main()
