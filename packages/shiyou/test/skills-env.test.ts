import { describe, expect, test } from "bun:test"
import { applyEnv, commandTargetsFolder, parseEnv } from "../src/skills/env"

describe("env.json parser", () => {
  test("parses KEY=VALUE lines with BOM, CRLF, comments, export, quotes and duplicates", () => {
    const parsed = parseEnv(
      [
        "\uFEFF# Comment line",
        "",
        "  # Indented comment",
        "MODEL=Opus",
        "  export   REASONING_EFFORT = HIGH  ",
        'QUOTED="  padded value  "',
        "SINGLE='hello world'",
        'NESTED=""kept""',
        "EMPTY=",
        'EMPTY_DQ=""',
        "EMPTY_SQ=''",
        "URL=https://example.com?a=1&b=2",
        "LITERAL_HASH=value # not a comment",
        'NO_ESCAPE="line1\\nline2"',
        "NO_INTERP=$MODEL",
        'MISMATCHED="unclosed',
        "export=as-key",
        "MODEL=Sonnet",
      ].join("\r\n"),
    )

    expect(parsed.line).toBeUndefined()
    expect(Object.fromEntries(parsed.variables)).toEqual({
      MODEL: "Sonnet",
      REASONING_EFFORT: "HIGH",
      QUOTED: "  padded value  ",
      SINGLE: "hello world",
      NESTED: '"kept"',
      EMPTY: "",
      EMPTY_DQ: "",
      EMPTY_SQ: "",
      URL: "https://example.com?a=1&b=2",
      LITERAL_HASH: "value # not a comment",
      NO_ESCAPE: "line1\\nline2",
      NO_INTERP: "$MODEL",
      MISMATCHED: '"unclosed',
      export: "as-key",
    })
  })

  test("records the first bad line while keeping valid lines", () => {
    const parsed = parseEnv("GOOD=1\nmissing-equals\n1BAD=2\nALSO_GOOD=3\nBAD-KEY=4\n=empty-key\n")

    expect(parsed.line).toBe(2)
    expect(Object.fromEntries(parsed.variables)).toEqual({ GOOD: "1", ALSO_GOOD: "3" })
  })

  test("parses legacy flat JSON objects and rejects nested values, bad keys and broken JSON", () => {
    const parsed = parseEnv('\uFEFF  {"MODEL": "Opus", "RETRIES": 3, "DEBUG": true, "EMPTY": null}\n')

    expect(parsed.line).toBeUndefined()
    expect(Object.fromEntries(parsed.variables)).toEqual({
      MODEL: "Opus",
      RETRIES: "3",
      DEBUG: "true",
      EMPTY: "",
    })

    expect(parseEnv("{}").line).toBeUndefined()
    expect(parseEnv('{"NESTED": {"a": 1}, "GOOD": "1"}')).toEqual({ variables: new Map(), line: 1 })
    expect(parseEnv('{"LIST": [1, 2]}')).toEqual({ variables: new Map(), line: 1 })
    expect(parseEnv('{"BAD-KEY": "1", "GOOD": "2"}')).toEqual({ variables: new Map(), line: 1 })
    expect(parseEnv("{broken")).toEqual({ variables: new Map(), line: 1 })
  })
})

