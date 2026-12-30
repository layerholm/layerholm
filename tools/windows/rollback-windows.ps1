# Layerholm (Windows setup): go back to the previous version (app.old).
# Start: the Start menu entry "Layerholm Vorige Fassung wiederherstellen", or
#   powershell -ExecutionPolicy Bypass -File "C:\Program Files\Layerholm\rollback-windows.ps1" [-Check] [-Yes]   (old name zurueck-windows.ps1: forwards here)
# The setup after a failed update: ... -Auto [-NoPrompt] (data step only: no swap; -NoPrompt = silent setup, never asks, no hang)
#
# Why this exists: a previous version without lib\db\names-migration.js only knows the old German names. Run on the migrated database it
# switches the backup encryption off silently and loses gateway guests. So, like install.sh --rollback, the swap is preceded by
# lib\db\names-rollback.js (--check shows the warning with the date, --yes restores the copy made before the update). If that fails
# (no copy, password for an encrypted copy missing) nothing is swapped and the new version keeps running.
#
# Exit codes: 0 done / nothing to do, 1 error or not possible, 2 not confirmed, 4 no copy from before the update, 5 password missing,
# 20 (only with -Auto) data restored. Tests (tests/unit/windows-rollback.test.mjs) override the paths with the parameters below.
param(
  [Alias('Programm')][string]$Program = $PSScriptRoot,   # install folder (contains app, app.old, runtime, layerholm-service.exe)
  [Alias('Daten')][string]$Data = '',                 # data folder; default: DATA_DIR from layerholm-service.xml
  [string]$Node = '',                  # default: runtime\node.exe
  [Alias('DienstExe')][string]$ServiceExe = '',             # default: layerholm-service.exe (layerholm-dienst.exe in an installation made before 22.12.2026)
  [Alias('PforteExe')][string]$GatewayExe = '',             # default: layerholm-gateway-service.exe (service LayerholmGateway)
  [Alias('PforteExeAlt')][string]$GatewayExeOld = '',          # default: layerholm-pforte-dienst.exe (service LayerholmPforte, the name before R32 E1a)
  [Alias('Ja')][switch]$Yes,                         # no questions
  [Alias('Pruefen')][switch]$Check,                    # only show the warning
  [switch]$Auto,                       # called by the setup after a failed update
  [Alias('KeineFrage')][switch]$NoPrompt,                 # with -Auto: never ask for the password (silent setup); a missing password ends with exit 5
  [Alias('KeinGesundTest')][switch]$NoHealthTest
)
$ErrorActionPreference = 'Stop'
# The tool (node) writes UTF-8. A console with the German code page 850 shows its umlauts as garbage (seen on the Windows test VM, 17.12.2026), so a real console gets UTF-8.
# Not with redirected output (setup, tests): there the caller decides.
try { if (-not [Console]::IsOutputRedirected) { [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false) } } catch { }
# Old parameter names (before R32 E1c-a, e.g. -Programm) still work as aliases of the new ones. The call is noted in <data folder>\legacy-names.tsv
# ("Mehr › Status" › "Alte Namen") and the console says which name to use. Never an error.
$LegacyParams = @{ '-Programm' = '-Program'; '-Daten' = '-Data'; '-DienstExe' = '-ServiceExe'; '-PforteExe' = '-GatewayExe'; '-PforteExeAlt' = '-GatewayExeOld'; '-Ja' = '-Yes'; '-Pruefen' = '-Check'; '-KeineFrage' = '-NoPrompt'; '-KeinGesundTest' = '-NoHealthTest' }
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
if (-not $GatewayExeOld) { $GatewayExeOld = Join-Path $Program 'layerholm-pforte-dienst.exe' }
$ServiceXml = Join-Path $Program 'layerholm-service.xml'
$oldXmlName = Get-OldFileName 'layerholm-service.xml'
if (-not (Test-Path -LiteralPath $ServiceXml) -and $oldXmlName -and (Test-Path -LiteralPath (Join-Path $Program $oldXmlName))) { $ServiceXml = Join-Path $Program $oldXmlName }
$GatewayXml = Join-Path $Program 'layerholm-gateway-service.xml'
$GatewayXmlOld = Join-Path $Program 'layerholm-pforte-dienst.xml'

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

