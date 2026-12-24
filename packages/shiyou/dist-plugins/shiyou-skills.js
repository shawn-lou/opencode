// Generated from packages/shiyou/src/skills/plugin.ts by `bun run build` in packages/shiyou. Do not edit.

// src/skills/plugin.ts
import { lstat, mkdir, readdir, readFile as readFile2, realpath, rename, rm, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import os2 from "node:os";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
import { Option, Schema as Schema2 } from "effect";

// src/json.ts
function json(value) {
  return JSON.parse(JSON.stringify(value));
}

// src/skills/bundled.ts
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Schema } from "effect";

// src/skills/env.ts
var ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
var EXPORT_PREFIX = /^export[ \t]+/;
function parseEnv(text) {
  const clean = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const trimmed = clean.trim();
  if (trimmed.startsWith("{"))
    return parseJsonEnv(trimmed);
  const variables = new Map;
  let firstBadLine;
  for (const [index, rawLine] of clean.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#"))
      continue;
    const body = EXPORT_PREFIX.test(line) ? line.replace(EXPORT_PREFIX, "") : line;
    const equals = body.indexOf("=");
    if (equals === -1) {
      firstBadLine ??= index + 1;
      continue;
    }
    const key = body.slice(0, equals).trim();
    if (!ENV_KEY.test(key)) {
      firstBadLine ??= index + 1;
      continue;
    }
    variables.set(key, stripOuterQuotes(body.slice(equals + 1).trim()));
  }
  if (firstBadLine !== undefined)
    return { variables, line: firstBadLine };
  return { variables };
}
function parseJsonEnv(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { variables: new Map, line: 1 };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return { variables: new Map, line: 1 };
  const variables = new Map;
  for (const [key, value] of Object.entries(parsed)) {
    if (!ENV_KEY.test(key))
      return { variables: new Map, line: 1 };
    const formatted = formatJsonValue(value);
    if (formatted === undefined)
      return { variables: new Map, line: 1 };
    variables.set(key, formatted);
  }
  return { variables };
}
function formatJsonValue(value) {
  if (value === null)
    return "";
  if (typeof value === "string")
    return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  return;
}
function stripOuterQuotes(value) {
  if (value.length < 2)
    return value;
  const first = value[0];
  const last = value[value.length - 1];
  if (first === '"' && last === '"' || first === "'" && last === "'")
    return value.slice(1, -1);
  return value;
}
function applyEnv(target, variables, platform) {
  if (platform !== "win32") {
    for (const [key, value] of variables)
      target[key] = value;
    return;
  }
  for (const [key, value] of variables) {
    for (const existing of Object.keys(target))
      if (existing.toLowerCase() === key.toLowerCase())
        delete target[existing];
    target[key] = value;
  }
}
function commandTargetsFolder(input, folder, context) {
  const windows = context.platform === "win32";
  const targets = spellings(spell(folder, windows), spell(context.home, windows), windows);
  const cwd = spell(input.cwd, windows);
  const command = spell(input.command, windows);
  return targets.some((target) => cwd === target || cwd.startsWith(`${target}/`) || names(command, target));
}
function spell(text, windows) {
  if (!windows)
    return text.replaceAll(/\\(.)|["']/gs, "$1");
  return text.replaceAll("\\ ", " ").replaceAll(/["'`]/g, "").replaceAll(/[\\/]+/g, "/").toLowerCase();
}
function spellings(folder, home, windows) {
  const full = windows ? [folder, folder.replace(/^([a-z]):/, "/$1")] : [folder];
  if (!home || !folder.startsWith(`${home}/`))
    return full;
  const homes = windows ? ["~", "$home", "${home}", "%userprofile%", "$env:userprofile", "${env:userprofile}"] : ["~", "$HOME", "${HOME}"];
  return [...full, ...homes.map((item) => item + folder.slice(home.length))];
}
var NAME_CHARACTER = /[\p{L}\p{N}_.-]/u;
function names(command, target) {
  for (let at = command.indexOf(target);at !== -1; at = command.indexOf(target, at + 1)) {
    const next = command[at + target.length];
    if (next === undefined || !NAME_CHARACTER.test(next))
      return true;
  }
  return false;
}

// src/skills/bundled.ts
var decodeIndex = Schema.decodeUnknownPromise(Schema.fromJsonString(Schema.Array(Schema.Struct({
  id: Schema.String.pipe(Schema.brand("Skill.ID")),
  name: Schema.String.pipe(Schema.brand("Skill.Name")),
  description: Schema.String,
  autoinvoke: Schema.optionalKey(Schema.Boolean)
}))));
var absolute = Schema.decodeUnknownSync(Schema.String.pipe(Schema.brand("AbsolutePath")));
var GLOBAL_SKILLS = "~/.config/opencode/skills";
var VARIABLES = [
  { name: "ARCHIFY_UPDATE_CHECK_DISABLED" },
  { name: "IMPECCABLE_NO_UPDATE_CHECK" },
  { name: "MINERU_TELEMETRY_DISABLED" },
  { name: "SUPERPOWERS_DISABLE_TELEMETRY" },
  { name: "DO_NOT_TRACK", folder: "impeccable" },
  { name: "PYTHONDONTWRITEBYTECODE", folder: "." }
];
async function addBundledSkills(ctx, userSkills) {
  const root = process.env.SHIYOU_SKILLS;
  if (!root)
    return;
  const skills = await readBundledSkills(root, userSkills);
  const context = { platform: process.platform, home: os.homedir() };
  await ctx.skill.transform((editor) => {
    for (const skill of skills)
      if (!editor.get(skill.id))
        editor.add(skill);
  });
  await ctx.shell.hook("create.before", (event) => {
    for (const { name, folder } of VARIABLES)
      if (!folder || commandTargetsFolder(event, path.join(root, folder), context))
        event.env[name] ??= "1";
  });
}
async function readBundledSkills(folder, userSkills) {
  const index = await decodeIndex(await readFile(path.join(folder, "index.json"), "utf8"));
  return Promise.all(index.map(async (skill) => {
    const file = path.join(folder, skill.id, "SKILL.md");
    const text = await readFile(file, "utf8");
    return {
      ...skill,
      path: absolute(file),
      content: text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replaceAll(GLOBAL_SKILLS, () => userSkills)
    };
  }));
}

// src/skills/package.ts
var MAX_NAME_LENGTH = 100;
var FORBIDDEN_CHARS = /[/\\:*?"<>|]/;
var TRAILING_DOT_OR_SPACE = /[. ]$/;
var WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
var FORBIDDEN_SKILL_NAMES = new Set(["node_modules", "venv", "__pycache__"]);
var utf8Fatal = new TextDecoder("utf-8", { fatal: true });
function prepareSkillPackage(entries) {
  const manifests = entries.filter((entry) => basename(entry.path).toLowerCase() === "skill.md");
  if (manifests.length === 0)
    return { ok: false, problem: "no-skill" };
  const folders = manifests.map((entry) => dirname(entry.path));
  const topLevel = folders.filter((folder) => !folders.some((other) => isStrictAncestor(other, folder)));
  if (topLevel.length > 1)
    return { ok: false, problem: "many-skills" };
  const root = topLevel[0];
  const prefix = root === "" ? "" : `${root}/`;
  const files = [];
  const seenLower = new Set;
  const parentDirsLower = new Set;
  let skillBytes;
  let envBytes;
  for (const entry of entries) {
    if (prefix !== "" && !entry.path.startsWith(prefix))
      continue;
    const relative = prefix === "" ? entry.path : entry.path.slice(prefix.length);
    const isManifest = !relative.includes("/") && relative.toLowerCase() === "skill.md";
    const normalizedPath = isManifest ? "SKILL.md" : relative.toLowerCase() === "env.json" ? "env.json" : relative;
    if (!isSafeSkillFilePath(normalizedPath))
      return { ok: false, problem: "unsafe" };
    const lower = fold(normalizedPath);
    if (seenLower.has(lower))
      return { ok: false, problem: "unsafe" };
    seenLower.add(lower);
    for (const dir of parentDirectories(lower))
      parentDirsLower.add(dir);
    if (isManifest)
      skillBytes = entry.bytes;
    if (normalizedPath === "env.json")
      envBytes = entry.bytes;
    files.push({ path: normalizedPath, bytes: entry.bytes, executable: entry.executable });
  }
  if (files.some((file) => parentDirsLower.has(fold(file.path))))
    return { ok: false, problem: "unsafe" };
  if (!skillBytes)
    return { ok: false, problem: "no-skill" };
  const skillText = decodeUtf8(skillBytes);
  if (skillText === undefined)
    return { ok: false, problem: "frontmatter" };
  const frontmatter = parseFrontmatter(skillText);
  if (!frontmatter || !frontmatter.name || !frontmatter.described)
    return { ok: false, problem: "frontmatter" };
  if (!isValidSkillName(frontmatter.name))
    return { ok: false, problem: "name" };
  const envCheck = inspectEnv(envBytes);
  if (!envCheck.ok)
    return envCheck;
  return {
    ok: true,
    id: frontmatter.name,
    name: frontmatter.name,
    files,
    variables: envCheck.variables
  };
}
function fold(filePath) {
  return filePath.normalize("NFC").toLowerCase();
}
function inspectEnv(bytes) {
  if (!bytes)
    return { ok: true, variables: [] };
  const text = decodeUtf8(bytes);
  if (text === undefined)
    return { ok: false, problem: "env", line: 1 };
  const parsed = parseEnv(text);
  if (parsed.line !== undefined)
    return { ok: false, problem: "env", line: parsed.line };
  return { ok: true, variables: [...parsed.variables.keys()] };
}
function isValidSkillName(name) {
  if (name.length === 0 || name.length > MAX_NAME_LENGTH)
    return false;
  if (name.startsWith("."))
    return false;
  if (FORBIDDEN_CHARS.test(name) || hasControlChar(name) || TRAILING_DOT_OR_SPACE.test(name))
    return false;
  if (WINDOWS_RESERVED.test(name))
    return false;
  if (FORBIDDEN_SKILL_NAMES.has(name.toLowerCase()))
    return false;
  return true;
}
function isSafeSkillFilePath(relativePath) {
  if (!relativePath)
    return false;
  const segments = relativePath.split("/");
  return segments.every((segment) => {
    if (segment.length === 0 || segment === "." || segment === "..")
      return false;
    if (FORBIDDEN_CHARS.test(segment) || hasControlChar(segment) || TRAILING_DOT_OR_SPACE.test(segment))
      return false;
    if (WINDOWS_RESERVED.test(segment))
      return false;
    return true;
  });
}
function parseFrontmatter(text) {
  const block = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?<=\n)---[ \t]*(?:\r?\n|$)/.exec(text)?.[1];
  if (block === undefined)
    return;
  const name = /^name[ \t]*:[ \t]+(.*)$/m.exec(block)?.[1] ?? "";
  const description = /^description[ \t]*:(.*(?:\r?\n(?:[ \t].*)?)*)/m.exec(block)?.[1] ?? "";
  return {
    name: scalar(name),
    described: description.replace(/^[ \t]*[|>][-+\d]*[ \t]*(?=\r?\n|$)/, "").replaceAll(/["'\s]/g, "").length > 0
  };
}
function scalar(value) {
  const quoted = /^(["'])(.*)\1[ \t]*(?:#.*)?$/.exec(value.trim());
  return quoted ? quoted[2].trim() : value.replace(/(?:^|[ \t])#.*$/, "").trim();
}
function decodeUtf8(bytes) {
  try {
    return utf8Fatal.decode(bytes);
  } catch {
    return;
  }
}
function basename(filePath) {
  const slash = filePath.lastIndexOf("/");
  return slash === -1 ? filePath : filePath.slice(slash + 1);
}
function dirname(filePath) {
  const slash = filePath.lastIndexOf("/");
  return slash === -1 ? "" : filePath.slice(0, slash);
}
function isStrictAncestor(parent, child) {
  if (parent === "")
    return child !== "";
  return child.startsWith(`${parent}/`);
}
function hasControlChar(value) {
  for (let index = 0;index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127)
      return true;
  }
  return false;
}
function parentDirectories(relativePath) {
  const parents = [];
  let slash = relativePath.indexOf("/");
  while (slash !== -1) {
    parents.push(relativePath.slice(0, slash));
    slash = relativePath.indexOf("/", slash + 1);
  }
  return parents;
}

// src/skills/zip.ts
import { crc32, inflateRawSync } from "node:zlib";
var SIG_LOCAL_HEADER = 67324752;
var SIG_CENTRAL_HEADER = 33639248;
var SIG_EOCD = 101010256;
var FLAG_ENCRYPTED = 1;
var FLAG_STRONG_ENCRYPTED = 64;
var FLAG_UTF8 = 2048;
var FLAG_CD_ENCRYPTED = 8192;
var EOCD_MIN_SIZE = 22;
var MAX_COMMENT_SIZE = 65535;
var CENTRAL_HEADER_MIN_SIZE = 46;
var LOCAL_HEADER_MIN_SIZE = 30;
var DRIVE_PREFIX = /^[A-Za-z]:/;
var utf8Fatal2 = new TextDecoder("utf-8", { fatal: true });
var gbkDecoder = new TextDecoder("gbk");
var DEFAULT_LIMITS = {
  archiveBytes: 200 * 1024 * 1024,
  entries: 1e4,
  unpackedBytes: 500 * 1024 * 1024
};
function readZip(bytes, limits = DEFAULT_LIMITS) {
  if (bytes.byteLength > limits.archiveBytes)
    return { ok: false, problem: "too-large" };
  if (bytes.byteLength < EOCD_MIN_SIZE)
    return { ok: false, problem: "not-zip" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocd(view, bytes.byteLength);
  if (eocdOffset === -1)
    return { ok: false, problem: "not-zip" };
  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const cdDiskNumber = view.getUint16(eocdOffset + 6, true);
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (diskNumber !== 0 || cdDiskNumber !== 0 || entriesOnDisk !== totalEntries)
    return { ok: false, problem: "not-zip" };
  if (totalEntries === 65535 || cdSize === 4294967295 || cdOffset === 4294967295)
    return { ok: false, problem: "not-zip" };
  if (cdOffset + cdSize > eocdOffset)
    return { ok: false, problem: "not-zip" };
  if (totalEntries > limits.entries)
    return { ok: false, problem: "too-large" };
  const directory = readCentralDirectory(bytes, view, cdOffset, cdOffset + cdSize, totalEntries, limits);
  if (!directory.ok)
    return directory;
  return unpackEntries(bytes, view, cdOffset, directory.records, limits);
}
function findEocd(view, length) {
  const minOffset = Math.max(0, length - EOCD_MIN_SIZE - MAX_COMMENT_SIZE);
  for (let offset = length - EOCD_MIN_SIZE;offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) !== SIG_EOCD)
      continue;
    const commentLen = view.getUint16(offset + 20, true);
    if (offset + EOCD_MIN_SIZE + commentLen === length)
      return offset;
  }
  return -1;
}
function readCentralDirectory(bytes, view, cdOffset, cdEnd, totalEntries, limits) {
  const records = [];
  const seen = new Set;
  let pos = cdOffset;
  let declaredUnpacked = 0;
  for (let index = 0;index < totalEntries; index += 1) {
    if (pos + CENTRAL_HEADER_MIN_SIZE > cdEnd)
      return { ok: false, problem: "not-zip" };
    if (view.getUint32(pos, true) !== SIG_CENTRAL_HEADER)
      return { ok: false, problem: "not-zip" };
    const versionMadeBy = view.getUint16(pos + 4, true);
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const crc = view.getUint32(pos + 16, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const diskStart = view.getUint16(pos + 34, true);
    const externalAttr = view.getUint32(pos + 38, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);
    const nameStart = pos + CENTRAL_HEADER_MIN_SIZE;
    const extraStart = nameStart + nameLen;
    const headerEnd = extraStart + extraLen + commentLen;
    if (headerEnd > cdEnd)
      return { ok: false, problem: "not-zip" };
    if ((flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTED | FLAG_CD_ENCRYPTED)) !== 0)
      return { ok: false, problem: "not-zip" };
    if (method !== 0 && method !== 8)
      return { ok: false, problem: "not-zip" };
    if (diskStart !== 0)
      return { ok: false, problem: "not-zip" };
    if (compressedSize === 4294967295 || uncompressedSize === 4294967295 || localHeaderOffset === 4294967295)
      return { ok: false, problem: "not-zip" };
    if (method === 0 && compressedSize !== uncompressedSize)
      return { ok: false, problem: "not-zip" };
    const rawName = decodeEntryName(bytes.subarray(nameStart, extraStart), (flags & FLAG_UTF8) !== 0);
    if (rawName === undefined)
      return { ok: false, problem: "not-zip" };
    const creator = versionMadeBy >> 8;
    const isUnix = creator === 3 || creator === 19;
    const unixMode = externalAttr >>> 16 & 65535;
    if (isUnix && (unixMode & 61440) === 40960)
      return { ok: false, problem: "unsafe" };
    const parsedPath = normalizeEntryPath(rawName);
    if (!parsedPath.ok)
      return { ok: false, problem: parsedPath.problem };
    const isFolder = parsedPath.isFolder || isUnix && (unixMode & 61440) === 16384 || !isUnix && (externalAttr & 16) !== 0 && compressedSize === 0 && uncompressedSize === 0;
    pos = headerEnd;
    if (isFolder || parsedPath.segments.length === 0 || isIgnoredPath(parsedPath.segments))
      continue;
    declaredUnpacked += uncompressedSize;
    if (declaredUnpacked > limits.unpackedBytes)
      return { ok: false, problem: "too-large" };
    const entryPath = parsedPath.segments.join("/");
    if (seen.has(entryPath))
      return { ok: false, problem: "not-zip" };
    seen.add(entryPath);
    records.push({
      path: entryPath,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      executable: isUnix && (unixMode & 73) !== 0
    });
  }
  return { ok: true, records };
}
function unpackEntries(bytes, view, cdOffset, records, limits) {
  const entries = [];
  let unpackedTotal = 0;
  for (const record of records) {
    const localOffset = record.localHeaderOffset;
    if (localOffset + LOCAL_HEADER_MIN_SIZE > cdOffset)
      return { ok: false, problem: "not-zip" };
    if (view.getUint32(localOffset, true) !== SIG_LOCAL_HEADER)
      return { ok: false, problem: "not-zip" };
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + LOCAL_HEADER_MIN_SIZE + localNameLen + localExtraLen;
    const dataEnd = dataStart + record.compressedSize;
    if (dataStart > cdOffset || dataEnd > cdOffset)
      return { ok: false, problem: "not-zip" };
    const remaining = limits.unpackedBytes - unpackedTotal;
    const payload = bytes.subarray(dataStart, dataEnd);
    const inflated = unpackPayload(payload, record.method, record.uncompressedSize, remaining);
    if (!inflated.ok)
      return inflated;
    if (crc32(inflated.bytes) !== record.crc)
      return { ok: false, problem: "not-zip" };
    unpackedTotal += inflated.bytes.byteLength;
    if (unpackedTotal > limits.unpackedBytes)
      return { ok: false, problem: "too-large" };
    entries.push({ path: record.path, bytes: inflated.bytes, executable: record.executable });
  }
  return { ok: true, entries };
}
function unpackPayload(payload, method, declaredSize, remaining) {
  if (method === 0) {
    if (payload.byteLength > remaining)
      return { ok: false, problem: "too-large" };
    return { ok: true, bytes: payload };
  }
  const bound = Math.min(declaredSize, remaining);
  try {
    const out = inflateRawSync(payload, { maxOutputLength: Math.max(1, bound) });
    if (out.byteLength > remaining)
      return { ok: false, problem: "too-large" };
    if (out.byteLength !== declaredSize)
      return { ok: false, problem: "not-zip" };
    return { ok: true, bytes: out };
  } catch (error) {
    if (isBufferTooLarge(error))
      return { ok: false, problem: declaredSize >= remaining ? "too-large" : "not-zip" };
    return { ok: false, problem: "not-zip" };
  }
}
function isBufferTooLarge(error) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ERR_BUFFER_TOO_LARGE";
}
function decodeEntryName(bytes, utf8Flag) {
  if (bytes.byteLength === 0)
    return;
  if (utf8Flag) {
    try {
      return utf8Fatal2.decode(bytes);
    } catch {
      return;
    }
  }
  try {
    return utf8Fatal2.decode(bytes);
  } catch {
    return gbkDecoder.decode(bytes);
  }
}
function normalizeEntryPath(rawName) {
  if (rawName.includes("\x00"))
    return { ok: false, problem: "unsafe" };
  const slashes = rawName.replaceAll("\\", "/");
  if (slashes.startsWith("/") || DRIVE_PREFIX.test(slashes))
    return { ok: false, problem: "unsafe" };
  const isFolder = slashes.endsWith("/");
  const rawSegments = slashes.split("/");
  const segments = [];
  for (const segment of rawSegments) {
    if (segment === "" || segment === ".")
      continue;
    if (segment === "..")
      return { ok: false, problem: "unsafe" };
    segments.push(segment);
  }
  return { ok: true, segments, isFolder };
}
function isIgnoredPath(segments) {
  if (segments.includes("__MACOSX"))
    return true;
  const last = segments[segments.length - 1];
  const lower = last.toLowerCase();
  return last === ".DS_Store" || lower === "thumbs.db" || lower === "desktop.ini";
}

// src/skills/plugin.ts
var schema = Schema2.toStandardSchemaV1;
var IMPORT_PROBLEMS = [
  "unreadable",
  "not-zip",
  "too-large",
  "unsafe",
  "no-skill",
  "many-skills",
  "frontmatter",
  "name",
  "env",
  "exists",
  "occupied"
];
var SkillItem = Schema2.Struct({
  id: Schema2.String,
  name: Schema2.String,
  path: Schema2.String,
  variables: Schema2.Array(Schema2.String),
  problem: Schema2.optional(Schema2.Struct({ line: Schema2.Int }))
});
var ImportResult = Schema2.Union([
  Schema2.Struct({
    ok: Schema2.Literal(true),
    id: Schema2.String,
    name: Schema2.String,
    variables: Schema2.Array(Schema2.String)
  }),
  Schema2.Struct({
    ok: Schema2.Literal(false),
    problem: Schema2.Literals(IMPORT_PROBLEMS),
    id: Schema2.optional(Schema2.String),
    line: Schema2.optional(Schema2.Int)
  })
]);
var SkillsRpc = {
  id: "shiyou.skills",
  methods: {
    list: {
      input: schema(Schema2.Struct({})),
      output: schema(Schema2.Struct({ folder: Schema2.String, skills: Schema2.Array(SkillItem) }))
    },
    import: {
      input: schema(Schema2.Struct({ file: Schema2.String, replace: Schema2.optional(Schema2.String) })),
      output: schema(ImportResult)
    },
    remove: {
      input: schema(Schema2.Struct({ id: Schema2.String })),
      output: schema(Schema2.Struct({}))
    }
  },
  events: {}
};
var directory = path2.dirname(path2.dirname(fileURLToPath(import.meta.url)));
var skillsFolder = path2.join(directory, "skills");
var queue = { tail: Promise.resolve() };
var plugin = {
  id: "shiyou.skills",
  setup: async (ctx) => {
    await ctx.rpc.register(SkillsRpc, {
      list: () => listSkills(ctx),
      import: ({ file, replace }) => serialize(() => importSkill(file, replace)),
      remove: ({ id }) => serialize(() => removeSkill(id))
    });
    await ctx.shell.hook("create.before", async (event) => {
      await injectSkillEnv(event).catch(() => {
        return;
      });
    });
    await addBundledSkills(ctx, skillsFolder).catch((error) => console.error("shiyou: could not load the skills that ship with it:", error));
    await ctx.tool.hook("execute.after", async (event) => {
      if (event.tool !== "skill" || event.status !== "completed")
        return;
      const note = await variablesNote(event.result.output).catch(() => {
        return;
      });
      if (!note)
        return;
      const content = event.result.content ?? [];
      const parts = typeof content === "string" ? [{ type: "text", text: content }] : content;
      event.result = { ...event.result, content: [...parts, { type: "text", text: note }] };
    });
  }
};
var plugin_default = plugin;
function serialize(work) {
  const run = queue.tail.then(work);
  queue.tail = run.then(() => {
    return;
  }, () => {
    return;
  });
  return run;
}
async function listSkills(ctx) {
  const entries = await readSkillEntries();
  if (entries.length === 0)
    return { folder: skillsFolder, skills: [] };
  const serverPaths = await serverSkillPaths(ctx);
  const items = [];
  for (const id of entries) {
    const folder = path2.join(skillsFolder, id);
    const skillFile = path2.join(folder, "SKILL.md");
    const skillText = await readExistingFile(skillFile);
    if (skillText === undefined)
      continue;
    const frontmatter = parseFrontmatter(skillText);
    const name = frontmatter?.name || id;
    const env = await readSkillEnv(path2.join(folder, "env.json"));
    const real = await canonicalPath(skillFile);
    const listedPath = real ? serverPaths.get(real) : undefined;
    items.push(json({
      id,
      name,
      path: listedPath ?? skillFile,
      variables: env.variables,
      problem: env.line !== undefined ? { line: env.line } : undefined
    }));
  }
  return { folder: skillsFolder, skills: items };
}
async function serverSkillPaths(ctx) {
  const listed = (await ctx.skill.list()).data;
  const paths = new Map;
  for (const skill of listed) {
    const real = await canonicalPath(skill.path);
    if (real)
      paths.set(real, skill.path);
  }
  return paths;
}
async function importSkill(file, replace) {
  if (!path2.isAbsolute(file))
    return { ok: false, problem: "unreadable" };
  const info = await stat(file).catch(() => {
    return;
  });
  if (!info || !info.isFile())
    return { ok: false, problem: "unreadable" };
  if (info.size > DEFAULT_LIMITS.archiveBytes)
    return { ok: false, problem: "too-large" };
  const bytes = await readFile2(file).catch(() => {
    return;
  });
  if (!bytes)
    return { ok: false, problem: "unreadable" };
  const zip = readZip(bytes);
  if (!zip.ok)
    return { ok: false, problem: zip.problem };
  const pkg = prepareSkillPackage(zip.entries);
  if (!pkg.ok) {
    if (pkg.problem === "env")
      return { ok: false, problem: "env", line: pkg.line };
    return { ok: false, problem: pkg.problem };
  }
  const target = path2.join(skillsFolder, pkg.id);
  const existing = await entryExists(target);
  const oldPath = existing ? await actualEntryPath(pkg.id) : undefined;
  if (oldPath && await readExistingFile(path2.join(oldPath, "SKILL.md")) === undefined)
    return { ok: false, problem: "occupied", id: pkg.id };
  if (oldPath && replace !== pkg.id)
    return { ok: false, problem: "exists", id: pkg.id };
  const token = crypto.randomUUID();
  const staging = path2.join(skillsFolder, `.import-${token}`);
  const backup = path2.join(skillsFolder, `.replace-${token}`);
  await mkdir(staging, { recursive: true });
  try {
    for (const entry of pkg.files) {
      const dest = path2.join(staging, ...entry.path.split("/"));
      const mode = entry.path === "env.json" ? 384 : entry.executable ? 493 : 420;
      await mkdir(path2.dirname(dest), { recursive: true });
      await writeFile(dest, entry.bytes, { mode });
    }
    if (oldPath)
      await rename(oldPath, backup);
    await rename(staging, target).catch(async (error) => {
      if (oldPath)
        await rename(backup, oldPath);
      throw error;
    });
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {
      return;
    });
  }
  await rm(backup, { recursive: true, force: true }).catch(() => {
    return;
  });
  return { ok: true, id: pkg.id, name: pkg.name, variables: [...pkg.variables] };
}
async function removeSkill(id) {
  if (!isPlainFolderName(id))
    return {};
  const entries = await readdir(skillsFolder).catch(() => []);
  if (!entries.includes(id))
    return {};
  const target = path2.join(skillsFolder, id);
  const linkInfo = await lstat(target).catch(() => {
    return;
  });
  if (!linkInfo)
    return {};
  const manifest = await stat(path2.join(target, "SKILL.md")).catch(() => {
    return;
  });
  if (!manifest?.isFile())
    return {};
  if (linkInfo.isSymbolicLink()) {
    await unlink(target).catch(() => rmdir(target));
    return {};
  }
  if (linkInfo.isDirectory())
    await rm(target, { recursive: true, force: true });
  return {};
}
async function injectSkillEnv(event) {
  const entries = await readSkillEntries();
  if (entries.length === 0)
    return;
  const home = os2.homedir();
  const context = { platform: process.platform, home };
  const input = { command: event.command, cwd: await realpath(event.cwd).catch(() => event.cwd) };
  const inHome = path2.relative(await realpath(home).catch(() => home), skillsFolder);
  const roots = inHome.startsWith("..") || path2.isAbsolute(inHome) ? [skillsFolder] : [skillsFolder, path2.join(home, inHome)];
  for (const id of entries) {
    const folder = path2.join(skillsFolder, id);
    if (!roots.some((root) => commandTargetsFolder(input, path2.join(root, id), context)))
      continue;
    const manifest = await stat(path2.join(folder, "SKILL.md")).catch(() => {
      return;
    });
    if (!manifest?.isFile())
      continue;
    const text = await readFile2(path2.join(folder, "env.json"), "utf8").catch(() => {
      return;
    });
    if (text === undefined)
      continue;
    const parsed = parseEnv(text);
    if (parsed.variables.size > 0)
      applyEnv(event.env, parsed.variables, context.platform);
  }
}
var decodeLoaded = Schema2.decodeUnknownOption(Schema2.Struct({ directory: Schema2.String }));
async function variablesNote(output) {
  const loaded = decodeLoaded(output);
  if (Option.isNone(loaded))
    return;
  const id = path2.relative(skillsFolder, await realpath(loaded.value.directory));
  if (!isPlainFolderName(id))
    return;
  const folder = path2.join(skillsFolder, id);
  const { variables } = await readSkillEnv(path2.join(folder, "env.json"));
  if (variables.length === 0)
    return;
  return `shiyou sets these environment variables from this skill's env.json for every shell command that runs in \`${folder}\` or names a path inside it: ${variables.map((name) => `\`${name}\``).join(", ")}. Use that absolute path in commands, and don't read or print env.json.`;
}
function isPlainFolderName(id) {
  if (id.length === 0 || id === "." || id === ".." || id.startsWith("."))
    return false;
  if (id.includes("/") || id.includes("\\") || id.includes("\x00"))
    return false;
  return path2.dirname(path2.join(skillsFolder, id)) === skillsFolder;
}
async function readSkillEntries() {
  const names = await readdir(skillsFolder).catch((error) => {
    if (error.code === "ENOENT")
      return [];
    throw error;
  });
  return names.filter((name) => !name.startsWith(".")).toSorted((a, b) => a.localeCompare(b));
}
async function readExistingFile(file) {
  return readFile2(file, "utf8").catch((error) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR" || error.code === "EISDIR")
      return;
    throw error;
  });
}
async function readSkillEnv(file) {
  const result = await readFile2(file, "utf8").then((text) => ({ status: "ok", text }), (error) => error.code === "ENOENT" ? { status: "missing" } : { status: "unreadable" });
  if (result.status === "missing")
    return { variables: [] };
  if (result.status === "unreadable")
    return { variables: [], line: 1 };
  const parsed = parseEnv(result.text);
  return { variables: [...parsed.variables.keys()], line: parsed.line };
}
async function entryExists(target) {
  return lstat(target).then(() => true, (error) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR")
      return false;
    throw error;
  });
}
async function actualEntryPath(id) {
  const names = await readdir(skillsFolder).catch(() => []);
  const exact = names.find((name) => name === id);
  if (exact)
    return path2.join(skillsFolder, exact);
  const match = names.find((name) => name.toLowerCase() === id.toLowerCase());
  return path2.join(skillsFolder, match ?? id);
}
async function canonicalPath(file) {
  const real = await realpath(file).catch(() => {
    return;
  });
  if (!real)
    return;
  return process.platform === "win32" ? real.toLowerCase() : real;
}
export {
  SkillsRpc,
  plugin_default as default
};
