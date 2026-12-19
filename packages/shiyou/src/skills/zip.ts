// shiyou: bounds-checked ZIP reader for skill archive imports, built directly on `node:zlib`.
//
// Reads the central directory, checks every offset and header against the file bounds, enforces archive, entry count
// and unpacked byte limits without trusting declared sizes, rejects encrypted, ZIP64, symlink and traversal entries,
// and decodes legacy non-UTF-8 filenames with GBK fallback for Chinese Windows archives.

import { crc32, inflateRawSync } from "node:zlib"

const SIG_LOCAL_HEADER = 0x04034b50
const SIG_CENTRAL_HEADER = 0x02014b50
const SIG_EOCD = 0x06054b50

const FLAG_ENCRYPTED = 0x0001
const FLAG_STRONG_ENCRYPTED = 0x0040
const FLAG_UTF8 = 0x0800
const FLAG_CD_ENCRYPTED = 0x2000

const EOCD_MIN_SIZE = 22
const MAX_COMMENT_SIZE = 0xffff
const CENTRAL_HEADER_MIN_SIZE = 46
const LOCAL_HEADER_MIN_SIZE = 30

const DRIVE_PREFIX = /^[A-Za-z]:/

const utf8Fatal = new TextDecoder("utf-8", { fatal: true })
const gbkDecoder = new TextDecoder("gbk")

/** Size and entry count caps enforced while reading an untrusted skill archive. */
export interface ZipLimits {
  readonly archiveBytes: number
  readonly entries: number
  readonly unpackedBytes: number
}

export const DEFAULT_LIMITS: ZipLimits = {
  archiveBytes: 200 * 1024 * 1024,
  entries: 10_000,
  unpackedBytes: 500 * 1024 * 1024,
}

/** One unpacked file from a ZIP archive. */
export interface ZipEntry {
  readonly path: string
  readonly bytes: Uint8Array
  readonly executable: boolean
}

export type ZipProblem = "not-zip" | "too-large" | "unsafe"

export type ZipResult =
  | { readonly ok: true; readonly entries: readonly ZipEntry[] }
  | { readonly ok: false; readonly problem: ZipProblem }

interface CentralRecord {
  readonly path: string
  readonly method: number
  readonly crc: number
  readonly compressedSize: number
  readonly uncompressedSize: number
  readonly localHeaderOffset: number
  readonly executable: boolean
}

/** Reads a ZIP archive in memory and returns its unpacked file entries, skipping folders and OS metadata files. */
export function readZip(bytes: Uint8Array, limits: ZipLimits = DEFAULT_LIMITS): ZipResult {
  if (bytes.byteLength > limits.archiveBytes) return { ok: false, problem: "too-large" }

  if (bytes.byteLength < EOCD_MIN_SIZE) return { ok: false, problem: "not-zip" }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const eocdOffset = findEocd(view, bytes.byteLength)

  if (eocdOffset === -1) return { ok: false, problem: "not-zip" }

  const diskNumber = view.getUint16(eocdOffset + 4, true)
  const cdDiskNumber = view.getUint16(eocdOffset + 6, true)
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true)
  const totalEntries = view.getUint16(eocdOffset + 10, true)
  const cdSize = view.getUint32(eocdOffset + 12, true)
  const cdOffset = view.getUint32(eocdOffset + 16, true)

  if (diskNumber !== 0 || cdDiskNumber !== 0 || entriesOnDisk !== totalEntries) return { ok: false, problem: "not-zip" }

  // These values say the real ones are in ZIP64 records, which an archive within the limits doesn't need.
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff)
    return { ok: false, problem: "not-zip" }

  if (cdOffset + cdSize > eocdOffset) return { ok: false, problem: "not-zip" }

  if (totalEntries > limits.entries) return { ok: false, problem: "too-large" }

  const directory = readCentralDirectory(bytes, view, cdOffset, cdOffset + cdSize, totalEntries, limits)

  if (!directory.ok) return directory

  return unpackEntries(bytes, view, cdOffset, directory.records, limits)
}