# The previous version reads the old variable names: write them back in a service file (counterpart of env_file_back in install.sh).
# The value stays; a name that already exists in the old spelling is left alone; one copy "<file>.before-rollback" is made first.
function Convert-EnvBack([string]$xmlFile, [string]$tsv) {
  if (-not (Test-Path -LiteralPath $xmlFile) -or -not (Test-Path -LiteralPath $tsv)) { return }
  $message = [IO.File]::ReadAllText($xmlFile); $updated = $message; $changed = $false
  foreach ($line in Get-Content -LiteralPath $tsv -Encoding UTF8) {
    if (-not $line.Trim() -or $line.StartsWith('#')) { continue }
    $p = $line -split "`t"
    if ($p.Count -lt 2) { continue }
    $old = $p[0]; $new = $p[1]
    if ($updated -notmatch ('<env name="' + [regex]::Escape($new) + '"') -or $updated -match ('<env name="' + [regex]::Escape($old) + '"')) { continue }
    $updated = $updated.Replace('<env name="' + $new + '"', '<env name="' + $old + '"')
    Write-Line "  Hinweis: In $(Split-Path $xmlFile -Leaf) heißt $new wieder $old (Wert unverändert)."; $changed = $true
  }
  if (-not $changed) { return }
  if (-not (Test-Path -LiteralPath "$xmlFile.before-rollback")) { Copy-Item -LiteralPath $xmlFile -Destination "$xmlFile.before-rollback" }
  [IO.File]::WriteAllText($xmlFile, $updated, (New-Object Text.UTF8Encoding($true)))   # WinSW reads UTF-8 with BOM, like the setup writes it
}

