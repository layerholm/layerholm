# Remove Layerholm from Windows completely: stop the server, remove autostart, delete the data and program folders.
# Call: double-click uninstall-windows.cmd   (options: -Yes = without asking, -KeepData, -RemoveNode; the old names still work, table legacy/aliases-p1.tsv, kind flag)
param(
  [switch]$Yes,
  [switch]$KeepData,
  [switch]$RemoveNode,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$OldArgs
)
$ErrorActionPreference = 'Continue'
# Old names come from the table legacy/aliases-p1.tsv (kind, old, new): switches (kind flag), keys in installation.json (kind json-key),
# folder names (kind dir). An old switch is accepted and mapped to the new one; the console says which name to use.
$LegacyRows = @()
$AliasFile = Join-Path $PSScriptRoot 'legacy\aliases-p1.tsv'
if (Test-Path -LiteralPath $AliasFile) {
  $LegacyRows = @(Get-Content -LiteralPath $AliasFile -Encoding UTF8 | Where-Object { $_ -and -not $_.StartsWith('#') } | ForEach-Object { $c = $_ -split "`t"; [pscustomobject]@{ Kind = $c[0]; Old = $c[1]; New = $c[2] } })
}
function Get-OldName([string]$kind, [string]$new) { ($LegacyRows | Where-Object { $_.Kind -eq $kind -and $_.New -eq $new } | Select-Object -First 1).Old }
$LegacyParams = @{}
foreach ($r in $LegacyRows) { if ($r.Kind -eq 'flag' -and $r.Old.StartsWith('-') -and -not $r.Old.StartsWith('--')) { $LegacyParams[$r.Old] = $r.New } }
foreach ($u in @($OldArgs | Where-Object { $null -ne $_ })) {
  if (-not $LegacyParams.ContainsKey($u)) { throw "Unbekannter Parameter: $u" }
  Write-Host "Hinweis: Der Schalter $u ist veraltet, bitte $($LegacyParams[$u]) verwenden (der alte Name gilt vorerst weiter)."
  Set-Variable -Name $LegacyParams[$u].TrimStart('-') -Value ([switch]$true)
}
# What Layerholm creates (shared/data-entries.tsv and legacy/data-entries-old.tsv): only these entries are ever deleted.
$Entries = @(foreach ($f in 'shared\data-entries.tsv', 'legacy\data-entries-old.tsv') {
    $p = Join-Path $PSScriptRoot $f
    if (Test-Path -LiteralPath $p) { Get-Content -LiteralPath $p -Encoding UTF8 | Where-Object { $_ -and -not $_.StartsWith('#') } | ForEach-Object { $c = $_ -split "`t"; [pscustomobject]@{ Scope = $c[0]; Type = $c[1]; Name = $c[2] } } }
  })
