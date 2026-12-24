// The open source skills shiyou ships: where `script/skills.ts` takes each one from, and what it changes in them.

import path from "node:path"

/** Replaces every match of `find`, a global one if it is a pattern. Without `file`, in all the skill's Markdown files. */
export interface Edit {
  readonly why: string
  readonly file?: string
  readonly find: string | RegExp
  readonly replace: string | ((match: string, ...groups: string[]) => string)
}

export interface SkillCopy {
  /** The skill's folder in its project. Its name is the skill's ID. */
  readonly from: string
  readonly id?: string
  readonly exclude?: RegExp
  /** What `exclude` leaves out, for SOURCE.txt. */
  readonly left?: string
  /** Files made from the project's own, by name. */
  readonly add?: (project: string) => Promise<Record<string, string>>
  readonly edits?: readonly Edit[] | ((project: string) => Promise<readonly Edit[]>)
}

interface Project {
  readonly name: string
  readonly license: string
  /** License and notice files, copied into each skill's folder. */
  readonly licenses: readonly string[]
  /** Other files the copy reads. */
  readonly extra?: readonly string[]
  readonly skills: readonly SkillCopy[]
  /** For every skill of the project. */
  readonly edits?: readonly Edit[]
}

export type Source = Project &
  (
    | { readonly repo: string; readonly commit: string; readonly npm?: undefined }
    | { readonly npm: { readonly name: string; readonly version: string; readonly integrity: string } }
  )

const folders = (parent: string, names: string): SkillCopy[] =>
  names
    .trim()
    .split(/\s+/)
    .map((name) => ({ from: `${parent}/${name}` }))

// The Office skills were written for a sandbox where everything they use is installed.
const requirements = (packages: string, programs: string) => `## On this computer

Nothing this skill uses comes with shiyou. Check for what the task needs first. If something is missing, tell the user what it is for and offer to install it; install only after they agree.

- Python 3 and Node.js. On Windows the command is \`python\`, not \`python3\`.
- ${packages}
- Programs: ${programs}
- On Windows, \`winget install -e --id <ID>\` installs them: \`Python.Python.3.13\`, \`OpenJS.NodeJS.LTS\`, \`TheDocumentFoundation.LibreOffice\`, \`JohnMacFarlane.Pandoc\`, \`oschwartz10612.Poppler\`. Until the computer restarts, call a new program by its full path. The scripts here find LibreOffice in its usual folder.
- Install Node packages in a temporary folder, not in the user's project.
`

const ZIP = `- PowerShell has no \`zip\`, \`rm -f\` or \`ls -1\`. This makes \`out.docx\` from the folder \`unpacked\`, like the \`rm\` and \`zip\` commands below, for any Office file: \`python -c "import pathlib,sys,zipfile; r=pathlib.Path(sys.argv[1]); z=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED); [z.write(f,f.relative_to(r).as_posix()) for f in sorted(r.rglob('*')) if f.is_file()]; z.close()" unpacked out.docx\`
`

// The end of `accept_changes`. LibreOffice may not quit after it has saved, so a timeout alone says nothing.
const ACCEPTED = `    except subprocess.TimeoutExpired:
        result = None

    if result and result.returncode != 0:
        return None, f"Error: LibreOffice failed: {result.stderr}"

    if _has_tracked_changes(output_path):
        return None, f"Error: LibreOffice left tracked changes in {output_file}"

    return (
        None,
        f"Successfully accepted all tracked changes: {input_file} -> {output_file}",
    )


def _has_tracked_changes(path: Path) -> bool:
    with zipfile.ZipFile(path) as archive:
        return any(
            re.search(rb"<w:(ins|del|moveFrom|moveTo)[ />]", archive.read(name))
            for name in archive.namelist()
            if re.fullmatch(r"word/(document|(header|footer)\\d*|footnotes|endnotes)\\.xml", name)
        )`

const needs = (text: string): Edit => ({
  why: "say first what has to be installed, on Windows too",
  file: "SKILL.md",
  find: /^---\n[\s\S]*?\n---\n\n# [^\n]*\n\n/g,
  replace: (heading) => `${heading}${text}\n`,
})

const NOT_INSTALLED = "nothing is preinstalled"