# names-rollback.js; mode: --check | --yes | --auto. Output and the password prompt go straight to the console; the exit code is in $ToolRc.
# A tool of an older version (the one in app.old after a way back) knows only the German switches --vorige, --pruefen and --ja (until R32 E1c-b): it is read first and gets those.
function Invoke-Tool([string]$Tool, [string]$mode) {
  $extra = @(); if ($NoPrompt) { $extra += '--no-prompt' }
  $previousFlag = '--previous'
  if (-not (Select-String -LiteralPath $Tool -Pattern '--previous' -SimpleMatch -Quiet)) {
    $previousFlag = '--vorige'
    if ($mode -eq '--check') { $mode = '--pruefen' } elseif ($mode -eq '--yes') { $mode = '--ja' }
  }
  if ($mode -notin '--check', '--pruefen') { $extra += '--no-warning' }   # the warning was shown by --check just before (bt12d3-6)   # explicit: a hidden console reports isTTY too, the tool must not guess
  & $Node --disable-warning=ExperimentalWarning $Tool --data $Data $previousFlag $OldDir $mode @extra
  $script:ToolRc = $LASTEXITCODE   # no return value: the output of the tool must reach the console, not the caller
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

# R32 E1b3: the previous gateway may not know the new database (schema 6). The NEW code turns it back in place (gateway\server.js --names-back-for): one
# transaction, all data stays. The gateway service is stopped first. $true = done or nothing to do, $false = failed (the file is then unchanged).
$GatewayServices = @(
  @{ Folder = 'gateway'; Exe = $GatewayExe; Id = 'LayerholmGateway' },
  @{ Folder = 'pforte'; Exe = $GatewayExeOld; Id = 'LayerholmPforte' }
)
function Get-GatewayService([string]$id) { Get-Service -Name $id -ErrorAction SilentlyContinue }
function Test-GatewayRan { foreach ($d in $GatewayServices) { if ((Test-Path -LiteralPath $d.Exe) -and ((Get-GatewayService $d.Id).Status -eq 'Running')) { return $true } }; return $false }
function Stop-Gateway { foreach ($d in $GatewayServices) { if ((Test-Path -LiteralPath $d.Exe) -and (Get-GatewayService $d.Id)) { & $d.Exe stop | Out-Null } } }
function Get-GatewayDataDir {
  foreach ($pair in @(@($GatewayXml, 'GATEWAY_DATA_DIR'), @($GatewayXmlOld, 'GATEWAY_DATA_DIR'), @($GatewayXmlOld, 'PFORTE_DATA_DIR'))) {
    $v = Get-XmlEnv $pair[0] $pair[1]; if ($v) { return $v }
  }
  $common = [Environment]::GetFolderPath('CommonApplicationData')
  $now = Join-Path $common 'Layerholm-Gateway'
  if (-not (Test-Path -LiteralPath $now) -and (Test-Path -LiteralPath (Join-Path $common 'Layerholm-Pforte'))) { return (Join-Path $common 'Layerholm-Pforte') }   # before 16.12.2026 (E2-Rest)
  return $now
}
# E2-Rest: the data folder of the gateway was called "Layerholm-Pforte" until 16.12.2026, now Layerholm-Gateway. The service file of the version now in place
# says which name it reads (GATEWAY_DATA_DIR, or PFORTE_DATA_DIR in the file of the oldest versions); the folder gets that name (rename, owner and rights stay).
# Both there: nothing is mixed, the name in the file counts. NOT TESTED ON REAL WINDOWS SERVICES: only against dummy folders.
function Sync-GatewayDir {
  $d = $GatewayServices | Where-Object { Test-Path -LiteralPath (Join-Path $AppDir "$($_.Folder)\server.js") } | Select-Object -First 1
  if (-not $d) { return }
  $xml = [IO.Path]::ChangeExtension($d.Exe, '.xml')
  $want = Get-XmlEnv $xml 'GATEWAY_DATA_DIR'; if (-not $want) { $want = Get-XmlEnv $xml 'PFORTE_DATA_DIR' }
  if (-not $want -or (Test-Path -LiteralPath $want)) { return }
  $names = @('Layerholm-Gateway', 'Layerholm-Pforte'); $leaf = Split-Path $want -Leaf
  if ($leaf -notin $names) { return }
  $other = Join-Path (Split-Path $want -Parent) ($names | Where-Object { $_ -ne $leaf })
  if (-not (Test-Path -LiteralPath $other)) { return }
  if (Move-Folder $other $want) { Write-Line "Gast-Zugang: Datenordner heißt jetzt $(Split-Path $want -Leaf) (so liest ihn die Fassung, die jetzt läuft)." }
  else { Write-Line "WARNUNG: Der Datenordner $other lässt sich nicht in $(Split-Path $want -Leaf) umbenennen; der Gast-Zugang findet seine Daten sonst nicht. Benenne ihn von Hand um." 'Yellow' }
}
function Invoke-GatewayBack {
  $gateway = Join-Path $AppDir 'gateway'
  if (-not (Test-Path -LiteralPath (Join-Path $gateway 'legacy\db-names.js'))) { return $true }   # the program in place has no way back (and changed nothing)
  $previous = @('gateway', 'pforte') | ForEach-Object { Join-Path $OldDir $_ } | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'server.js') } | Select-Object -First 1
  if (-not $previous) { return $true }   # the previous version has no gateway
  $dir = Get-GatewayDataDir
  if (-not (Test-Path -LiteralPath (Join-Path $dir 'gateway.db'))) { return $true }
  Stop-Gateway
  $env:GATEWAY_DATA_DIR = $dir
  & $Node --disable-warning=ExperimentalWarning (Join-Path $gateway 'server.js') --names-back-for $previous | Out-Host
  return ($LASTEXITCODE -eq 0)
}
# names-rollback.js --values-back: the previous version knows the table names but not the English values; they are turned back in place (lossless).
function Invoke-ValuesBack([string]$Tool, [string[]]$more = @()) {
  $extra = @(); if ($NoPrompt) { $extra += '--no-prompt' }
  & $Node --disable-warning=ExperimentalWarning $Tool --data $Data --previous $OldDir --values-back @more @extra
  $script:ToolRc = $LASTEXITCODE
}

