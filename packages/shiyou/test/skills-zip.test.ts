import { describe, expect, test } from "bun:test"
import { isValidSkillName, parseFrontmatter, prepareSkillPackage } from "../src/skills/package"
import { DEFAULT_LIMITS, readZip } from "../src/skills/zip"
import { buildZip } from "./lib/zip"

const decoder = new TextDecoder()

const skillDoc = (name: string, description = "Helps with tasks.") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`

describe("ZIP reader", () => {
  test("reads stored and deflated entries, data descriptors, comments, modes and skips OS junk", () => {
    const archive = buildZip(
      [
        { name: "my-skill/", method: 0, mode: 0o040755 },
        { name: "__MACOSX/._SKILL.md", data: "junk" },
        { name: "my-skill/.DS_Store", data: "junk" },
        { name: "my-skill/Thumbs.db", data: "junk" },
        { name: "my-skill/Desktop.ini", data: "junk" },
        { name: "my-skill\\SKILL.md", data: skillDoc("my-skill"), method: 0, mode: 0o100644 },
        {
          name: "my-skill/scripts/run.sh",
          data: "#!/bin/sh\necho hi\n",
          method: 8,
          creator: 19,
          mode: 0o100755,
          dataDescriptor: true,
        },
        { name: "my-skill/win.txt", data: "hello", method: 8, creator: 0, externalAttr: 0 },
      ],
      { comment: "skill archive" },
    )

    const result = readZip(archive)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.entries.map((entry) => ({ path: entry.path, executable: entry.executable }))).toEqual([
      { path: "my-skill/SKILL.md", executable: false },
      { path: "my-skill/scripts/run.sh", executable: true },
      { path: "my-skill/win.txt", executable: false },
    ])
    expect(decoder.decode(result.entries[1].bytes)).toBe("#!/bin/sh\necho hi\n")
  })

  test("decodes GBK filenames from Chinese Windows archives when bit 11 is unset", () => {
    // GBK bytes for "测试技能/SKILL.md"
    const gbkName = new Uint8Array([
      0xb2, 0xe2, 0xca, 0xd4, 0xbc, 0xbc, 0xc4, 0xdc, 0x2f, 0x53, 0x4b, 0x49, 0x4c, 0x4c, 0x2e, 0x6d, 0x64,
    ])
    const archive = buildZip([{ nameBytes: gbkName, flags: 0, data: skillDoc("测试技能") }])

    const result = readZip(archive)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.entries[0].path).toBe("测试技能/SKILL.md")

    // Invalid UTF-8 when bit 11 IS set must fail.
    const invalidUtf8 = buildZip([{ nameBytes: gbkName, flags: 0x0800, data: "x" }])
    expect(readZip(invalidUtf8)).toEqual({ ok: false, problem: "not-zip" })
  })

  test("rejects damaged archives, bad CRC, unsupported methods, encryption and ZIP64", () => {
    expect(readZip(new Uint8Array([1, 2, 3, 4]))).toEqual({ ok: false, problem: "not-zip" })
    expect(readZip(new TextEncoder().encode("not a zip archive at all, just text"))).toEqual({
      ok: false,
      problem: "not-zip",
    })
    expect(readZip(buildZip([{ name: "SKILL.md", data: "hi", crc: 0x12345678 }]))).toEqual({
      ok: false,
      problem: "not-zip",
    })
    expect(readZip(buildZip([{ name: "SKILL.md", data: "hi", method: 9 }]))).toEqual({
      ok: false,
      problem: "not-zip",
    })
    expect(readZip(buildZip([{ name: "SKILL.md", data: "hi", flags: 0x0801 }]))).toEqual({
      ok: false,
      problem: "not-zip",
    })
    expect(readZip(buildZip([{ name: "SKILL.md", data: "hi", declaredSize: 0xffffffff }]))).toEqual({
      ok: false,
      problem: "not-zip",
    })
  })

  test("reads archives whose writer adds ZIP64 fields it doesn't need", () => {
    // What streaming writers leave in the local header: the ZIP64 tag, with the sizes it stands for.
    const localExtra = new Uint8Array([0x01, 0x00, 0x10, 0x00, ...new Array<number>(16).fill(0)])
    const result = readZip(buildZip([{ name: "SKILL.md", data: "hi", localExtra, dataDescriptor: true }]))

    expect(result.ok && result.entries.map((entry) => entry.path)).toEqual(["SKILL.md"])
  })

  test("rejects traversal, absolute, drive letter, NUL and symlink entries as unsafe", () => {
    expect(readZip(buildZip([{ name: "../escape.txt", data: "x" }]))).toEqual({ ok: false, problem: "unsafe" })
    expect(readZip(buildZip([{ name: "a/../../escape.txt", data: "x" }]))).toEqual({ ok: false, problem: "unsafe" })
    expect(readZip(buildZip([{ name: "/etc/passwd", data: "x" }]))).toEqual({ ok: false, problem: "unsafe" })
    expect(readZip(buildZip([{ name: "C:/Windows/win.ini", data: "x" }]))).toEqual({ ok: false, problem: "unsafe" })
    expect(readZip(buildZip([{ name: "C:relative.txt", data: "x" }]))).toEqual({ ok: false, problem: "unsafe" })
    expect(readZip(buildZip([{ name: "a\0b.txt", data: "x" }]))).toEqual({ ok: false, problem: "unsafe" })
    expect(readZip(buildZip([{ name: "link", data: "/etc/passwd", creator: 3, mode: 0o120777 }]))).toEqual({
      ok: false,
      problem: "unsafe",
    })
    expect(readZip(buildZip([{ name: "link", data: "/etc/passwd", creator: 19, mode: 0o120755 }]))).toEqual({
      ok: false,
      problem: "unsafe",
    })
  })

  test("enforces size and entry limits and catches lying declared sizes", () => {
    expect(DEFAULT_LIMITS).toEqual({
      archiveBytes: 200 * 1024 * 1024,
      entries: 10_000,
      unpackedBytes: 500 * 1024 * 1024,
    })

    const smallLimits = { archiveBytes: 500, entries: 2, unpackedBytes: 100 }
    expect(readZip(new Uint8Array(501), smallLimits)).toEqual({ ok: false, problem: "too-large" })

    const tooMany = buildZip([
      { name: "a", data: "1" },
      { name: "b", data: "2" },
      { name: "c", data: "3" },
    ])
    expect(readZip(tooMany, smallLimits)).toEqual({ ok: false, problem: "too-large" })

    const tooBigDeclared = buildZip([{ name: "big.txt", data: "a".repeat(150) }])
    expect(readZip(tooBigDeclared, smallLimits)).toEqual({ ok: false, problem: "too-large" })

    // Deflate payload inflates to 2,000 bytes while claiming only 10 bytes.
    const lyingSmaller = buildZip([{ name: "bomb.txt", data: "A".repeat(2_000), declaredSize: 10 }])
    const smallerResult = readZip(lyingSmaller, smallLimits)
    expect(smallerResult.ok).toBe(false)
    if (!smallerResult.ok) expect(["not-zip", "too-large"]).toContain(smallerResult.problem)

    // Claims exact remaining budget (100) while actually inflating past it (2,000).
    const lyingAtBudget = buildZip([{ name: "bomb.txt", data: "A".repeat(2_000), declaredSize: 100 }])
    expect(readZip(lyingAtBudget, smallLimits)).toEqual({ ok: false, problem: "too-large" })

    // Claims 0 bytes while inflating to 1 byte.
    const lyingZero = buildZip([{ name: "one.txt", data: "A", declaredSize: 0 }])
    expect(readZip(lyingZero, smallLimits)).toEqual({ ok: false, problem: "not-zip" })

    // Claims larger than actual inflated size.
    const lyingLarger = buildZip([{ name: "short.txt", data: "hi", declaredSize: 50 }])
    expect(readZip(lyingLarger, smallLimits)).toEqual({ ok: false, problem: "not-zip" })
  })
})

describe("skill package inspection and frontmatter", () => {
  test("selects root or deeply nested single skill and keeps nested example SKILL.md inside outer skill", () => {
    const nested = readZip(
      buildZip([
        { name: "repo-main/README.md", data: "repo readme" },
        { name: "repo-main/skills/alpha/skill.md", data: skillDoc("alpha", "Outer skill.") },
        { name: "repo-main/skills/alpha/examples/demo/SKILL.md", data: skillDoc("demo", "Template.") },
        { name: "repo-main/skills/alpha/env.json", data: "MODEL=Opus\n" },
      ]),
    )
    expect(nested.ok).toBe(true)
    if (!nested.ok) return

    const pkg = prepareSkillPackage(nested.entries)
    expect(pkg.ok).toBe(true)
    if (!pkg.ok) return

    expect(pkg.id).toBe("alpha")
    expect(pkg.name).toBe("alpha")
    expect(pkg.variables).toEqual(["MODEL"])
    expect(pkg.files.map((file) => file.path)).toEqual(["SKILL.md", "examples/demo/SKILL.md", "env.json"])
  })

  test("rejects missing skill, multiple sibling skills, Windows-unwritable paths and bad env.json", () => {
    const empty = prepareSkillPackage([])
    expect(empty).toEqual({ ok: false, problem: "no-skill" })

    const many = readZip(
      buildZip([
        { name: "repo/foo/SKILL.md", data: skillDoc("foo") },
        { name: "repo/foo-bar/SKILL.md", data: skillDoc("foo-bar") },
      ]),
    )
    expect(many.ok && prepareSkillPackage(many.entries)).toEqual({ ok: false, problem: "many-skills" })

    const badPath = readZip(
      buildZip([
        { name: "SKILL.md", data: skillDoc("alpha") },
        { name: "notes/CON.txt", data: "x" },
      ]),
    )
    expect(badPath.ok && prepareSkillPackage(badPath.entries)).toEqual({ ok: false, problem: "unsafe" })

    const badChar = readZip(
      buildZip([
        { name: "SKILL.md", data: skillDoc("alpha") },
        { name: "notes/a:b.txt", data: "x" },
      ]),
    )
    expect(badChar.ok && prepareSkillPackage(badChar.entries)).toEqual({ ok: false, problem: "unsafe" })

    const badEnv = readZip(
      buildZip([
        { name: "SKILL.md", data: skillDoc("alpha") },
        { name: "env.json", data: "GOOD=1\nnot valid\n" },
      ]),
    )
    expect(badEnv.ok && prepareSkillPackage(badEnv.entries)).toEqual({ ok: false, problem: "env", line: 2 })

    const caseCollision = readZip(
      buildZip([
        { name: "SKILL.md", data: skillDoc("alpha") },
        { name: "env.json", data: "A=1\n" },
        { name: "ENV.json", data: "B=2\n" },
      ]),
    )
    expect(caseCollision.ok && prepareSkillPackage(caseCollision.entries)).toEqual({ ok: false, problem: "unsafe" })

    // One file on macOS, where a composed and a decomposed accent are the same name.
    const accentCollision = readZip(
      buildZip([
        { name: "SKILL.md", data: skillDoc("alpha") },
        { name: "caf\u00e9.txt", data: "1" },
        { name: "cafe\u0301.txt", data: "2" },
      ]),
    )
    expect(accentCollision.ok && prepareSkillPackage(accentCollision.entries)).toEqual({ ok: false, problem: "unsafe" })

    const dirCollision = readZip(
      buildZip([
        { name: "SKILL.md", data: skillDoc("alpha") },
        { name: "sub", data: "file" },
        { name: "sub/inside.txt", data: "nested" },
      ]),
    )
    expect(dirCollision.ok && prepareSkillPackage(dirCollision.entries)).toEqual({ ok: false, problem: "unsafe" })

    const missingDescription = readZip(buildZip([{ name: "SKILL.md", data: "---\nname: alpha\n---\nBody\n" }]))
    expect(missingDescription.ok && prepareSkillPackage(missingDescription.entries)).toEqual({
      ok: false,
      problem: "frontmatter",
    })
  })

  test("reads the name, and whether there is a description, as skills write them", () => {
    expect(
      parseFrontmatter(
        "\uFEFF---\r\nmetadata:\r\n  name: ignored\r\nname: '测试技能'\r\ndescription: >-\r\n  First line\r\n  second line.\r\n---\r\nBody",
      ),
    ).toEqual({ name: "测试技能", described: true })
    expect(parseFrontmatter('---\nname: "quoted"  # comment\ndescription: |\n\n  line 1\n---\n')).toEqual({
      name: "quoted",
      described: true,
    })
    expect(parseFrontmatter("---\ndescription:\n  On the next line\nname: plain # comment\n---")).toEqual({
      name: "plain",
      described: true,
    })

    for (const description of ["", "description:", 'description: ""', "description: |", "description: >-\nextra: 1"])
      expect(parseFrontmatter(`---\nname: a\n${description}\n---\n`)).toEqual({ name: "a", described: false })

    expect(parseFrontmatter("---\nmetadata:\n  name: nested\n---\n")).toEqual({ name: "", described: false })
    expect(parseFrontmatter("# No frontmatter\n")).toBeUndefined()
    expect(parseFrontmatter("---\nname: never closed\n")).toBeUndefined()
  })

  test("validates skill folder names including Chinese names and Windows/Python/Node exclusions", () => {
    expect(isValidSkillName("my-skill")).toBe(true)
    expect(isValidSkillName("石油分析-v2")).toBe(true)
    expect(isValidSkillName("a".repeat(100))).toBe(true)

    for (const bad of [
      "",
      "a".repeat(101),
      ".hidden",
      "trailing.",
      "trailing ",
      "a/b",
      "a\\b",
      "a:b",
      "a*b",
      "CON",
      "nul.txt",
      "COM1",
      "lpt9",
      "node_modules",
      "venv",
      "__pycache__",
    ])
      expect(isValidSkillName(bad)).toBe(false)
  })
})