function findEocd(view: DataView, length: number) {
  const minOffset = Math.max(0, length - EOCD_MIN_SIZE - MAX_COMMENT_SIZE)

  for (let offset = length - EOCD_MIN_SIZE; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) !== SIG_EOCD) continue

    const commentLen = view.getUint16(offset + 20, true)

    if (offset + EOCD_MIN_SIZE + commentLen === length) return offset
  }

  return -1
}

function readCentralDirectory(
  bytes: Uint8Array,
  view: DataView,
  cdOffset: number,
  cdEnd: number,
  totalEntries: number,
  limits: ZipLimits,
):
  | { readonly ok: true; readonly records: readonly CentralRecord[] }
  | { readonly ok: false; readonly problem: ZipProblem } {
  const records: CentralRecord[] = []
  const seen = new Set<string>()
  let pos = cdOffset
  let declaredUnpacked = 0

  for (let index = 0; index < totalEntries; index += 1) {
    if (pos + CENTRAL_HEADER_MIN_SIZE > cdEnd) return { ok: false, problem: "not-zip" }

    if (view.getUint32(pos, true) !== SIG_CENTRAL_HEADER) return { ok: false, problem: "not-zip" }

    const versionMadeBy = view.getUint16(pos + 4, true)
    const flags = view.getUint16(pos + 8, true)
    const method = view.getUint16(pos + 10, true)
    const crc = view.getUint32(pos + 16, true)
    const compressedSize = view.getUint32(pos + 20, true)
    const uncompressedSize = view.getUint32(pos + 24, true)
    const nameLen = view.getUint16(pos + 28, true)
    const extraLen = view.getUint16(pos + 30, true)
    const commentLen = view.getUint16(pos + 32, true)
    const diskStart = view.getUint16(pos + 34, true)
    const externalAttr = view.getUint32(pos + 38, true)
    const localHeaderOffset = view.getUint32(pos + 42, true)

    const nameStart = pos + CENTRAL_HEADER_MIN_SIZE
    const extraStart = nameStart + nameLen
    const headerEnd = extraStart + extraLen + commentLen

    if (headerEnd > cdEnd) return { ok: false, problem: "not-zip" }

    if ((flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTED | FLAG_CD_ENCRYPTED)) !== 0)
      return { ok: false, problem: "not-zip" }

    if (method !== 0 && method !== 8) return { ok: false, problem: "not-zip" }

    if (diskStart !== 0) return { ok: false, problem: "not-zip" }

    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff)
      return { ok: false, problem: "not-zip" }

    if (method === 0 && compressedSize !== uncompressedSize) return { ok: false, problem: "not-zip" }

    const rawName = decodeEntryName(bytes.subarray(nameStart, extraStart), (flags & FLAG_UTF8) !== 0)

    if (rawName === undefined) return { ok: false, problem: "not-zip" }

    const creator = versionMadeBy >> 8
    const isUnix = creator === 3 || creator === 19
    const unixMode = (externalAttr >>> 16) & 0xffff

    if (isUnix && (unixMode & 0o170000) === 0o120000) return { ok: false, problem: "unsafe" }

    const parsedPath = normalizeEntryPath(rawName)

    if (!parsedPath.ok) return { ok: false, problem: parsedPath.problem }

    const isFolder =
      parsedPath.isFolder ||
      (isUnix && (unixMode & 0o170000) === 0o040000) ||
      (!isUnix && (externalAttr & 0x10) !== 0 && compressedSize === 0 && uncompressedSize === 0)

    pos = headerEnd

    if (isFolder || parsedPath.segments.length === 0 || isIgnoredPath(parsedPath.segments)) continue

    declaredUnpacked += uncompressedSize

    if (declaredUnpacked > limits.unpackedBytes) return { ok: false, problem: "too-large" }

    const entryPath = parsedPath.segments.join("/")

    if (seen.has(entryPath)) return { ok: false, problem: "not-zip" }

    seen.add(entryPath)

    records.push({
      path: entryPath,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      executable: isUnix && (unixMode & 0o111) !== 0,
    })
  }

  return { ok: true, records }
}

