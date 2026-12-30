# Builds the Windows installer  Layerholm-Setup.exe
#
# Needs (not in the repository, get them once):
#   -Node   node.exe for Windows x64 (official archive from nodejs.org, node-v24.22.3-win-x64\node.exe; LICENSE next to it)
#   -WinSW  WinSW-x64.exe v2.12.0 (github.com/winsw/winsw, MIT): turns node.exe into a Windows service; LICENSE.txt next to it
# Both are accepted only with the SHA-256 written down below ($PinnedInputs). For a newer version change version and sum together
# and take the sum from the maker (nodejs.org: SHASUMS256.txt, line win-x64/node.exe; WinSW: release page).
#   -Iscc   ISCC.exe from Inno Setup 6 (jrsoftware.org)
# Usage (in the repository folder):
#   powershell -ExecutionPolicy Bypass -File tools\windows\build.ps1 -Node C:\…\node.exe -WinSW C:\…\WinSW-x64.exe -Iscc C:\…\ISCC.exe
# Result: Layerholm-Setup.exe in the repository folder (like layerholm.tar.gz from build-packages.mjs)
param(
  [Parameter(Mandatory)] [string]$Node,
  [Parameter(Mandatory)] [string]$WinSW,
  [Parameter(Mandatory)] [string]$Iscc,
  [string]$Out = ''
)
$ErrorActionPreference = 'Stop'

# Both programs end up in the setup and run as Windows services, so they are checked before they are used (or run) at all.
$PinnedInputs = @(
  @{ Name = 'node.exe 24.22.3'; Path = $Node; Sha256 = '86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6' },
  @{ Name = 'WinSW-x64.exe 2.12.0'; Path = $WinSW; Sha256 = '05b82d46ad331cc16bdc00de5c6332c1ef818df8ceefcd49c726553209b3a0da' }
)
foreach ($item in $PinnedInputs) {
  $actual = (Get-FileHash -LiteralPath $item.Path -Algorithm SHA256).Hash
  if ($actual -ne $item.Sha256) { throw "SHA-256 mismatch for $($item.Name): $($item.Path) has $($actual.ToLower()), expected $($item.Sha256)" }
}

$Root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$Src = Join-Path $Root 'layerholm'
if (-not $Out) { $Out = "$Root" }
$Stage = Join-Path $env:TEMP 'layerholm-windows-stage'
if (Test-Path $Stage) { Remove-Item -Recurse -Force $Stage }
New-Item -ItemType Directory -Force "$Stage\app", "$Stage\runtime" | Out-Null

# Version as in the Linux package (build-packages.mjs writes layerholm/VERSION)
$ver = if (Test-Path "$Src\VERSION") { (Get-Content "$Src\VERSION" -TotalCount 1).Trim() } else { 'Entwicklung' }
# Inno needs a version number made of digits: 2026-11-23 (abc1234) → 2026.11.23
$num = if ($ver -match '^(\d{4})-(\d{2})-(\d{2})') { "$($Matches[1]).$([int]$Matches[2]).$([int]$Matches[3])" } else { '0.0.0' }

# 1. App from the positive list (tools\package-contents.mjs, target "windows": the same list as for the Linux package and the
#    add-on; check run 7, A2-711): only the named files and folders, never *.db, *.db-wal/-shm, .env, __pycache__ in them.
#    Copying uses the supplied node.exe, so that list and filter are exactly the checked ones.
& $Node (Join-Path $Root 'tools\package-contents.mjs') copy windows "$Stage\app"
if ($LASTEXITCODE -ne 0) { throw "Package content could not be copied (error $LASTEXITCODE)" }

# 2. Runtime and service shell (the second copy of the shell is the service of the guest gateway, installed only with its setup task)
Copy-Item $Node "$Stage\runtime\node.exe"
Copy-Item $WinSW "$Stage\layerholm-service.exe"
Copy-Item $WinSW "$Stage\layerholm-gateway-service.exe"

# 3. Licenses of the supplied programs
$lic = @("Layerholm für Windows enthält neben Layerholm selbst:", '',
  "1) Node.js $((& $Node -p 'process.versions.node').Trim()) (node.exe) – https://nodejs.org", '')
$nl = Join-Path (Split-Path $Node) 'LICENSE'; if (Test-Path $nl) { $lic += Get-Content $nl -Encoding UTF8 } else { $lic += 'MIT License – siehe https://github.com/nodejs/node/blob/main/LICENSE' }
$lic += @('', '', '2) WinSW 2.12 (layerholm-service.exe) – https://github.com/winsw/winsw', '')
$wl = Join-Path (Split-Path $WinSW) 'LICENSE.txt'; if (Test-Path $wl) { $lic += Get-Content $wl -Encoding UTF8 } else { $lic += 'MIT License – siehe https://github.com/winsw/winsw/blob/v2/LICENSE.txt' }
Set-Content "$Stage\LICENSES-WINDOWS.txt" $lic -Encoding UTF8

# 4. Icon: ready-made layerholm.ico (logo 4a; 16 and 24 px as the small version, 32 to 256 px large mark) → layerholm.ico
Copy-Item (Join-Path $PSScriptRoot 'layerholm.ico') "$Stage\layerholm.ico" -Force

# 5. Build the setup
& $Iscc /Q "/DStage=$Stage" "/DAppVersion=$num" "/DVersionText=$ver" "/DOutDir=$Out" (Join-Path $PSScriptRoot 'layerholm.iss')
if ($LASTEXITCODE -ne 0) { throw "Inno Setup stopped with error $LASTEXITCODE" }
$f = Get-Item (Join-Path $Out 'Layerholm-Setup.exe')
"Layerholm-Setup.exe: Version $ver ($num), {0:N1} MB" -f ($f.Length / 1MB)
Remove-Item -Recurse -Force $Stage