describe("skill folder command matching", () => {
  const mac = { platform: "darwin" as const, home: "/Users/alice" }
  const macFolder = "/Users/alice/Library/Application Support/shiyou/skills/foo"

  test("matches working directory inside the skill folder and rejects siblings", () => {
    expect(commandTargetsFolder({ command: "python run.py", cwd: macFolder }, macFolder, mac)).toBe(true)
    expect(commandTargetsFolder({ command: "python run.py", cwd: `${macFolder}/scripts` }, macFolder, mac)).toBe(true)
    expect(commandTargetsFolder({ command: "python run.py", cwd: `${macFolder}/` }, macFolder, mac)).toBe(true)
    expect(commandTargetsFolder({ command: "python run.py", cwd: `${macFolder}-bar` }, macFolder, mac)).toBe(false)
    expect(commandTargetsFolder({ command: "python run.py", cwd: "/tmp" }, macFolder, mac)).toBe(false)
  })

  test("matches macOS quoted paths, backslash-escaped spaces and home shorthands", () => {
    const cases = [
      `python "${macFolder}/run.py"`,
      `python '${macFolder}/run.py'`,
      `cd "${macFolder}" && ./run.sh`,
      "python /Users/alice/Library/Application\\ Support/shiyou/skills/foo/run.py",
      "cd /Users/alice/Library/Application\\ Support/shiyou/skills/foo && ls",
      "python ~/Library/Application\\ Support/shiyou/skills/foo/run.py",
      'python ~/"Library/Application Support/shiyou/skills/foo/run.py"',
      'python "$HOME/Library/Application Support/shiyou/skills/foo/run.py"',
      'python "${HOME}/Library/Application Support/shiyou/skills/foo/run.py"',
      "python $HOME/Library/Application\\ Support/shiyou/skills/foo/run.py",
      "python ${HOME}/Library/Application\\ Support/shiyou/skills/foo/run.py",
      `SKILL_DIR="${macFolder}" ./run.sh`,
      `python -c "open('${macFolder}/data.txt')"`,
      "ls /Users/alice/Library/Application\\ Support/shiyou/skills/foo bar",
    ]

    for (const command of cases) expect(commandTargetsFolder({ command, cwd: "/tmp" }, macFolder, mac)).toBe(true)
  })

  test("does not match sibling folders or another case on POSIX", () => {
    const cases = [
      `python "${macFolder}-bar/run.py"`,
      "python ~/Library/Application\\ Support/shiyou/skills/foo-bar/run.py",
      "python ~/Library/Application\\ Support/shiyou/skills/foo_2/run.py",
      "python ~/Library/Application\\ Support/shiyou/skills/FOO/run.py",
      `ls "${macFolder}"bar`,
    ]

    for (const command of cases) expect(commandTargetsFolder({ command, cwd: "/tmp" }, macFolder, mac)).toBe(false)
  })

  test("matches Windows paths case-insensitively with slashes, Git Bash and profile variables", () => {
    const win = { platform: "win32" as const, home: "C:\\Users\\Alice Smith" }
    const winFolder = "C:\\Users\\Alice Smith\\AppData\\Roaming\\shiyou\\skills\\foo"

    const matching = [
      'python "C:\\Users\\Alice Smith\\AppData\\Roaming\\shiyou\\skills\\foo\\run.py"',
      'python "c:/users/alice smith/appdata/roaming/shiyou/skills/FOO/run.py"',
      'python "C:\\Users\\Alice Smith/AppData\\Roaming/shiyou/skills/foo"',
      'python "/c/Users/Alice Smith/AppData/Roaming/shiyou/skills/foo/run.py"',
      "python /c/Users/Alice\\ Smith/AppData/Roaming/shiyou/skills/foo/run.py",
      'python "%USERPROFILE%\\AppData\\Roaming\\shiyou\\skills\\foo\\run.py"',
      'python "%userprofile%/AppData/Roaming/shiyou/skills/foo/run.py"',
      'python "$env:USERPROFILE\\AppData\\Roaming\\shiyou\\skills\\foo\\run.py"',
      'python "${env:UserProfile}/AppData/Roaming/shiyou/skills/foo/run.py"',
      'python "$HOME/AppData/Roaming/shiyou/skills/foo/run.py"',
      'python "${HOME}\\AppData\\Roaming\\shiyou\\skills\\foo\\run.py"',
      "python ~/AppData/Roaming/shiyou/skills/foo/run.py",
    ]

    for (const command of matching)
      expect(commandTargetsFolder({ command, cwd: "C:\\work" }, winFolder, win)).toBe(true)

    expect(
      commandTargetsFolder(
        { command: "dir", cwd: "c:/users/alice smith/appdata/roaming/shiyou/skills/FOO/sub" },
        winFolder,
        win,
      ),
    ).toBe(true)
    expect(
      commandTargetsFolder(
        { command: "ls", cwd: "/c/Users/Alice Smith/AppData/Roaming/shiyou/skills/foo" },
        winFolder,
        win,
      ),
    ).toBe(true)

    const nonMatching = [
      'python "C:\\Users\\Alice Smith\\AppData\\Roaming\\shiyou\\skills\\foo-bar\\run.py"',
      'python "%USERPROFILE%\\AppData\\Roaming\\shiyou\\skills\\foo-bar\\run.py"',
    ]

    for (const command of nonMatching)
      expect(commandTargetsFolder({ command, cwd: "C:\\work" }, winFolder, win)).toBe(false)
  })
})

describe("environment application", () => {
  test("overrides inherited variables on POSIX and drops differently cased duplicates on Windows", () => {
    const posix: Record<string, string | undefined> = { MODEL: "old", model: "lower" }
    applyEnv(posix, new Map([["MODEL", "Opus"]]), "darwin")
    expect(posix).toEqual({ MODEL: "Opus", model: "lower" })

    const windows: Record<string, string | undefined> = { model: "old", Model: "older", KEEP: "yes" }
    applyEnv(windows, new Map([["MODEL", "Opus"]]), "win32")
    expect(windows).toEqual({ MODEL: "Opus", KEEP: "yes" })
    expect(Object.keys(windows)).toEqual(["KEEP", "MODEL"])
  })
})
