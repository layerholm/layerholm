# Builds the two setups that setup-check.ps1 needs from the current state of the repository:
#   <Out>\Layerholm-Setup.exe          the normal build
#   <Out>\broken\Layerholm-Setup.exe   the same, but the server ends just before it opens its port (for the rollback checks)
# Same prerequisites as build.ps1. The broken build works on a copy in %TEMP%. Without layerholm\VERSION
# (written by build-packages.mjs) both builds get one with the date of today for their duration: the setup compares versions, and the app
# offers only a version with a date as an update.
# Usage: powershell -ExecutionPolicy Bypass -File tools\windows\setup-check-build.ps1 -Node <node.exe> -WinSW <exe> -Iscc <ISCC.exe> -Out <folder>
param(
  [Parameter(Mandatory)] [string]$Node,
  [Parameter(Mandatory)] [string]$WinSW,
  [Parameter(Mandatory)] [string]$Iscc,
  [Parameter(Mandatory)] [string]$Out
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
New-Item -ItemType Directory -Force $Out, (Join-Path $Out 'broken') | Out-Null
$version = Join-Path $Root 'layerholm\VERSION'
$own = -not (Test-Path $version)
$copy = ''
if ($own) { Set-Content $version ((Get-Date -Format 'yyyy-MM-dd') + ' (setup-check)') -Encoding ASCII }
try {
  & (Join-Path $PSScriptRoot 'build.ps1') -Node $Node -WinSW $WinSW -Iscc $Iscc -Out $Out

  $copy = Join-Path $env:TEMP 'layerholm-setup-check-broken'
  if (Test-Path $copy) { Remove-Item -Recurse -Force $copy }
  # the whole working tree: the package also takes files from outside layerholm\ (tools\package-contents.mjs)
  & robocopy.exe $Root $copy /E /XD .git node_modules /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copy of the repository failed (robocopy $LASTEXITCODE)" }
  # end right before the port is opened: the database is already set up and updated, as with a version that fails late
  $start = "$copy\layerholm\lib\http\server-start.js"
  $text = [IO.File]::ReadAllText($start)
  $mark = 'openWithRetry(server, { port, host })'
  if (-not $text.Contains($mark)) { throw "Where the server starts has changed: $mark not found in lib\http\server-start.js" }
  [IO.File]::WriteAllText($start, $text.Replace($mark, "process.exit(1); // setup-check: broken on purpose`n  $mark"))
  & "$copy\tools\windows\build.ps1" -Node $Node -WinSW $WinSW -Iscc $Iscc -Out (Join-Path $Out 'broken')
} finally {
  if ($own) { Remove-Item $version }
  if ($copy) { Remove-Item -Recurse -Force $copy -ErrorAction SilentlyContinue }
}