# A model folder is only a number, and folders of the user can be called 2024, too: they count as ours only in a library that surely is
# Layerholm's, inside the data folder or with the name the setup gives it. Elsewhere they stay and are named.
$OwnLibraryNames = @('Layerholm-Library', (Get-OldName 'dir' 'Layerholm-Library')) | Where-Object { $_ }
$script:ModelFolders = $true
# The list row that names this entry, or $null for something Layerholm did not create
function Find-Entry([string]$scope, $item) {
  if ($script:ModelFolders -and $scope -eq 'library' -and $item.PSIsContainer -and $item.Name -match '^\d+$') { return [pscustomobject]@{ Type = 'dir' } }
  $type = if ($item.PSIsContainer) { 'dir', 'lib' } else { 'file' }
  $names = @($item.Name, ($item.Name -replace '\.tmp$', ''), ($item.Name -replace '^\.(.+)\.tmp$', '$1'))
  foreach ($e in $Entries) {
    if ($e.Scope -ne $scope -or $e.Type -notin $type) { continue }
    foreach ($n in $names) { if ($n -like $e.Name) { return $e } }
  }
  return $null
}
# SHA-256 of the note the release file puts into data/README.txt (DATA_NOTE in tools/build-packages.mjs, line ends LF); a test ties the two together
$DataNoteHash = 'ED8118049F95779E715A7687569964DF958C8100236A3F3884831793ABA1FE8A'
# The data folder exactly as the release file ships it: a real folder that holds nothing but the unchanged note
function Test-ShippedData($item) {
  if (-not $item.PSIsContainer -or $item.Name -ne 'data' -or $item.LinkType) { return $false }
  $inside = @(Get-ChildItem -LiteralPath $item.FullName -Force -ErrorAction SilentlyContinue)
  if ($inside.Count -ne 1 -or $inside[0].PSIsContainer -or $inside[0].Name -ne 'README.txt') { return $false }
  $text = [IO.File]::ReadAllText($inside[0].FullName, [Text.Encoding]::UTF8).Replace("`r`n", "`n")
  $hash = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($text))
  return ([BitConverter]::ToString($hash) -replace '-', '') -eq $DataNoteHash
}
# Delete an entry with its content. A link (junction, symbolic link) is removed itself, never what it points to.
function Remove-Tree([string]$path) {
  $i = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
  if (-not $i) { return }
  if ($i.LinkType -in 'Junction', 'SymbolicLink') { try { if ($i.PSIsContainer) { [IO.Directory]::Delete($i.FullName) } else { [IO.File]::Delete($i.FullName) } } catch { }; return }
  if ($i.PSIsContainer) { foreach ($c in @(Get-ChildItem -LiteralPath $path -Force -ErrorAction SilentlyContinue)) { Remove-Tree $c.FullName } }
  Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
}
# Delete what Layerholm created in a folder, then the folder if it is empty. Everything else stays and is named.
function Remove-OwnEntries([string]$folder, [string]$scope) {
  if (-not (Test-Path -LiteralPath $folder -PathType Container)) { return }
  foreach ($c in @(Get-ChildItem -LiteralPath $folder -Force -ErrorAction SilentlyContinue)) {
    $e = Find-Entry $scope $c
    if (-not $e) { continue }
    if ($e.Type -eq 'lib') { Remove-OwnEntries $c.FullName 'library' } else { Remove-Tree $c.FullName }
  }
  $left = @(Get-ChildItem -LiteralPath $folder -Force -ErrorAction SilentlyContinue)
  if (-not $left.Count) { Remove-Item -LiteralPath $folder -Force -ErrorAction SilentlyContinue }
  if (-not (Test-Path -LiteralPath $folder)) { return }
  if (@($left | Where-Object { $e = Find-Entry $scope $_; $e -and $e.Type -ne 'lib' }).Count) { Write-Host "! Nicht alles ließ sich löschen (Datei noch geöffnet?): $folder" -ForegroundColor Yellow }
  else { Write-Host "! Der Ordner bleibt, weil darin noch etwas liegt, das nicht von Layerholm stammt: $folder ($(($left | Select-Object -First 5 | ForEach-Object Name) -join ', '))" -ForegroundColor Yellow }
}
$App = $PSScriptRoot
$task = 'Layerholm'

# 1. Where is what? installation.json (written by start-windows.ps1), else the autostart task, else the default
$DataDir = Join-Path $env:LOCALAPPDATA 'Layerholm'
$LibDir = ''
$info =Join-Path $App 'installation.json'
if (Test-Path $info) {
  try {
    $j = Get-Content $info -Raw | ConvertFrom-Json
    # An old key in the file was written later (older version, rollback) and wins over the new one
    foreach ($k in 'data', 'library') {
      $old = Get-OldName 'json-key' $k
      $v = if ($old -and $j.$old) { $j.$old } else { $j.$k }
      if ($v) { if ($k -eq 'data') { $DataDir = $v } else { $LibDir = $v } }
    }
  } catch { }
}
$t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if ($t) {
  $a = ($t.Actions | Select-Object -First 1).Arguments
  $names = @('Data'); $oldFlag = Get-OldName 'flag' '-Data'; if ($oldFlag) { $names += $oldFlag.TrimStart('-') }
  if ($a -match ('-(?:' + ($names -join '|') + ')\s+"([^"]+)"')) { $DataDir = $Matches[1] }
}