const office = (text: string): Edit[] => [
  needs(text),
  {
    why: NOT_INSTALLED,
    file: "SKILL.md",
    find: /, preinstalled — install only if [^)]*?(?:\('[a-z]+'\)[^)]*)?\)/g,
    replace: ")",
  },
  {
    why: "find LibreOffice in its usual folder when it isn't on PATH",
    file: "scripts/office/soffice.py",
    find: "\ndef get_soffice_env() -> dict:\n",
    replace: `
def _add_soffice_to_path() -> None:
    if shutil.which("soffice"):
        return
    folders = [
        Path(os.environ[name]) / "LibreOffice" / "program"
        for name in ("ProgramFiles", "ProgramFiles(x86)")
        if os.environ.get(name)
    ] + [Path("/Applications/LibreOffice.app/Contents/MacOS")]
    for folder in folders:
        if shutil.which("soffice", path=str(folder)):
            os.environ["PATH"] = os.pathsep.join([os.environ.get("PATH", ""), str(folder)])
            return


_add_soffice_to_path()


def get_soffice_env() -> dict:
`,
  },
  {
    why: "Python on Windows has no AF_UNIX, and the shim is for Linux only",
    file: "scripts/office/soffice.py",
    find: "def _needs_shim() -> bool:\n",
    replace: 'def _needs_shim() -> bool:\n    if not hasattr(socket, "AF_UNIX"):\n        return False\n',
  },
]

/** Links to Google's fonts in a page of opencode-skill-creator. */
export const WEB_FONTS = / *<link [^>\n]*https:\/\/fonts\.[^\n]*\n/g

const loadOnRequest = (src: string, integrity: string) => `      if (typeof XLSX === "undefined") {
        const button = document.createElement("button");
        button.textContent = "Show preview (loads SheetJS from ${new URL(src).host})";
        button.onclick = () => {
          const script = document.createElement("script");
          script.src = "${src}";
          script.integrity = "${integrity}";
          script.crossOrigin = "anonymous";
          script.onload = () => {
            button.remove();
            renderXlsx(container, b64Data);
          };
          script.onerror = () => { button.textContent = "Could not load SheetJS"; };
          document.head.appendChild(script);
        };
        container.appendChild(button);
        return;
      }
`

async function packageLicense(name: string, file: string) {
  return Bun.file(path.join(path.dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir)), file)).text()
}

// How Superpowers' own OpenCode plugin maps the tools its skills name.
async function openCodeTools(project: string) {
  const plugin = await Bun.file(path.join(project, ".opencode/plugins/superpowers.js")).text()
  const mapping = /export const V2_MAPPING = `([\s\S]*?[^\\])`;/.exec(plugin)?.[1]

  if (!mapping) throw new Error("Superpowers' plugin has no V2_MAPPING")

  return { "references/opencode-tools.md": `# OpenCode tools\n\n${mapping.replaceAll("\\`", "`")}\n` }
}

interface Guide {
  readonly id: string
  readonly category: string
  readonly description: string
}

async function guides(project: string): Promise<Guide[]> {
  return Bun.file(path.join(project, "skills/modern-web-guidance/gen/guides.json")).json()
}

async function guideIndex(project: string) {
  const listed = (await guides(project)).toSorted(
    (a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id),
  )
  const missing: string[] = []

  for (const guide of listed)
    if (!(await Bun.file(path.join(project, "skills/modern-web-guidance", guidePath(guide))).exists()))
      missing.push(guidePath(guide))

  if (missing.length > 0) throw new Error(`Modern Web Guidance has no ${missing.join(", ")}`)

  return {
    "INDEX.md": [
      "# Guides",
      "",
      ...listed.map((guide) => `- \`${guidePath(guide)}\`: ${guide.description.replaceAll(/\s+/g, " ").trim()}`),
      "",
    ].join("\n"),
  }
}

async function guideNames(project: string) {
  const paths = new Map((await guides(project)).map((guide) => [guide.id, guidePath(guide)]))

  return (match: string, id: string) => {
    const file = paths.get(id)

    if (!file) throw new Error(`Modern Web Guidance has no guide for ${match}`)

    return `\`${file}\``
  }
}

const guidePath = (guide: Guide) => `guides/${guide.category}/${guide.id}.md`

const NO_VUE = "no Vue.js logo: its license (CC BY-NC-SA 4.0) doesn't allow commercial use"

