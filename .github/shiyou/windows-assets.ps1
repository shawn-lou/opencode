# Run from packages/desktop. Each part is built in its own job, with a short path
# for Python's wheels and the deeply nested Node dependencies on Windows.
param([Parameter(Mandatory)][ValidateSet('desktop','office','browser','tools')] [string]$Part)
$ErrorActionPreference = 'Stop'
$work = Join-Path $env:RUNNER_TEMP "shiyou-$Part"
$stage = Join-Path $work 'stage'
$env:OPENCODE_RUNE_VERSION = $env:VERSION
$env:OPENCODE_RUNE_BUILD_CHANNEL = 'stable'
$env:OPENCODE_RUNE_BUNDLE_CLI = '0'
switch ($Part) {
    'desktop' {
        & ./apps/installer/scripts/package.ps1 -Out $work -Arch x64 -Profile release-thin -StageOnly
    }
    'tools' {
        python ../../.github/shiyou/runtime/prepare.py $stage
        if ($LASTEXITCODE) { throw 'Document toolchain build failed' }
    }
    default {
        & "./apps/$Part-engine/scripts/package-windows.ps1" -Out $work -Arch x64 -StageOnly
        $stage = Join-Path $work 'stage-x64'
    }
}
$entries = @(Get-ChildItem -LiteralPath $stage -Force | Sort-Object Name | ForEach-Object Name)
& "$env:SystemRoot\System32\tar.exe" --format paxr --zstd --options 'zstd:compression-level=3' -cf "../../$Part.tar.zst" -C $stage -- @entries
if ($LASTEXITCODE) { throw "Packing $Part failed" }
