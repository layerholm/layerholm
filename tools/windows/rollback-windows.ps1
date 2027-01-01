# Layerholm (Windows setup): go back to the previous version (app.old).
# Start: the Start menu entry "Layerholm Vorige Fassung wiederherstellen", or
#   powershell -ExecutionPolicy Bypass -File "C:\Program Files\Layerholm\rollback-windows.ps1" [-Check] [-Yes]   (old name zurueck-windows.ps1: forwards here)
# The setup after a failed update: ... -Auto [-NoPrompt] (data step only: no swap; -NoPrompt = silent setup, never asks, no hang)
#
# A previous version since v2026.12.26 (the beta) reads the data as they are: only the program folders are swapped. The one data step is the database of
# the guest gateway (gateway\server.js --names-back-for). A version from before the beta is refused and nothing changes (lib\core\legacy\pre-beta.js).
#
# Exit codes: 0 done / nothing to do, 1 error or not possible, 2 not confirmed. Tests (tests/unit/windows-rollback.test.mjs) override the paths
# with the parameters below. -NoPrompt has nothing to ask any more; the setup still passes it.
param(
  [Alias('Programm')][string]$Program = $PSScriptRoot,   # install folder (contains app, app.old, runtime, layerholm-service.exe)
  [Alias('Daten')][string]$Data = '',                 # data folder; default: DATA_DIR from layerholm-service.xml
  [string]$Node = '',                  # default: runtime\node.exe
  [Alias('DienstExe')][string]$ServiceExe = '',             # default: layerholm-service.exe (layerholm-dienst.exe in an installation made before 22.12.2026)
  [Alias('PforteExe')][string]$GatewayExe = '',             # default: layerholm-gateway-service.exe (service LayerholmGateway)
  [Alias('Ja')][switch]$Yes,                         # no questions
  [Alias('Pruefen')][switch]$Check,                    # only check, change nothing
  [switch]$Auto,                       # called by the setup after a failed update (data step only, no swap)
  [Alias('KeineFrage')][switch]$NoPrompt,                 # silent setup
  [Alias('KeinGesundTest')][switch]$NoHealthTest
)
$ErrorActionPreference = 'Stop'
# Node writes UTF-8. A console with the German code page 850 shows its umlauts as garbage (seen on the Windows test VM, 17.12.2026), so a real console gets UTF-8.
# Not with redirected output (setup, tests): there the caller decides.
try { if (-not [Console]::IsOutputRedirected) { [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false) } } catch { }
# Old parameter names (before R32 E1c-a, e.g. -Programm) still work as aliases of the new ones. The call is noted in <data folder>\legacy-names.tsv
# ("Mehr › Status" › "Alte Namen") and the console says which name to use. Never an error.
$LegacyParams = @{ '-Programm' = '-Program'; '-Daten' = '-Data'; '-DienstExe' = '-ServiceExe'; '-PforteExe' = '-GatewayExe'; '-Ja' = '-Yes'; '-Pruefen' = '-Check'; '-KeineFrage' = '-NoPrompt'; '-KeinGesundTest' = '-NoHealthTest' }
$LegacyUsed = @([Environment]::GetCommandLineArgs() | Where-Object { $LegacyParams.ContainsKey($_) })
function Write-LegacyNotes([string]$dataDir) {
  foreach ($u in $LegacyUsed) {
    Write-Host "Hinweis: Der Schalter $u ist veraltet, bitte $($LegacyParams[$u]) verwenden (der alte Name gilt vorerst weiter)."
    try {
      if (-not $dataDir -or -not (Test-Path -LiteralPath $dataDir -PathType Container)) { continue }
      $f = Join-Path $dataDir 'legacy-names.tsv'
      $rows = @(); if (Test-Path -LiteralPath $f) { $rows = @(Get-Content -LiteralPath $f -Encoding UTF8) }
      $rows += "$([DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ'))`t$u`t$($LegacyParams[$u])"
      [IO.File]::WriteAllText($f, ((@($rows | Select-Object -Last 50) -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))
    } catch { }
  }
}
$AppDir = Join-Path $Program 'app'
$PreviousDir = Join-Path $Program 'app.old'   # where the version that is put aside goes
$OldDir = $PreviousDir                        # where the version to put back lies (see below)
$SwapDir = Join-Path $Program 'app.swap'
if (-not $Node) { $Node = Join-Path $Program 'runtime\node.exe' }
# Old file names (an installation made before the rename) come from the table legacy/aliases-p1.tsv (kind file, old, new).
function Get-OldFileName([string]$new) {
  $table = Join-Path $AppDir 'legacy\aliases-p1.tsv'
  if (-not (Test-Path -LiteralPath $table)) { return '' }
  foreach ($line in Get-Content -LiteralPath $table -Encoding UTF8) {
    $c = $line -split "`t"
    if ($c.Count -ge 3 -and $c[0] -eq 'file' -and $c[2] -eq $new) { return $c[1] }
  }
  return ''
}
# Folder names of older setups and scripts (table legacy/aliases-p1.tsv, kind dir-suffix): read, never written. A previous version that lies under
# the old name was put there by one of them after this setup's last run, so it is the newer one.
function Get-OldFolder([string]$suffix) {
  $table = Join-Path $AppDir 'legacy\aliases-p1.tsv'
  if (-not (Test-Path -LiteralPath $table)) { return '' }
  foreach ($line in Get-Content -LiteralPath $table -Encoding UTF8) {
    $c = $line -split "`t"
    if ($c.Count -ge 3 -and $c[0] -eq 'dir-suffix' -and $c[2] -eq $suffix) { return (Join-Path $Program ('app' + $c[1])) }
  }
  return ''
}
$before = Get-OldFolder '.old'
if ($before -and (Test-Path -LiteralPath (Join-Path $before 'server.js'))) { $OldDir = $before }
$swapBefore = Get-OldFolder '.swap'
if ($swapBefore -and (Test-Path -LiteralPath $swapBefore)) { $SwapDir = $swapBefore }   # the check below then names the leftover
if (-not $ServiceExe) {
  $ServiceExe = Join-Path $Program 'layerholm-service.exe'
  $oldName = Get-OldFileName 'layerholm-service.exe'
  if (-not (Test-Path -LiteralPath $ServiceExe) -and $oldName -and (Test-Path -LiteralPath (Join-Path $Program $oldName))) { $ServiceExe = Join-Path $Program $oldName }
}
if (-not $GatewayExe) { $GatewayExe = Join-Path $Program 'layerholm-gateway-service.exe' }
$ServiceXml = Join-Path $Program 'layerholm-service.xml'
$oldXmlName = Get-OldFileName 'layerholm-service.xml'
if (-not (Test-Path -LiteralPath $ServiceXml) -and $oldXmlName -and (Test-Path -LiteralPath (Join-Path $Program $oldXmlName))) { $ServiceXml = Join-Path $Program $oldXmlName }
$GatewayXml = Join-Path $Program 'layerholm-gateway-service.xml'

function Write-Line([string]$message, [string]$color = '') {
  if ($color) { Write-Host $message -ForegroundColor $color } else { Write-Host $message }
}

# Wait for Enter so a window opened from the Start menu does not vanish with the message. Not with -Ja, -Auto or without console.
function Wait-End {
  if ($Yes -or $Auto -or $Check -or -not [Environment]::UserInteractive) { return }
  try { Read-Host 'Enter zum Schließen' | Out-Null } catch { }
}
function Stop-With([int]$exitCode, [string]$message = '', [string]$color = 'Yellow') {
  if ($message) { Write-Line $message $color }
  Wait-End
  exit $exitCode
}

function Get-VersionText([string]$dir) {
  $f = Join-Path $dir 'VERSION'
  if (Test-Path -LiteralPath $f) { return (Get-Content -LiteralPath $f -TotalCount 1).Trim() }
  return 'ohne Versionsdatei'
}

# Value of <env name="..."> in a WinSW service file (XML-escaped characters resolved), or '' if missing
function Get-XmlEnv([string]$xmlFile, [string]$name) {
  if (-not (Test-Path -LiteralPath $xmlFile)) { return '' }
  $m = [regex]::Match([IO.File]::ReadAllText($xmlFile), '<env name="' + [regex]::Escape($name) + '" value="([^"]*)"')
  if (-not $m.Success) { return '' }
  return $m.Groups[1].Value.Replace('&lt;', '<').Replace('&gt;', '>').Replace('&quot;', '"').Replace('&apos;', "'").Replace('&amp;', '&')
}

function Move-Folder([string]$from, [string]$to) {
  for ($i = 0; $i -lt 10; $i++) {   # a service that was just stopped may hold the folder for a moment
    try { Rename-Item -LiteralPath $from -NewName (Split-Path $to -Leaf) -ErrorAction Stop; return $true } catch { Start-Sleep -Seconds 1 }
  }
  return $false
}

function Test-Healthy([int]$port) {
  $hits = 0
  for ($i = 0; $i -lt 40; $i++) {
    try {
      if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$port/health").StatusCode -eq 200) { $hits++; if ($hits -ge 2) { return $true }; Start-Sleep -Seconds 3; continue }
    } catch { }
    $hits = 0; Start-Sleep -Seconds 1
  }
  return $false
}

# The previous gateway may not know the schema of the database: the NEW code turns it back in place (gateway\server.js --names-back-for): one
# transaction, all data stays. The gateway service is stopped first. $true = done or nothing to do, $false = failed (the file is then unchanged).
$GatewayId = 'LayerholmGateway'
function Get-GatewayService { Get-Service -Name $GatewayId -ErrorAction SilentlyContinue }
function Test-GatewayRan { return (Test-Path -LiteralPath $GatewayExe) -and ((Get-GatewayService).Status -eq 'Running') }
function Stop-Gateway { if ((Test-Path -LiteralPath $GatewayExe) -and (Get-GatewayService)) { & $GatewayExe stop | Out-Null } }
function Get-GatewayDataDir {
  $v = Get-XmlEnv $GatewayXml 'GATEWAY_DATA_DIR'
  if ($v) { return $v }
  return (Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'Layerholm-Gateway')
}
function Invoke-GatewayBack {
  $new = Join-Path $AppDir 'gateway\server.js'
  $previous = Join-Path $OldDir 'gateway'
  if (-not (Test-Path -LiteralPath $new) -or -not (Test-Path -LiteralPath (Join-Path $previous 'server.js'))) { return $true }   # no gateway on one side
  if (-not (Select-String -LiteralPath $new -Pattern '--names-back-for' -SimpleMatch -Quiet)) { return $true }
  $dir = Get-GatewayDataDir
  if (-not (Test-Path -LiteralPath (Join-Path $dir 'gateway.db'))) { return $true }
  Stop-Gateway
  $env:GATEWAY_DATA_DIR = $dir
  & $Node --disable-warning=ExperimentalWarning $new --names-back-for $previous | Out-Host
  return ($LASTEXITCODE -eq 0)
}
# NAMES_VERSION 23 marks every version since the beta (lib\db\names-migration.js)
function Test-SinceBeta([string]$dir) {
  $f = Join-Path $dir 'lib\db\names-migration.js'
  if (-not (Test-Path -LiteralPath $f)) { return $false }
  $m = [regex]::Match([IO.File]::ReadAllText($f), 'NAMES_VERSION\s*=\s*(\d+)')
  return $m.Success -and ([int]$m.Groups[1].Value -ge 23)
}

function Test-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ---------- Start from the Start menu: ask for administrator rights, then run again ----------
if (-not $PSBoundParameters.ContainsKey('Program') -and -not $Auto -and -not (Test-Admin)) {
  $arg = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  if ($Yes) { $arg += '-Yes' }
  if ($Check) { $arg += '-Check' }
  $p = Start-Process "$([Environment]::SystemDirectory)\WindowsPowerShell\v1.0\powershell.exe" -Verb RunAs -Wait -PassThru -ArgumentList $arg
  exit $p.ExitCode
}

# ---------- what is there? ----------
if (-not (Test-Path -LiteralPath (Join-Path $OldDir 'server.js'))) {
  Stop-With 1 ("FEHLER: Es liegt keine vorige Fassung unter $OldDir (sie entsteht bei jedem Update durch das Setup). " +
    'Dann das alte Setup erneut ausführen.') 'Red'
}
if (-not $Data) { $Data = Get-XmlEnv $ServiceXml 'DATA_DIR' }
if (-not $Data) { Stop-With 1 "FEHLER: Den Datenordner kenne ich nicht (DATA_DIR in $ServiceXml fehlt). Es wurde nichts geändert." 'Red' }
Write-LegacyNotes $Data
if (-not (Test-SinceBeta $OldDir)) {
  Stop-With 1 "FEHLER: Die vorige Fassung unter $OldDir ist älter als der 26.12.2026. Sie liest die Daten nicht. Zurück geht es nur bis v2026.12.29. Es wurde nichts geändert." 'Red'
}

# ---------- setup after a failed update: the data step only ----------
if ($Auto) {
  if (-not (Invoke-GatewayBack)) { exit 1 }
  exit 0
}
if ($Check) { Write-Line 'Nur geprüft: für die Daten ist nichts zu tun, nichts geändert.'; exit 0 }

# ---------- ask ----------
Write-Line "Layerholm: neue Fassung ($(Get-VersionText $AppDir)) und vorige Fassung ($(Get-VersionText $OldDir)) tauschen." 'Cyan'
if (-not $Yes) {
  $answer = [string](Read-Host 'Auf die andere Fassung wechseln? (j/n)')
  if ($answer.Trim() -notmatch '^(j|ja|y|yes)$') { Stop-With 2 'Nichts geändert.' }
}

# ---------- stop, move the running version aside, swap ----------
# The gateway service of the folder now in place gets its rights and is started (registered again if it is missing).
function Start-Gateway {
  if (-not (Test-Path -LiteralPath (Join-Path $AppDir 'gateway\server.js'))) { return }
  if (-not (Get-GatewayService)) {
    if (-not ((Test-Path -LiteralPath $GatewayExe) -and (Test-Path -LiteralPath ([IO.Path]::ChangeExtension($GatewayExe, '.xml'))))) { return }
    & $GatewayExe install | Out-Null
    & sc.exe sidtype $GatewayId unrestricted | Out-Null
    & sc.exe config $GatewayId obj= "NT SERVICE\$GatewayId" | Out-Null
  }
  foreach ($p in @((Get-GatewayDataDir), (Join-Path $Program 'logs-gateway'))) {
    if (Test-Path -LiteralPath $p) { & icacls.exe $p /grant "NT SERVICE\$($GatewayId):(OI)(CI)M" | Out-Null }
  }
  & $GatewayExe start | Out-Null
}
$GatewayRan = Test-GatewayRan
if ($GatewayRan) { Stop-Gateway }
& $ServiceExe stop | Out-Null
function Start-Services([bool]$withGateway) {
  & $ServiceExe start | Out-Null
  if ($withGateway) { Start-Gateway }
}
if (Test-Path -LiteralPath $SwapDir) { Start-Services $GatewayRan; Stop-With 1 "FEHLER: $SwapDir liegt noch da (Rest eines früheren Versuchs). Lösche den Ordner und starte noch einmal. Nichts geändert." 'Red' }
if (-not (Invoke-GatewayBack)) {
  Start-Services $GatewayRan
  Stop-With 1 'FEHLER: Die Datenbank des Gast-Zugangs ließ sich nicht auf das alte Schema zurückstellen (Meldung oben). Es wurde nichts getauscht; die neue Fassung läuft weiter.' 'Red'
}
if (-not (Move-Folder $AppDir $SwapDir)) {
  Start-Services $GatewayRan
  Stop-With 1 "FEHLER: Der Ordner $AppDir lässt sich nicht umbenennen (ein Programm hält ihn offen). Es wurde nichts geändert." 'Red'
}
if (-not (Move-Folder $OldDir $AppDir)) {
  [void](Move-Folder $SwapDir $AppDir); Start-Services $GatewayRan
  Stop-With 1 "FEHLER: Die vorige Fassung ($OldDir) lässt sich nicht an ihren Platz stellen. Es wurde nichts getauscht." 'Red'
}
if ($OldDir -ne $PreviousDir -and (Test-Path -LiteralPath $PreviousDir)) { Remove-Item -LiteralPath $PreviousDir -Recurse -Force }   # stale: older than what was just put back
[void](Move-Folder $SwapDir $PreviousDir)
Start-Services $GatewayRan
Write-Line "Getauscht. Jetzt läuft Fassung $(Get-VersionText $AppDir); die andere liegt als app.old bereit (derselbe Aufruf geht wieder vor)."
if (-not $NoHealthTest) {
  $port = [int]($(if (Get-XmlEnv $ServiceXml 'PORT') { Get-XmlEnv $ServiceXml 'PORT' } else { '3000' }))
  if (Test-Healthy $port) { Write-Line "Layerholm läuft (http://localhost:$port)." 'Green' }
  else { Stop-With 1 "WARNUNG: Layerholm antwortet nach 40 Sekunden nicht. Die Meldungen des Dienstes stehen in $Program\logs. Mit demselben Aufruf stellst du die andere Fassung wieder her." 'Red' }
}
Wait-End