const FIND_GUIDES = `### Step 1. Find the guides

The guides are in this skill's folder. \`INDEX.md\` lists them, one per line: the guide's file and what it covers. Search it with the grep tool, not by reading it whole:

- **Search for one web platform capability or UI pattern at a time**, by the names it may have in HTML, CSS or JS: \`dialog|modal|popover\`, \`table\`, \`date|time\`. Leave out framework and library names (\`React\`, \`Vue\`, \`Tailwind\`) and the app's own words. Ignore case.
- **Name implied UI primitives**: when the user's prompt gives an intent without the UI primitive (e.g. "confirm first", "delete with confirmation", "pick a date"), search for the component it implies (\`dialog\`, \`date\`).
- **Weak or empty results**: search once more with a synonym, then for a whole category, such as \`guides/forms/\`. The categories: \`accessibility\`, \`built-in-ai\`, \`css\`, \`forms\`, \`html\`, \`js\`, \`performance\`, \`privacy\`, \`pwa\`, \`security\`, \`ui-atoms\`, \`ui-behaviors\`, \`ui-components\`, \`user-experience\`, \`visual-design\`, \`wasm\`, \`webmcp\`.
- **Topic not covered**: if no description matches, proceed without reading unrelated guides.

### Step 2. Read the guides

Read each guide that matches in full, from this skill's folder: the specific use-case guides and any broader discipline guide (e.g., \`html\`, \`css\`, \`js\`, \`forms\`, \`accessibility\`, \`color\`, \`performance\`, \`security\`) that applies. Guides name each other by file, relative to this skill's folder.

`

