// shiyou: tiny ZIP archive writer for skill import tests, supporting stored and deflated entries, Unix modes, raw
// filename bytes and intentional header anomalies.

import { crc32, deflateRawSync } from "node:zlib"

const encoder = new TextEncoder()

export interface ZipInput {
  readonly name?: string
  readonly nameBytes?: Uint8Array
  readonly data?: Uint8Array | string
  readonly method?: number
  readonly flags?: number
  readonly creator?: number
  readonly mode?: number
  readonly externalAttr?: number
  readonly localExtra?: Uint8Array
  readonly declaredSize?: number
  readonly crc?: number
  readonly dataDescriptor?: boolean
}

export interface ZipOptions {
  readonly comment?: string
}

export function buildZip(entries: readonly ZipInput[], options: ZipOptions = {}): Uint8Array {
  const localChunks: Uint8Array[] = []
  const centralChunks: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = entry.nameBytes ?? encoder.encode(entry.name ?? "")
    const rawData =
      entry.data === undefined
        ? new Uint8Array(0)
        : typeof entry.data === "string"
          ? encoder.encode(entry.data)
          : entry.data
    const method = entry.method ?? 8
    const payload = method === 8 ? deflateRawSync(rawData) : rawData
    const checksum = entry.crc ?? crc32(rawData)
    const declaredSize = entry.declaredSize ?? rawData.byteLength
    const baseFlags = entry.flags ?? (entry.nameBytes ? 0 : 0x0800)
    const flags = entry.dataDescriptor ? baseFlags | 0x0008 : baseFlags
    const creator = entry.creator ?? 3
    const externalAttr = entry.externalAttr ?? (entry.mode !== undefined ? ((entry.mode & 0xffff) << 16) >>> 0 : 0)
    const localExtra = entry.localExtra ?? new Uint8Array(0)

    const local = new Uint8Array(30 + nameBytes.byteLength + localExtra.byteLength + payload.byteLength)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, flags, true)
    lv.setUint16(8, method, true)
    lv.setUint32(14, entry.dataDescriptor ? 0 : checksum, true)
    lv.setUint32(18, entry.dataDescriptor ? 0 : payload.byteLength, true)
    lv.setUint32(22, entry.dataDescriptor ? 0 : declaredSize, true)
    lv.setUint16(26, nameBytes.byteLength, true)
    lv.setUint16(28, localExtra.byteLength, true)
    local.set(nameBytes, 30)
    local.set(localExtra, 30 + nameBytes.byteLength)
    local.set(payload, 30 + nameBytes.byteLength + localExtra.byteLength)

    const descriptor = entry.dataDescriptor
      ? dataDescriptorBytes(checksum, payload.byteLength, declaredSize)
      : undefined

    const central = new Uint8Array(46 + nameBytes.byteLength)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, (creator << 8) | 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, flags, true)
    cv.setUint16(10, method, true)
    cv.setUint32(16, checksum, true)
    cv.setUint32(20, payload.byteLength, true)
    cv.setUint32(24, declaredSize, true)
    cv.setUint16(28, nameBytes.byteLength, true)
    cv.setUint32(38, externalAttr, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)

    localChunks.push(local)
    if (descriptor) localChunks.push(descriptor)
    centralChunks.push(central)
    offset += local.byteLength + (descriptor?.byteLength ?? 0)
  }

  const cdOffset = offset
  const cdSize = centralChunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const commentBytes = encoder.encode(options.comment ?? "")

  const eocd = new Uint8Array(22 + commentBytes.byteLength)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, cdOffset, true)
  ev.setUint16(20, commentBytes.byteLength, true)
  eocd.set(commentBytes, 22)

  return concat([...localChunks, ...centralChunks, eocd])
}

function dataDescriptorBytes(checksum: number, compressedSize: number, uncompressedSize: number) {
  const bytes = new Uint8Array(16)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x08074b50, true)
  view.setUint32(4, checksum, true)
  view.setUint32(8, compressedSize, true)
  view.setUint32(12, uncompressedSize, true)
  return bytes
}

function concat(chunks: readonly Uint8Array[]) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const out = new Uint8Array(total)
  let pos = 0

  for (const chunk of chunks) {
    out.set(chunk, pos)
    pos += chunk.byteLength
  }

  return out
}