function Test-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ---------- Start from the Start menu: ask for administrator rights, then run again ----------
if (-not $PSBoundParameters.ContainsKey('Program') -and -not $Auto -and -not (Test-Admin)) {
  $arg = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  if ($Yes) { $arg += '-Yes' }
  if ($Check) { $arg += '-Check' }
  $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -ArgumentList $arg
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
$Tool = Join-Path $AppDir 'lib\db\names-rollback.js'
$OldNames = -not (Test-Path -LiteralPath (Join-Path $OldDir 'lib\db\names-migration.js'))   # same rule as names-rollback.js
$DataBack = $false
if ($OldNames -and (Test-Path -LiteralPath $Tool)) {
  Invoke-Tool $Tool '--check'; $rc = $script:ToolRc
  if ($rc -eq 0) { $DataBack = $true }
  elseif ($rc -ne 3) { Stop-With $(if ($rc -in 4, 5) { $rc } else { 1 }) 'Es wurde nichts geändert.' }
}

# ---------- setup after a failed update: the data step only ----------
if ($Auto) {
  if (-not (Invoke-GatewayBack)) { exit 1 }
  if (-not $DataBack) {
    if (Test-Path -LiteralPath $Tool) { Invoke-ValuesBack $Tool; if ($script:ToolRc -ne 0) { exit $script:ToolRc } }
    exit 0
  }
  Invoke-Tool $Tool '--auto'; $rc = $script:ToolRc
  if ($rc -ne 0) { exit $rc }
  Convert-EnvBack $ServiceXml (Join-Path $AppDir 'shared\legacy-env.tsv')
  Convert-EnvBack $GatewayXml (Join-Path $AppDir 'shared\legacy-env.tsv')
  Convert-EnvBack $GatewayXmlOld (Join-Path $AppDir 'shared\legacy-env.tsv')
  exit 20
}
if ($Check) {
  if (Test-Path -LiteralPath $Tool) { Invoke-ValuesBack $Tool @('--check') }
  Write-Line $(if ($DataBack) { 'Nur geprüft, nichts geändert.' } else { 'Nur geprüft: kein Zurückspielen der Daten nötig.' }); exit 0
}

# ---------- ask ----------
Write-Line "Layerholm: neue Fassung ($(Get-VersionText $AppDir)) und vorige Fassung ($(Get-VersionText $OldDir)) tauschen." 'Cyan'
if (-not $Yes) {
  $answer = [string]$(if ($DataBack) { Read-Host 'Mit dem alten Datenstand zurückgehen? Tippe JA zum Bestätigen, alles andere bricht ab' } else { Read-Host 'Auf die andere Fassung wechseln? (j/n)' })
  $ok = if ($DataBack) { $answer.Trim() -ieq 'ja' } else { $answer.Trim() -match '^(j|ja|y|yes)$' }
  if (-not $ok) { Stop-With 2 'Nichts geändert.' }
}

# ---------- stop, move the running version aside, restore data, swap ----------
# R32 E1a: the gateway service has a new name. gateway\ in the program folder = service LayerholmGateway, pforte\ (versions before) = LayerholmPforte.
# After the swap the service that belongs to the folder now in place is started; if only the other name is registered, it is replaced first.
function Start-Gateway {
  $d = $GatewayServices | Where-Object { Test-Path -LiteralPath (Join-Path $AppDir "$($_.Folder)\server.js") } | Select-Object -First 1
  if (-not $d) { return }
  foreach ($o in $GatewayServices) { if (($o.Id -ne $d.Id) -and (Test-Path -LiteralPath $o.Exe) -and (Get-GatewayService $o.Id)) { & $o.Exe stop | Out-Null; & $o.Exe uninstall | Out-Null } }
  if (-not (Get-GatewayService $d.Id)) {
    if (-not ((Test-Path -LiteralPath $d.Exe) -and (Test-Path -LiteralPath ([IO.Path]::ChangeExtension($d.Exe, '.xml'))))) { return }
    & $d.Exe install | Out-Null
    & sc.exe sidtype $d.Id unrestricted | Out-Null
    & sc.exe config $d.Id obj= "NT SERVICE\$($d.Id)" | Out-Null
  }
  # The rights go to the folder the service in place reads (its own service file; Sync-GatewayDir has just renamed the folder). Not to the folder
  # of the service file of the version that ran before: after a way back to a version with "pforte\" that name no longer exists, and the old
  # service (another virtual account) found its folder unreadable ("key file missing"; real Windows, mwin case 2b).
  $xml = [IO.Path]::ChangeExtension($d.Exe, '.xml')
  $own = Get-XmlEnv $xml 'GATEWAY_DATA_DIR'
  if (-not $own) { $own = Get-XmlEnv $xml 'PFORTE_DATA_DIR' }
  if (-not $own) { $own = Get-GatewayDataDir }
  foreach ($p in @($own, (Join-Path $Program 'logs-pforte'), (Join-Path $Program 'logs-gateway'))) {
    if (Test-Path -LiteralPath $p) { & icacls.exe $p /grant "NT SERVICE\$($d.Id):(OI)(CI)M" | Out-Null }
  }
  & $d.Exe start | Out-Null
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
if ($DataBack) {
  Invoke-Tool (Join-Path $SwapDir 'lib\db\names-rollback.js') '--yes'; $rc = $script:ToolRc
  if ($rc -ne 0) {
    [void](Move-Folder $SwapDir $AppDir); Start-Services $GatewayRan
    Stop-With $(if ($rc -in 4, 5) { $rc } else { 1 }) ('FEHLER: Der alte Datenstand ließ sich nicht zurückspielen (Meldung oben, meist fehlt das Passwort der Sicherungen). ' +
      'Es wurde nichts getauscht; die neue Fassung läuft weiter.') 'Red'
  }
}
if (-not $DataBack -and (Test-Path -LiteralPath (Join-Path $SwapDir 'lib\db\names-rollback.js'))) {
  Invoke-ValuesBack (Join-Path $SwapDir 'lib\db\names-rollback.js'); $rc = $script:ToolRc
  if ($rc -ne 0) {
    [void](Move-Folder $SwapDir $AppDir); Start-Services $GatewayRan
    Stop-With 1 'FEHLER: Die gespeicherten Werte der Datenbank ließen sich nicht zurücksetzen (Meldung oben). Es wurde nichts getauscht; die neue Fassung läuft weiter.' 'Red'
  }
}
if ($OldNames) {
  $tsv = Join-Path $SwapDir 'shared\legacy-env.tsv'
  Convert-EnvBack $ServiceXml $tsv; Convert-EnvBack $GatewayXml $tsv; Convert-EnvBack $GatewayXmlOld $tsv
}
if (-not (Move-Folder $OldDir $AppDir)) {
  [void](Move-Folder $SwapDir $AppDir); Start-Services $GatewayRan
  Stop-With 1 ("FEHLER: Die vorige Fassung ($OldDir) lässt sich nicht an ihren Platz stellen." +
    $(if ($DataBack) { ' Der Datenstand ist schon zurückgespielt; die neue Fassung läuft darauf wieder an und stellt die neuen Namen selbst her.' } else { ' Es wurde nichts getauscht.' })) 'Red'
}
if ($OldDir -ne $PreviousDir -and (Test-Path -LiteralPath $PreviousDir)) { Remove-Item -LiteralPath $PreviousDir -Recurse -Force }   # stale: older than what was just put back
[void](Move-Folder $SwapDir $PreviousDir)
Sync-GatewayDir
Start-Services $GatewayRan
Write-Line "Getauscht. Jetzt läuft Fassung $(Get-VersionText $AppDir); die andere liegt als app.old bereit (derselbe Aufruf geht wieder vor)."
if ($DataBack) {
  Write-Line "Die Datenbank steht auf dem Stand von vor dem Update. Der Stand von eben liegt als vorher-rueckweg-....db in $Data\backups (in der neuen Fassung zurueckspielbar)." 'Green'
  Write-Line 'Rechnungen, Zahlungen, Mahnungen und vergebene Nummern sowie seit dem Update eingeladene Gast-Konten wurden übernommen.'
  Write-Line "Löschfrist: Die vorige Fassung räumt 'vorher-rueckweg-....db' und 'vorher-update-....db' nicht selbst auf. Sie enthalten auch Daten von Gästen. Lösche sie nach 90 Tagen von Hand (Ordner $Data\backups)."
  Write-Line 'Prüfe in der App: Einstellungen › Datensicherung & Export (Verschlüsselung) und Mehr › Status.'
}
if ($GatewayRan -and -not (Test-Path -LiteralPath (Join-Path $AppDir 'pforte\server.js')) -and -not (Test-Path -LiteralPath (Join-Path $AppDir 'gateway\server.js'))) { Write-Line 'Hinweis: Die vorige Fassung hat keinen Gast-Zugang; der Dienst des Gast-Zugangs bleibt angehalten.' 'Yellow' }
if (-not $NoHealthTest) {
  $port = [int]($(if (Get-XmlEnv $ServiceXml 'PORT') { Get-XmlEnv $ServiceXml 'PORT' } else { '3000' }))
  if (Test-Healthy $port) { Write-Line "Layerholm läuft (http://localhost:$port)." 'Green' }
  else { Stop-With 1 "WARNUNG: Layerholm antwortet nach 40 Sekunden nicht. Die Meldungen des Dienstes stehen in $Program\logs. Mit demselben Aufruf stellst du die andere Fassung wieder her." 'Red' }
}
Wait-End
