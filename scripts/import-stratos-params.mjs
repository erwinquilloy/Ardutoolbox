#!/usr/bin/env node
// Import the Stratos (custom ArduPilot fork) parameter metadata.
//
// Stratos keeps the stock firmware banner, so it is told apart by its parameters (see
// packages/ardupilot-core/src/firmware-overrides.ts). Its own parameters (adaptive pitch trim, FS_ELAND_*,
// radar and ADSB OSD elements, STATS_*, ...) are not in ArduPilot's published apm.pdef.json, so they come from
// the fork's own metadata: run ArduPilot's param_parse on the Stratos source, then this script.
//
//   python Tools/autotest/param_metadata/param_parse.py --vehicle ArduPlane --format json   (in the Stratos tree; writes apm.pdef.json)
//   node scripts/import-stratos-params.mjs --pdef <path to that apm.pdef.json> [--vehicle arduplane] [--source <tag or commit>]
//
// Output: apps/web/src/generated/param-stratos/<vehicle>.json holds the FULL Stratos parameter list. When a
// Stratos build is connected it replaces the upstream file and overrides the curated options/ranges/text.

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { transformBundle } from './import-ardupilot-params.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback
}
const pdefPath = arg('--pdef')
const vehicle = arg('--vehicle', 'arduplane')
const source = arg('--source', 'unknown')
if (!pdefPath) {
  console.error('usage: node scripts/import-stratos-params.mjs --pdef <apm.pdef.json> [--vehicle arduplane] [--source <tag>]')
  process.exit(2)
}

const upstreamFile = join(here, '..', 'apps', 'web', 'src', 'generated', 'param-upstream', `${vehicle}.json`)
const outDir = join(here, '..', 'apps', 'web', 'src', 'generated', 'param-stratos')

// Bits an older Stratos build used and later removed. A vehicle that still has one set would otherwise show an
// unnamed "Bit N"; naming it tells the operator it is retired and safe to clear.
const RETIRED_BITS = { RC_OPTIONS: { 20: 'Retired Stratos option (was: cancel auto-launch). Safe to clear.' } }

const stratos = transformBundle(JSON.parse(await readFile(pdefPath, 'utf8')))
const upstream = JSON.parse(await readFile(upstreamFile, 'utf8'))
for (const [name, bits] of Object.entries(RETIRED_BITS)) {
  const entry = stratos[name]
  if (!entry?.options) continue
  for (const [bit, label] of Object.entries(bits)) {
    if (!entry.options.some((option) => option.value === Number(bit))) entry.options.push({ value: Number(bit), label })
  }
  entry.options.sort((a, b) => a.value - b.value)
}

// The FULL Stratos list, not a delta against upstream: on a Stratos build this file is the authority for
// every parameter's options, range and text (see overrideWithFirmwareParameters), so it must cover them all.
const full = stratos
let added = 0
let changed = 0
for (const [name, entry] of Object.entries(stratos)) {
  const base = upstream[name]
  if (!base) added += 1
  else if (JSON.stringify(base) !== JSON.stringify(entry)) changed += 1
}
await mkdir(outDir, { recursive: true })
await writeFile(join(outDir, `${vehicle}.json`), JSON.stringify(full) + '\n', 'utf8')
await writeFile(join(outDir, `${vehicle}.source.txt`), `Generated from the Stratos source (${source}) with param_parse.\n`, 'utf8')
console.log(`${vehicle}: ${Object.keys(full).length} parameters (${added} Stratos-only, ${changed} differ from upstream), ${Math.round(JSON.stringify(full).length / 1024)} KB`)