Write-Host ''
Write-Host 'Layerholm entfernen' -ForegroundColor Yellow
Write-Host "  Programm:   $App"
Write-Host "  Daten:      $DataDir$(if ($KeepData) { '   (bleiben erhalten)' })"
$LibExtra = $LibDir -and -not ($LibDir.TrimEnd('\').StartsWith($DataDir.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase))
if ($LibExtra) { Write-Host "  Bibliothek: $LibDir$(if ($KeepData) { '   (bleibt erhalten)' })" }
Write-Host "  Autostart:  $(if ($t) { 'eingerichtet, wird entfernt' } else { 'keiner' })"
Write-Host ''
if (-not $KeepData -and ((Test-Path (Join-Path $DataDir 'layerholm.db')))) {
  Write-Host 'ACHTUNG: Datenbank, Modell-Bibliothek, Archiv und Fotos werden gelöscht.' -ForegroundColor Red
  Write-Host 'Wer die Daten behalten will: vorher in der App Einstellungen › Datensicherung & Export › Umziehen › Umzugspaket herunterladen.'
  Write-Host ''
}
if (-not $Yes) {
  $r = Read-Host 'Wirklich entfernen? (j/n)'
  if ($r -notmatch '^(j|ja|y|yes)$') { Write-Host 'Abgebrochen, nichts geändert.'; exit 1 }
}

# 2. remove the autostart
if ($t) { Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue; Write-Host '✓ Autostart entfernt' }

# 2b. remove the firewall rules of Layerholm (needs administrator rights)
if (Get-NetFirewallRule -DisplayName 'Layerholm*' -ErrorAction SilentlyContinue) {
  try { Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile', '-Command', "Get-NetFirewallRule -DisplayName 'Layerholm*' | Remove-NetFirewallRule"; Write-Host '✓ Firewall-Regeln entfernt' } catch { Write-Host '! Firewall-Regeln nicht entfernt (Administratorrechte abgelehnt) – „Windows Defender Firewall › Erweiterte Einstellungen“' -ForegroundColor Yellow }
}

# 3. Stop the running server: node processes whose command line names server.js of this folder, on whatever port. Another
#    node program on the same port is not ours and keeps running.
$stopped = @()
$serverJs = Join-Path $App 'server.js'
foreach ($p in (Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue)) {
  if ($p.CommandLine -and $p.CommandLine.IndexOf($serverJs, [StringComparison]::OrdinalIgnoreCase) -ge 0) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; $stopped += $p.ProcessId }
}
# Window of start-windows.ps1 (powershell running start-windows.ps1 from this folder)
foreach ($p in (Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" -ErrorAction SilentlyContinue)) {
  if ($p.ProcessId -ne $PID -and $p.CommandLine -and $p.CommandLine -like "*$(Join-Path $App 'start-windows.ps1')*") { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; $stopped += $p.ProcessId }
}
if ($stopped.Count) { Write-Host "✓ Layerholm beendet"; Start-Sleep -Seconds 2 } else { Write-Host '  (lief nicht)' }

# 4. Delete the data: only what Layerholm created (data-entries lists). A library on its own folder or drive first, it may lie inside the data folder.
if (-not $KeepData -and -not $Entries.Count) { Write-Host "! Die Liste der Layerholm-Dateien fehlt (shared\data-entries.tsv). Die Daten bleiben liegen: $DataDir" -ForegroundColor Yellow }
if (-not $KeepData -and $Entries.Count) {
  if ($LibDir) {
    $script:ModelFolders = -not $LibExtra -or (Split-Path $LibDir.TrimEnd('\') -Leaf) -in $OwnLibraryNames
    Remove-OwnEntries $LibDir 'library'
    if (-not $script:ModelFolders -and (Test-Path -LiteralPath $LibDir)) { Write-Host "  Deine Modelle liegen dort weiter in Ordnern mit Nummern. Brauchst du sie nicht mehr, lösche sie selbst: $LibDir" }
    $script:ModelFolders = $true
  }
  if (Test-Path -LiteralPath $DataDir) {
    $isOurs = (Test-Path (Join-Path $DataDir 'layerholm.db')) -or (Test-Path (Join-Path $DataDir 'printfiles')) -or (Test-Path (Join-Path $DataDir (Get-OldName 'dir' 'printfiles'))) -or ((Split-Path $DataDir -Leaf) -eq 'Layerholm')
    if ($isOurs) {
      Remove-OwnEntries $DataDir 'data'
      if (-not (Test-Path -LiteralPath $DataDir)) { Write-Host '✓ Daten gelöscht' }
    } else { Write-Host "! $DataDir sieht nicht nach Layerholm-Daten aus und bleibt erhalten." -ForegroundColor Yellow }
  }
}

# 5. Node.js (optional) – only on request, other programs may need it
if (-not $RemoveNode -and -not $Yes) {
  $r = Read-Host 'Node.js auch deinstallieren? Nur, wenn kein anderes Programm es braucht (j/n)'
  $RemoveNode = $r -match '^(j|ja|y|yes)$'
}
if ($RemoveNode) {
  if (Get-Command winget -ErrorAction SilentlyContinue) { winget uninstall --id OpenJS.NodeJS.LTS --silent; Write-Host '✓ Node.js entfernt (Freigaben der Windows-Firewall für Node.js ggf. unter „Windows-Sicherheit › Firewall › App durch Firewall zulassen“ entfernen)' }
  else { Write-Host 'Node.js bitte unter Einstellungen › Apps deinstallieren.' }
}

# 6. Program folder last – after this script ends (the running files are still locked otherwise).
#    Never in a source code folder (Git) – the program is there for development, not as an installation.
$isSource = (Test-Path (Join-Path $App '.git')) -or (Test-Path (Join-Path (Split-Path $App -Parent) '.git'))
if ($isSource) {
  Write-Host "! Programmordner liegt in einem Git-Quellordner und wird NICHT gelöscht: $App" -ForegroundColor Yellow
} else {
  # only the files and folders of the package (data-entries list, scope program); own files of the user stay
  $here = @(Get-ChildItem -LiteralPath $App -Force -ErrorAction SilentlyContinue)
  $own = @($here | Where-Object { (Test-ShippedData $_) -or ((Find-Entry 'program' $_) -and -not ($_.Name -eq 'gateway' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'data')))) })
  $other = @($here | Where-Object { $own.Name -notcontains $_.Name })
  if ($other.Count) { Write-Host "! Der Programmordner bleibt, weil darin noch etwas anderes liegt: $App ($(($other | Select-Object -First 5 | ForEach-Object Name) -join ', '))" -ForegroundColor Yellow }
  else { Write-Host '✓ Programmordner wird gelöscht …' }
  # start from the temp folder: a process that stands "in" the folder would otherwise block deleting the folder itself.
  # Then remove the parent folder if it is empty now (e.g. C:\Layerholm) – rmdir without /s deletes only empty ones.
  $parent = Split-Path $App -Parent
  $files = @($own | Where-Object { -not $_.PSIsContainer } | ForEach-Object { "`"$($_.Name)`"" })
  $dirs = @($own | Where-Object { $_.PSIsContainer } | ForEach-Object { "`"$($_.Name)`"" })
  $steps = @()
  if ($dirs.Count) { $steps += "for %d in ($($dirs -join ' ')) do @rmdir /s /q `"%~d`"" }
  if ($files.Count) { $steps = @("del /f /q /a $($files -join ' ') 2>nul") + $steps }
  if ($steps.Count) {
    # nothing is deleted unless cd into the program folder worked
    $cmd = "/c timeout /t 3 /nobreak >nul 2>&1 & cd /d `"$App`" && ($($steps -join ' & ')) & cd /d `"%TEMP%`" & rmdir `"$App`" 2>nul"
    if ($parent -and $parent -notmatch '^[A-Za-z]:\\?$') { $cmd += " & rmdir `"$parent`" 2>nul" }
    Start-Process -FilePath 'cmd.exe' -ArgumentList $cmd -WorkingDirectory $env:TEMP -WindowStyle Hidden
  }
}
Write-Host ''
Write-Host 'Layerholm ist entfernt.' -ForegroundColor Green
if (-not $Yes) { Read-Host 'Enter zum Schließen' | Out-Null }
exit 0