function unpackEntries(
  bytes: Uint8Array,
  view: DataView,
  cdOffset: number,
  records: readonly CentralRecord[],
  limits: ZipLimits,
): ZipResult {
  const entries: ZipEntry[] = []
  let unpackedTotal = 0

  for (const record of records) {
    const localOffset = record.localHeaderOffset

    if (localOffset + LOCAL_HEADER_MIN_SIZE > cdOffset) return { ok: false, problem: "not-zip" }

    if (view.getUint32(localOffset, true) !== SIG_LOCAL_HEADER) return { ok: false, problem: "not-zip" }

    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)

    // The rest of the local header repeats the central directory, or leaves it out in an archive written as a stream.
    const dataStart = localOffset + LOCAL_HEADER_MIN_SIZE + localNameLen + localExtraLen
    const dataEnd = dataStart + record.compressedSize

    if (dataStart > cdOffset || dataEnd > cdOffset) return { ok: false, problem: "not-zip" }

    const remaining = limits.unpackedBytes - unpackedTotal
    const payload = bytes.subarray(dataStart, dataEnd)
    const inflated = unpackPayload(payload, record.method, record.uncompressedSize, remaining)

    if (!inflated.ok) return inflated

    if (crc32(inflated.bytes) !== record.crc) return { ok: false, problem: "not-zip" }

    unpackedTotal += inflated.bytes.byteLength

    if (unpackedTotal > limits.unpackedBytes) return { ok: false, problem: "too-large" }

    entries.push({ path: record.path, bytes: inflated.bytes, executable: record.executable })
  }

  return { ok: true, entries }
}

function unpackPayload(
  payload: Uint8Array,
  method: number,
  declaredSize: number,
  remaining: number,
):
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly problem: "not-zip" | "too-large" } {
  if (method === 0) {
    if (payload.byteLength > remaining) return { ok: false, problem: "too-large" }

    return { ok: true, bytes: payload }
  }

  // `node:zlib` requires `maxOutputLength >= 1`. Cap at the smaller of the declared size and remaining total budget
  // so a deflate bomb with a small declared size cannot allocate up to the global cap.
  const bound = Math.min(declaredSize, remaining)

  try {
    const out = inflateRawSync(payload, { maxOutputLength: Math.max(1, bound) })

    if (out.byteLength > remaining) return { ok: false, problem: "too-large" }

    if (out.byteLength !== declaredSize) return { ok: false, problem: "not-zip" }

    return { ok: true, bytes: out }
  } catch (error) {
    if (isBufferTooLarge(error)) return { ok: false, problem: declaredSize >= remaining ? "too-large" : "not-zip" }

    return { ok: false, problem: "not-zip" }
  }
}

function isBufferTooLarge(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ERR_BUFFER_TOO_LARGE"
}

function decodeEntryName(bytes: Uint8Array, utf8Flag: boolean): string | undefined {
  if (bytes.byteLength === 0) return undefined

  if (utf8Flag) {
    try {
      return utf8Fatal.decode(bytes)
    } catch {
      return undefined
    }
  }

  try {
    return utf8Fatal.decode(bytes)
  } catch {
    return gbkDecoder.decode(bytes)
  }
}

function normalizeEntryPath(
  rawName: string,
):
  | { readonly ok: true; readonly segments: readonly string[]; readonly isFolder: boolean }
  | { readonly ok: false; readonly problem: "unsafe" } {
  if (rawName.includes("\0")) return { ok: false, problem: "unsafe" }

  const slashes = rawName.replaceAll("\\", "/")

  if (slashes.startsWith("/") || DRIVE_PREFIX.test(slashes)) return { ok: false, problem: "unsafe" }

  const isFolder = slashes.endsWith("/")
  const rawSegments = slashes.split("/")
  const segments: string[] = []

  for (const segment of rawSegments) {
    if (segment === "" || segment === ".") continue

    if (segment === "..") return { ok: false, problem: "unsafe" }

    segments.push(segment)
  }

  return { ok: true, segments, isFolder }
}

function isIgnoredPath(segments: readonly string[]) {
  if (segments.includes("__MACOSX")) return true

  const last = segments[segments.length - 1]
  const lower = last.toLowerCase()

  return last === ".DS_Store" || lower === "thumbs.db" || lower === "desktop.ini"
}
