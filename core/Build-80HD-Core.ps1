<#
  Builds the 80HD core: VODKA (github.com/skuza-oss/vodka, GPL-3.0-or-later) at the version you have
  installed, with one change (80hd-panel.patch): when the 80HD launcher starts the game, the F9
  performance panel carries the 80HD name and logo. Everything else is VODKA's own code.

  The result is vodka-80hd.exe next to your vodka.exe. Your vodka.exe is not touched, so the VODKA
  launcher keeps working as before.

  Needs (the script checks and can install them with winget):
    - Git, Rust (rustup), Visual Studio Build Tools with C++ and the Windows SDK (which has dxc.exe)
  The first build downloads Rust's pinned toolchain and crates and takes a while (10-30 minutes).
#>
param(
    [string]$Vodka = (Join-Path $env:LOCALAPPDATA 'VODKA'),
    [string]$Work = (Join-Path $env:LOCALAPPDATA '80HD\core-build')
)
# Native tools (git, cargo) write progress to stderr; their exit codes are checked instead.
$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$patch = Join-Path $here '80hd-panel.patch'

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Done($code) { Say ''; Read-Host 'Press Enter to close'; exit $code }
function Ask($question) { (Read-Host "$question [Y/N]") -match '^[Yy]' }
function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    $cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
    if ((Test-Path $cargoBin) -and ($env:Path -notlike "*$cargoBin*")) { $env:Path = "$cargoBin;$env:Path" }
}

Say '80HD core build' 'Magenta'
Say "VODKA folder: $Vodka"
if (-not (Test-Path (Join-Path $Vodka 'vodka.exe'))) { Say "vodka.exe not found in $Vodka" 'Red'; Done 1 }
if (-not (Test-Path $patch)) { Say "Missing $patch" 'Red'; Done 1 }

# ---- which VODKA is installed
$changelog = Join-Path $Vodka 'CHANGELOG.md'
$version = $null
if (Test-Path $changelog) {
    $m = Select-String -Path $changelog -Pattern '^## (\d+\.\d+\.\d+[^\s]*) ' | Select-Object -First 1
    if ($m) { $version = $m.Matches[0].Groups[1].Value }
}
if (-not $version) { Say 'Could not read the VODKA version from CHANGELOG.md' 'Red'; Done 1 }
Say "Installed VODKA: $version"

# ---- prerequisites
Refresh-Path
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
function Find-VC { if (Test-Path $vswhere) { & $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -latest -property installationPath } }
function Find-Dxc {
    Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName 'x64\dxc.exe' } | Where-Object { Test-Path $_ } | Sort-Object | Select-Object -Last 1
}
$missing = @()
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { $missing += @{ name = 'Git'; id = 'Git.Git'; args = @() } }
if (-not (Get-Command rustup -ErrorAction SilentlyContinue)) { $missing += @{ name = 'Rust (rustup)'; id = 'Rustlang.Rustup'; args = @() } }
if (-not (Find-VC) -or -not (Find-Dxc)) {
    $missing += @{ name = 'Visual Studio 2022 Build Tools (C++ and Windows SDK)'; id = 'Microsoft.VisualStudio.2022.BuildTools';
                   args = @('--override', '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended') }
}
if ($missing.Count) {
    Say ''
    Say 'These are needed to build and are not installed:' 'Yellow'
    $missing | ForEach-Object { Say "  - $($_.name)" 'Yellow' }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Say 'Install them, then run this again.' 'Yellow'; Done 1 }
    if (-not (Ask 'Install them now with winget? (Windows may ask for administrator approval)')) { Done 1 }
    foreach ($p in $missing) {
        Say "Installing $($p.name)..." 'Cyan'
        & winget install --id $p.id -e --accept-package-agreements --accept-source-agreements @($p.args)
    }
    Refresh-Path
    if (-not (Get-Command git -ErrorAction SilentlyContinue) -or -not (Get-Command rustup -ErrorAction SilentlyContinue) -or -not (Find-VC) -or -not (Find-Dxc)) {
        Say 'Something is still missing. Restart your PC (or open a new window) and run this again.' 'Yellow'; Done 1
    }
}
$dxc = Find-Dxc
Say "dxc: $dxc"

# ---- source for exactly the installed version
$src = Join-Path $Work "vodka-$version"
New-Item -ItemType Directory -Force -Path $Work | Out-Null
if (-not (Test-Path (Join-Path $src '.git'))) {
    Say "Downloading VODKA $version source from GitHub..." 'Cyan'
    & git clone --depth 1 --branch "v$version" https://github.com/skuza-oss/vodka $src
    if ($LASTEXITCODE) { Say "Could not download tag v$version." 'Red'; Done 1 }
} else {
    Say 'Using the source downloaded earlier.'
}
Push-Location $src
try {
    & git apply --reverse --check $patch 2>$null
    if ($LASTEXITCODE -eq 0) {
        Say '80HD panel change already applied.'
    } else {
        & git apply --check $patch
        if ($LASTEXITCODE) { Say "The 80HD change does not fit VODKA $version. Update 80HD to a version made for it." 'Red'; Done 1 }
        & git apply $patch
        Say '80HD panel change applied.' 'Green'
    }

    # ---- build vodka.exe the way VODKA's release script does (fat LTO, one codegen unit, x86-64-v3)
    $env:DXC = $dxc
    $env:RUSTFLAGS = '-C target-cpu=x86-64-v3'
    $env:CARGO_PROFILE_RELEASE_LTO = 'fat'
    $env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '1'
    $env:VODKA_BUILD_ID = "v$version-80hd"
    Say ''
    Say 'Building (this takes a while the first time)...' 'Cyan'
    & cargo build --release --locked -p larp
    if ($LASTEXITCODE) { Say 'The build failed. The lines above say why.' 'Red'; Done 1 }
} finally { Pop-Location }

# ---- install next to vodka.exe
$built = Join-Path $src 'target\release\vodka.exe'
$dest = Join-Path $Vodka 'vodka-80hd.exe'
if (Get-Process -Name 'vodka-80hd' -ErrorAction SilentlyContinue) { Say 'Close the game first (vodka-80hd.exe is running), then run this again.' 'Yellow'; Done 1 }
if (-not (Test-Path $built)) { Say "Build output missing: $built" 'Red'; Done 1 }
try {
    Copy-Item $built "$dest.new" -Force -ErrorAction Stop
    Move-Item "$dest.new" $dest -Force -ErrorAction Stop
} catch { Say "Could not write $dest : $($_.Exception.Message)" 'Red'; Done 1 }
$info = [ordered]@{ vodka = $version; buildId = "v$version-80hd"; patch = '80hd-panel'; built = (Get-Date).ToString('s'); source = "https://github.com/skuza-oss/vodka/tree/v$version" }
$info | ConvertTo-Json | Set-Content -Encoding UTF8 -ErrorAction Stop (Join-Path $Vodka 'vodka-80hd.json')
Copy-Item $patch (Join-Path $Vodka 'vodka-80hd.patch') -Force
Say ''
Say "Done: $dest" 'Green'
Say 'The 80HD launcher uses it from now on. Press F9 in game for the 80HD panel.' 'Green'
Done 0
