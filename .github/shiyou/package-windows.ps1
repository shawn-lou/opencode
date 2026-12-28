# shiyou: package-windows.ps1 -Version <version> -Cli <opencode.exe> -Assets <staged files> -Out <setup.exe>: builds shiyou for Windows x64
# with this fork's CLI in it and wraps it in OpenCode's own per-user setup, unsigned. Stamp the version first, from Git
# Bash: packages/desktop/apps/desktop/scripts/set-crate-version.sh packages/desktop <version>. (In PowerShell `bash` can
# be WSL's.) -Profile release-thin links in the memory a hosted runner has.
param(
    [Parameter(Mandatory)] [string] $Version,
    [Parameter(Mandatory)] [string] $Cli,
    [Parameter(Mandatory)] [string] $Assets,
    [Parameter(Mandatory)] [string] $Out,
    [ValidateSet('release', 'release-thin')] [string] $Profile = 'release-thin'
)
$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$desktop = Join-Path $root 'packages/desktop'
$work = Join-Path ([IO.Path]::GetTempPath()) ("shiyou-" + [guid]::NewGuid().ToString('N'))
$Cli = (Resolve-Path $Cli).Path
$Assets = (Resolve-Path $Assets).Path
New-Item -ItemType Directory -Force $work, (Split-Path -Parent $Out) | Out-Null

# The desktop starts the CLI beside it, so it must be this fork's: OpenCode's would not hand the user's folders back
# to terminals (see brand/README.md).
$reported = (& $Cli --version | Out-String).Trim()
if ($reported -ne "opencode v$Version") { throw "$Cli reports '$reported', expected 'opencode v$Version'" }

$env:OPENCODE_RUNE_VERSION = $Version
$env:OPENCODE_RUNE_BUILD_CHANNEL = 'stable'
$env:OPENCODE_RUNE_BUNDLE_CLI = '0'

$package = Join-Path $desktop 'apps/installer/scripts/package.ps1'
Push-Location $desktop
try {
    $stage = Join-Path $work 'stage'
    New-Item -ItemType Directory $stage | Out-Null
    Copy-Item $Cli (Join-Path $stage 'opencode-cli.exe')
    [IO.File]::WriteAllText((Join-Path $stage 'opencode-cli.version'), "$Version`n")
    # The skills that ship with shiyou, which the desktop looks for beside the CLI.
    Copy-Item (Join-Path $root 'packages/shiyou/skills') (Join-Path $stage 'skills') -Recurse

    foreach ($part in @('desktop','browser','office','tools')) {
        & "$env:SystemRoot\System32\tar.exe" -xf (Join-Path $Assets "$part.tar.zst") -C $stage
        if ($LASTEXITCODE) { throw "Unpacking $part failed" }
    }
    Copy-Item (Join-Path $PSScriptRoot 'intranet-policy.ps1') (Join-Path $stage 'runtime')
    Copy-Item (Join-Path $PSScriptRoot 'INTRANET.md') (Join-Path $stage 'runtime')
    python (Join-Path $PSScriptRoot 'verify-server.py') (Join-Path $stage 'opencode-cli.exe')
    if ($LASTEXITCODE) { throw 'Model and MCP validation failed' }
    & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'verify-windows.ps1') -Stage $stage
    if ($LASTEXITCODE) { throw 'Offline smoke checks failed' }
    # The archive package.ps1 makes when it bundles a CLI itself, which the setup embeds.
    $archive = Join-Path $work "shiyou-$Version-windows-x64.tar.zst"
    $entries = @(Get-ChildItem -LiteralPath $stage | Sort-Object Name | ForEach-Object Name)
    & "$env:SystemRoot\System32\tar.exe" --format paxr --zstd --options 'zstd:compression-level=12,zstd:threads=0' -cf $archive -C $stage -- @entries
    if ($LASTEXITCODE -ne 0) { throw "creating $archive failed" }
    # The setup installs what this archive holds, so one without all the skills stops here.
    $index = Get-Content -Raw (Join-Path $root 'packages/shiyou/skills/index.json') | ConvertFrom-Json
    $files = @(& "$env:SystemRoot\System32\tar.exe" -tf $archive)
    $packed = @($files | Where-Object { $_ -match '^skills/[^/]+/SKILL\.md$' }).Count
    if ($files -notcontains 'skills/index.json' -or $packed -ne @($index).Count) {
        throw "$archive holds $packed of the $(@($index).Count) skills"
    }
    Write-Host "::notice::The installer holds $packed bundled skills"
    & $package -Out $work -Arch x64 -Profile $Profile -Payload $archive
} finally {
    Pop-Location
}
Copy-Item (Join-Path $work "OpenCode-Rune-$Version-windows-x64-setup.exe") $Out -Force