export const SOURCES: readonly Source[] = [
  {
    name: "anthropic-office",
    repo: "anthropics/skills",
    commit: "719bc4d770751e89b8937629f83a2f87bcdef070",
    license: "Apache License 2.0",
    licenses: ["THIRD_PARTY_NOTICES.md"],
    skills: [
      {
        from: "skills/docx",
        edits: [
          ...office(
            requirements(
              "Node package `docx`; Python packages `defusedxml` and `lxml`.",
              "LibreOffice (converting and rendering), pandoc (reading), Poppler's `pdftoppm` (page images).",
            ) + ZIP,
          ),
          {
            why: NOT_INSTALLED,
            file: "SKILL.md",
            find: "`docx` is preinstalled — do not run `npm install` first; write the script and `require('docx')` directly. Only if that require fails: `npm install docx`.",
            replace:
              "Write the script and `require('docx')` directly. If that require fails, install `docx` as said above.",
          },
          {
            why: "after a timeout, look for tracked changes instead of reporting success",
            file: "scripts/accept_changes.py",
            find: /    except subprocess\.TimeoutExpired:\n[\s\S]*?\n\n\ndef _setup/g,
            replace: `${ACCEPTED}\n\n\ndef _setup`,
          },
          {
            why: "a LibreOffice profile folder and address that work on Windows",
            file: "scripts/accept_changes.py",
            find: 'LIBREOFFICE_PROFILE = "/tmp/libreoffice_docx_profile"\n',
            replace:
              'LIBREOFFICE_PROFILE = (Path(tempfile.gettempdir()) / "libreoffice_docx_profile").as_posix()\nPROFILE_URL = Path(LIBREOFFICE_PROFILE).as_uri()\n',
          },
          {
            why: "a LibreOffice profile folder and address that work on Windows",
            file: "scripts/accept_changes.py",
            find: 'f"-env:UserInstallation=file://{LIBREOFFICE_PROFILE}"',
            replace: 'f"-env:UserInstallation={PROFILE_URL}"',
          },
          {
            why: "a LibreOffice profile folder and address that work on Windows",
            file: "scripts/accept_changes.py",
            find: "import logging\nimport shutil\nimport subprocess\n",
            replace: "import logging\nimport re\nimport shutil\nimport subprocess\nimport tempfile\nimport zipfile\n",
          },
        ],
      },
      {
        from: "skills/pptx",
        edits: [
          ...office(
            requirements(
              "Node packages `pptxgenjs` and, for icons, `react-icons`, `react`, `react-dom` and `sharp`; Python packages `python-pptx`, `Pillow`, `defusedxml`, `lxml` and `markitdown[pptx]`.",
              "LibreOffice (rendering), Poppler's `pdftoppm` (slide images).",
            ) + ZIP,
          ),
          {
            why: NOT_INSTALLED,
            file: "SKILL.md",
            find: "`pptxgenjs` is preinstalled — do not run `npm install` first; write the script and `require('pptxgenjs')` directly. Only if that require fails: `npm install pptxgenjs`.",
            replace:
              "Write the script and `require('pptxgenjs')` directly. If that require fails, install `pptxgenjs` as said above.",
          },
          {
            why: NOT_INSTALLED,
            file: "SKILL.md",
            find: " (`react-icons`, `react`, `react-dom`, and `sharp` are preinstalled — `npm install react-icons react react-dom sharp` only if a require fails)",
            replace: " (install `react-icons`, `react`, `react-dom` and `sharp` as said above if a require fails)",
          },
        ],
      },
      {
        from: "skills/xlsx",
        edits: [
          ...office(
            requirements(
              "Python packages `openpyxl`, `pandas`, `defusedxml`, `lxml` and `markitdown[xlsx]`.",
              "LibreOffice (calculating formulas).",
            ),
          ),
          {
            why: NOT_INSTALLED,
            file: "SKILL.md",
            find: "`openpyxl`, `pandas`, and `markitdown` are preinstalled — do not run `pip install` first; write the script and import directly. Only if an import fails (or the `markitdown` command is missing): `pip install` the missing package.",
            replace:
              "Write the script and import `openpyxl` and `pandas` directly. If an import fails (or the `markitdown` command is missing), install the package as said above.",
          },
        ],
      },
      {
        from: "skills/pdf",
        edits: [
          needs(
            requirements(
              "Python packages, by task: `pypdf`, `pdfplumber`, `reportlab`, `pypdfium2`, `pdf2image`, `Pillow`, `pytesseract`.",
              "Poppler (`pdftotext`, `pdftoppm`), and `qpdf` or Tesseract only for the tasks that name them.",
            ),
          ),
        ],
      },
    ],
  },
  {
    name: "opencode-skill-creator",
    repo: "antongulin/opencode-skill-creator",
    commit: "dc732a488dca8bdb507cfcee79d5a8b9987fec8e",
    license: "Apache License 2.0",
    licenses: ["LICENSE"],
    extra: ["plugin"],
    skills: [
      {
        from: "opencode-skill-creator",
        add: async (project) => ({
          "templates/viewer.html": await Bun.file(path.join(project, "plugin/templates/viewer.html")).text(),
          // Both are in the plugin (`script/skill-creator.ts`).
          "LICENSE-zod": await packageLicense("zod", "LICENSE"),
          "LICENSE-jsonc-parser": await packageLicense("jsonc-parser", "LICENSE.md"),
        }),
        edits: [
          ...["templates/viewer.html", "templates/eval-review.html"].map((file) => ({
            why: "no fonts from Google",
            file,
            find: WEB_FONTS,
            replace: "",
          })),
          {
            why: "load the spreadsheet library from its site only when the user asks for a preview",
            file: "templates/viewer.html",
            find: / {2}<script src="([^"]+)" integrity="([^"]+)"[^\n]*\n([\s\S]*? {4}function renderXlsx\(container, b64Data\) \{\n)/g,
            replace: (_, src, integrity, page) => `${page}${loadOnRequest(src, integrity)}`,
          },
        ],
      },
    ],
  },
  {
    name: "modern-web-guidance",
    // The npm package has the guides' descriptions; the repository doesn't.
    npm: {
      name: "modern-web-guidance",
      version: "1.0.5",
      integrity: "sha512-/v3qjzCq5qJJT2WfILhMpBGwmkcYTYPW7RiXvdasHzjaAOZyhzdy7aVUb3/PxL43AcT8VJEIDnG1WE6YSyxqfQ==",
    },
    license: "Apache License 2.0",
    licenses: ["LICENSE"],
    skills: [
      {
        from: "skills/modern-web-guidance",
        exclude: /^(?!SKILL\.md$|guides\/)/,
        left: "the search command, which runs from npm and reports usage to Google, and the scan for legacy code.",
        add: guideIndex,
        edits: async (project) => [
          {
            why: "search and read the guides in this folder instead of running the npm package",
            file: "SKILL.md",
            find: /### Step 1\. Search Use Cases[\s\S]*?(?=### Step 3\.)/g,
            replace: FIND_GUIDES,
          },
          {
            why: "no legacy scan",
            file: "SKILL.md",
            find: /- Do not run `legacy-scan`[^\n]*\n|## Alternative flow: Modernize[\s\S]*?(?=## Guidelines)/g,
            replace: "",
          },
          {
            why: "no legacy scan",
            file: "SKILL.md",
            find: "Search and retrieve standardized",
            replace: "Find and read standardized",
          },
          {
            why: "name other guides by their file",
            find: /`npx -y modern-web-guidance@latest retrieve "([^"`]+)"`/g,
            replace: await guideNames(project),
          },
        ],
      },
      { from: "skills/chrome-extensions", exclude: /^skill-version\.txt$/ },
    ],
  },
  {
    name: "superpowers",
    repo: "obra/superpowers",
    commit: "522986dabe61efd8bee711a6ffe30df679cf6195",
    license: "MIT License",
    licenses: ["LICENSE"],
    extra: [".opencode/plugins/superpowers.js"],
    skills: [
      ...folders(
        "skills",
        `brainstorming diagnosing-superpowers dispatching-parallel-agents executing-plans
         finishing-a-development-branch receiving-code-review requesting-code-review subagent-driven-development
         systematic-debugging test-driven-development using-git-worktrees verification-before-completion
         writing-plans writing-skills`,
      ),
      {
        from: "skills/using-superpowers",
        add: openCodeTools,
        edits: [
          {
            why: "only the user starts it: it makes the agent look for a skill before every answer",
            file: "SKILL.md",
            find: "\n---\n\n<SUBAGENT-STOP>",
            replace: "\ndisable-model-invocation: true\n---\n\n<SUBAGENT-STOP>",
          },
          {
            why: "OpenCode's tools, from the project's own plugin",
            file: "SKILL.md",
            find: "- Claude Code: `references/claude-code-tools.md`\n",
            replace: "- OpenCode: `references/opencode-tools.md`\n- Claude Code: `references/claude-code-tools.md`\n",
          },
        ],
      },
    ],
    edits: [
      {
        why: "skills are called by their plain name in OpenCode",
        find: /superpowers:(?=[a-z])/g,
        replace: "",
      },
    ],
  },
  {
    name: "mattpocock-skills",
    repo: "mattpocock/skills",
    commit: "688f28b1fffc493a91d0d92f4a41ec1a8a853194",
    license: "MIT License",
    licenses: ["LICENSE"],
    skills: [
      ...folders(
        "skills/engineering",
        `ask-matt code-review codebase-design diagnosing-bugs domain-modeling grill-with-docs implement implement-spec
         improve-codebase-architecture pr prototype research retro setup-matt-pocock-skills tdd to-spec to-tickets
         triage wayfinder wizard`,
      ),
      ...folders(
        "skills/productivity",
        "grill-me grilling handoff teach to-questionnaire wait-what writing-for-agents",
      ),
    ],
  },
  {
    name: "impeccable",
    repo: "pbakaus/impeccable",
    commit: "a6ee310ec2cd7dd51334d47a111dd25fc38ecdef",
    license: "Apache License 2.0",
    licenses: ["LICENSE", "NOTICE.md"],
    skills: [
      {
        from: ".opencode/skills/impeccable",
        edits: [
          {
            why: "ask before the first run downloads the engine",
            file: "SKILL.md",
            find: "## Setup\n\n",
            replace:
              "## Setup\n\nThe engine behind `scripts/impeccable` doesn't come with shiyou: unless `~/.impeccable/bin` has it, the first command downloads it from GitHub (about 30 MB). Ask the user before that one. If they say no, go on as under **Launcher unavailable**.\n\n",
          },
        ],
      },
    ],
  },
  {
    name: "archify",
    repo: "tt-a1i/archify",
    commit: "bca5338f3ebe355b2c99fa9d6012dd661fe83450",
    license: "Apache License 2.0, with parts under MIT",
    licenses: ["LICENSE", "LICENSE-MIT", "NOTICE", "THIRD_PARTY_NOTICES.md"],
    skills: [
      {
        from: "archify",
        exclude: /^modules\/code-analysis\/test\//,
        left: "the code analysis tests.",
        edits: [
          {
            why: NO_VUE,
            file: "renderers/shared/generated-brand-marks.mjs",
            find: / {2}\{\n {4}"id": "vue",\n[\s\S]*?\n {2}\},?\n/g,
            replace: "",
          },
          {
            why: NO_VUE,
            file: "brand-marks/catalog.json",
            find: / *\{ "id": "vue",[^\n]*\n/g,
            replace: "",
          },
        ],
      },
      { from: "archify-pr" },
    ],
    edits: [
      {
        why: NO_VUE,
        file: "THIRD_PARTY_NOTICES.md",
        find: /\| Vue\.js \|[^\n]*\n/g,
        replace: "",
      },
    ],
  },
  {
    name: "security-audit",
    repo: "cloudflare/security-audit-skill",
    commit: "ff8913ca900023b4b50b7d0db54fb9c321d7d29f",
    license: "MIT License",
    licenses: ["LICENSE"],
    skills: [{ from: "skills/security-audit", exclude: /\.test\.(cjs|py)$/, left: "the scripts' tests." }],
  },
  {
    name: "mineru",
    repo: "opendatalab/MinerU",
    commit: "6ce7fe5cfc206092ffbec36634a947b68a9dc80c",
    license: "MinerU Open Source License (Apache License 2.0 with additional terms)",
    licenses: ["LICENSE.md"],
    skills: [
      {
        from: "skills/mineru",
        edits: [
          {
            why: "ask before installing",
            file: "SKILL.md",
            find: "If `mineru` is not installed, install it with the first available isolated CLI installer.",
            replace:
              "If `mineru` is not installed, ask the user whether to install it, and Python if it's missing too. Once they agree, install it with the first available isolated CLI installer.",
          },
        ],
      },
    ],
  },
]
