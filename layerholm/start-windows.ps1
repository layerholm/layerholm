# Start Layerholm on Windows (to try it out, or for a PC that is on all the time)
# Call: double-click start-windows.cmd   or   powershell -ExecutionPolicy Bypass -File start-windows.ps1
# At the first start a window asks for the data folder, the model library folder, port and autostart;
# the answers are kept in installation.json (uninstall-windows.cmd reads it too).
# Options:   -Setup (show the window again)  -Port 3000  -Data "D:\Layerholm"  -Library "E:\Modelle"
#            -Autostart (start automatically at login)  -NoAutostart  -NoBrowser  -NoDialog
#            The old names still work (table legacy/aliases-p1.tsv, kind flag).
param(
  [int]$Port = 0,
  [string]$Data = '',
  [string]$Library = '',
  [switch]$Autostart,
  [switch]$NoAutostart,
  [switch]$NoBrowser,
  [switch]$NoDialog,
  [switch]$Setup,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$OldArgs
)
$ErrorActionPreference = 'Stop'
# Old names (before R32 E1c-a) come from the table legacy/aliases-p1.tsv (kind, old, new): switches (kind flag), keys in installation.json (kind json-key)
# and folder names (kind dir). An old switch is accepted and mapped to the new one; the call is noted in <data folder>\legacy-names.tsv
# (More > Status > old names) and the console says which name to use. Never an error.
$LegacyRows = @()
$AliasFile = Join-Path $PSScriptRoot 'legacy\aliases-p1.tsv'
if (Test-Path -LiteralPath $AliasFile) {
  $LegacyRows = @(Get-Content -LiteralPath $AliasFile -Encoding UTF8 | Where-Object { $_ -and -not $_.StartsWith('#') } | ForEach-Object { $c = $_ -split "`t"; [pscustomobject]@{ Kind = $c[0]; Old = $c[1]; New = $c[2] } })
}
function Get-OldName([string]$kind, [string]$new) { ($LegacyRows | Where-Object { $_.Kind -eq $kind -and $_.New -eq $new } | Select-Object -First 1).Old }
$LegacyParams = @{}
foreach ($r in $LegacyRows) { if ($r.Kind -eq 'flag' -and $r.Old.StartsWith('-') -and -not $r.Old.StartsWith('--')) { $LegacyParams[$r.Old] = $r.New } }
$LegacyUsed = @()
$OldArgs = @($OldArgs | Where-Object { $null -ne $_ })   # unbound = $null: nothing to do
for ($i = 0; $i -lt $OldArgs.Count; $i++) {
  $u = $OldArgs[$i]
  if (-not $LegacyParams.ContainsKey($u)) { throw "Unbekannter Parameter: $u" }
  $LegacyUsed += $u
  $name = $LegacyParams[$u].TrimStart('-')
  $meta = $MyInvocation.MyCommand.Parameters[$name]
  if ($meta.SwitchParameter) { Set-Variable -Name $name -Value ([switch]$true) } else { $i++; Set-Variable -Name $name -Value ($OldArgs[$i] -as $meta.ParameterType) }
}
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
$App = $PSScriptRoot
$InfoFile = Join-Path $App 'installation.json'
$task = 'Layerholm'

# ---------- Check Node.js (at least 24, as in package.json) – if it is missing, offer to install it with winget ----------
function Get-NodeVersion {
  # Read PATH again (after an installation this window would not know the new path)
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $null }
  try { return [version](& node -p "process.versions.node").Trim() } catch { return $null }
}
function Ask-YesNo([string]$text, [string]$title) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    return [System.Windows.Forms.MessageBox]::Show($text, $title, 'YesNo', 'Question') -eq 'Yes'
  } catch { return (Read-Host "$text (j/n)") -match '^(j|ja|y|yes)$' }
}
$minNode = [version]'24.0.0'
$nv = Get-NodeVersion
if (-not $nv -or $nv -lt $minNode) {
  $was = if ($nv) { "Node.js $nv ist zu alt. Layerholm braucht Node.js 24 oder neuer." } else { 'Layerholm braucht Node.js (die Laufzeitumgebung, in der das Programm läuft). Es ist auf diesem PC noch nicht installiert.' }
  if ($NoDialog) { Write-Host $was -ForegroundColor Yellow; exit 1 }   # autostart without a window: do not ask
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if (-not $winget) {
    Write-Host $was -ForegroundColor Yellow
    Write-Host 'winget fehlt. Bitte installiere die LTS-Version von https://nodejs.org und starte danach start-windows.cmd erneut.'
    Start-Process 'https://nodejs.org/de/download'
    Read-Host 'Enter zum Beenden' | Out-Null
    exit 1
  }
  $question = "$was`n`nJetzt die aktuelle LTS-Version von Node.js mit winget $(if ($nv) { 'aktualisieren' } else { 'installieren' })?`n(Offizielles Paket 'OpenJS.NodeJS.LTS', Lizenz MIT; Windows fragt evtl. nach Administratorrechten.)"
  if (-not (Ask-YesNo $question 'Layerholm – Node.js')) {
    Write-Host 'Ohne Node.js kann Layerholm nicht starten. Von Hand: winget install OpenJS.NodeJS.LTS' -ForegroundColor Yellow
    Read-Host 'Enter zum Beenden' | Out-Null
    exit 1
  }
  Write-Host 'Node.js wird installiert. Bitte warte …' -ForegroundColor Cyan
  if ($nv) { winget upgrade --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements }
  else { winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements }
  $nv = Get-NodeVersion
  if (-not $nv -or $nv -lt $minNode) {
    $old = if ($nv) { "Es läuft noch Node.js $nv, das ist zu alt. Installiere Node.js 24 oder neuer von https://nodejs.org und entferne die alte Fassung. " } else { 'Node.js ist noch nicht verfügbar. ' }
    Write-Host "${old}Schließe dieses Fenster und starte start-windows.cmd neu (oder melde dich neu am PC an)." -ForegroundColor Yellow
    Read-Host 'Enter zum Beenden' | Out-Null
    exit 1
  }
  Write-Host "✓ Node.js $nv installiert" -ForegroundColor Green
}

if ($NoAutostart) {
  Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host 'Autostart entfernt.'
  exit 0
}

# ---------- stored settings ----------
$dataDefault = Join-Path $env:LOCALAPPDATA 'Layerholm'
$cfg = @{ data = $dataDefault; library = ''; port = 3000; autostart = $false; firewall = $true; firewall_set = ''; https_port = 0; cert = ''; key = '' }
$known = $false
if (Test-Path $InfoFile) {
  try {
    $j = Get-Content $InfoFile -Raw | ConvertFrom-Json
    # The script writes only the new keys, so an old key in the file was written later (older version, rollback) and wins
    foreach ($k in 'data', 'library') {
      $old = Get-OldName 'json-key' $k
      if ($old -and $j.$old) { $cfg[$k] = $j.$old } elseif ($j.$k) { $cfg[$k] = $j.$k }
    }
    if ($j.port) { $cfg.port = [int]$j.port }
    if ($j.autostart) { $cfg.autostart = [bool]$j.autostart }
    if ($null -ne $j.firewall) { $cfg.firewall = [bool]$j.firewall }
    if ($j.firewall_set) { $cfg.firewall_set = [string]$j.firewall_set }
    if ($j.https_port) { $cfg.https_port = [int]$j.https_port }
    if ($j.cert) { $cfg.cert = [string]$j.cert }
    if ($j.key) { $cfg.key = [string]$j.key }
    $known = $true
  } catch { }
}
if (-not $cfg.library) { $cfg.library = Join-Path $cfg.data 'library' }
# older installation without installation.json, data in the default place: do not ask again
if (-not $known -and (Test-Path (Join-Path $cfg.data 'layerholm.db'))) { $known = $true }

# Make the target folder sensible: drive "D:" → "D:\"; folder with foreign content → create a subfolder
function Resolve-Target([string]$path, [string]$sub, [scriptblock]$isOurs) {
  $path = $path.Trim().Trim('"').TrimEnd('\')
  if ($path -match '^[A-Za-z]:$') { $path += '\' }
  if ((Test-Path -LiteralPath $path) -and (Get-ChildItem -LiteralPath $path -Force -ErrorAction SilentlyContinue | Select-Object -First 1) -and -not (& $isOurs $path)) {
    $path = Join-Path $path $sub
  }
  return $path
}
$isData = { param($d) (Test-Path (Join-Path $d 'layerholm.db')) }
$LibraryFolder = 'Layerholm-Library'
$OldLibraryFolder = Get-OldName 'dir' $LibraryFolder
$OldLibraryName = Get-OldName 'dir' 'library'
# A model library holds folders with numbers, and so may folders of the user (photos by year). By its content alone a folder therefore counts
# only as the library when it is the stored one, or when there is a database already (set up again over existing data).
$isLibrary = {
  param($d)
  $leaf = Split-Path $d -Leaf
  if ($leaf -in @($LibraryFolder, $OldLibraryFolder, 'library', $OldLibraryName | Where-Object { $_ })) { return $true }
  $other = Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue | Where-Object { -not ($_.PSIsContainer -and $_.Name -match '^\d+$') }
  return -not $other -and ($d -eq "$($cfg.library)".TrimEnd('\') -or (& $isData $cfg.data))
}

# ---------- setup window ----------
function Show-Setup($c) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  [System.Windows.Forms.Application]::EnableVisualStyles()
  $f = New-Object System.Windows.Forms.Form
  $f.Text = 'Layerholm einrichten'; $f.ClientSize = New-Object System.Drawing.Size(600, 520); $f.StartPosition = 'CenterScreen'
  $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false; $f.TopMost = $true
  $f.Font = New-Object System.Drawing.Font('Segoe UI', 9.5)
  $y = 14
  $intro = New-Object System.Windows.Forms.Label
  $intro.Text = "Wo soll Layerholm seine Daten ablegen? Beides kann auch auf einem anderen Laufwerk liegen.`nDer Ordner der Modell-Bibliothek kann groß werden (STL/3MF-Sammlung)."
  $intro.SetBounds(16, $y, 570, 40); $f.Controls.Add($intro); $y += 50
  $rows = @{}
  foreach ($r in @(@('data', 'Datenordner (Datenbank, Sicherungen, Archiv, Fotos):', $c.data), @('library', 'Ordner der Modell-Bibliothek:', $c.library))) {
    $l = New-Object System.Windows.Forms.Label; $l.Text = $r[1]; $l.SetBounds(16, $y, 570, 20); $f.Controls.Add($l); $y += 22
    $t = New-Object System.Windows.Forms.TextBox; $t.Text = $r[2]; $t.SetBounds(16, $y, 470, 26); $f.Controls.Add($t)
    $b = New-Object System.Windows.Forms.Button; $b.Text = 'Durchsuchen …'; $b.SetBounds(492, $y - 1, 94, 28); $f.Controls.Add($b)
    $b.Tag = $t
    $b.Add_Click({
      $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
      $dlg.Description = 'Ordner wählen (ein neuer Unterordner wird bei Bedarf angelegt)'; $dlg.ShowNewFolderButton = $true
      $start = $this.Tag.Text; while ($start -and -not (Test-Path -LiteralPath $start)) { $start = Split-Path $start -Parent }
      if ($start) { $dlg.SelectedPath = $start }
      if ($dlg.ShowDialog() -eq 'OK') { $this.Tag.Text = $dlg.SelectedPath }
    })
    $rows[$r[0]] = $t; $y += 40
  }
  $lp = New-Object System.Windows.Forms.Label; $lp.Text = 'Port:'; $lp.SetBounds(16, $y + 3, 40, 22); $f.Controls.Add($lp)
  $np = New-Object System.Windows.Forms.NumericUpDown; $np.Minimum = 1024; $np.Maximum = 65535; $np.Value = $c.port; $np.SetBounds(60, $y, 90, 26); $f.Controls.Add($np)
  $ca = New-Object System.Windows.Forms.CheckBox; $ca.Text = 'Beim Anmelden automatisch starten (ohne Fenster)'; $ca.Checked = $c.autostart; $ca.SetBounds(180, $y + 1, 400, 24); $f.Controls.Add($ca)
  $y += 34
  $cf = New-Object System.Windows.Forms.CheckBox; $cf.Text = 'Windows-Firewall für das Heimnetz öffnen (Handy, Tablet), fragt nach Admin-Rechten'; $cf.Checked = $c.firewall; $cf.SetBounds(16, $y, 570, 24); $f.Controls.Add($cf)
  $y += 34
  $gh = New-Object System.Windows.Forms.GroupBox; $gh.Text = 'HTTPS: nur nötig für den Zugriff von außen (ohne VPN)'; $gh.SetBounds(16, $y, 570, 162); $f.Controls.Add($gh)
  $ch = New-Object System.Windows.Forms.CheckBox; $ch.Text = 'HTTPS einschalten, Port:'; $ch.Checked = $c.https_port -gt 0; $ch.SetBounds(12, 24, 170, 24); $gh.Controls.Add($ch)
  $nh = New-Object System.Windows.Forms.NumericUpDown; $nh.Minimum = 1024; $nh.Maximum = 65535; $nh.Value = $(if ($c.https_port -gt 0) { $c.https_port } else { 8443 }); $nh.SetBounds(186, 23, 90, 26); $gh.Controls.Add($nh)
  $hr = @{}
  $yy = 56
  foreach ($r in @(@('cert', 'Zertifikat (PEM, z. B. fullchain.pem):', $c.cert), @('key', 'Schlüssel (PEM, z. B. privkey.pem):', $c.key))) {
    $l = New-Object System.Windows.Forms.Label; $l.Text = $r[1]; $l.SetBounds(12, $yy + 4, 210, 20); $gh.Controls.Add($l)
    $tb = New-Object System.Windows.Forms.TextBox; $tb.Text = $r[2]; $tb.SetBounds(224, $yy, 240, 26); $gh.Controls.Add($tb)
    $bb = New-Object System.Windows.Forms.Button; $bb.Text = 'Wählen …'; $bb.SetBounds(470, $yy - 1, 88, 28); $gh.Controls.Add($bb); $bb.Tag = $tb
    $bb.Add_Click({ $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Filter = 'PEM-Dateien (*.pem;*.crt;*.key)|*.pem;*.crt;*.key|Alle Dateien|*.*'; if ($d.ShowDialog() -eq 'OK') { $this.Tag.Text = $d.FileName } })
    $hr[$r[0]] = $tb; $yy += 34
  }
  $hl = New-Object System.Windows.Forms.Label; $hl.ForeColor = [System.Drawing.Color]::DimGray; $hl.Text = 'Router: außen 443 auf diesen PC und den HTTPS-Port in diesem Kasten weiterleiten. Zertifikat z. B. von Let''s Encrypt für deinen DynDNS-Namen.'; $hl.SetBounds(12, $yy + 2, 550, 34); $gh.Controls.Add($hl)
  $y += 172
  $hint = New-Object System.Windows.Forms.Label; $hint.ForeColor = [System.Drawing.Color]::DimGray
  $hint.Text = 'Später ändern: start-windows.cmd -Setup (vorhandene Daten werden dabei nicht verschoben). Entfernen: uninstall-windows.cmd'
  $hint.SetBounds(16, $y, 570, 34); $f.Controls.Add($hint)
  $ok = New-Object System.Windows.Forms.Button; $ok.Text = 'Starten'; $ok.SetBounds(400, 476, 90, 30); $ok.DialogResult = 'OK'; $f.Controls.Add($ok); $f.AcceptButton = $ok
  $no = New-Object System.Windows.Forms.Button; $no.Text = 'Abbrechen'; $no.SetBounds(496, 476, 90, 30); $no.DialogResult = 'Cancel'; $f.Controls.Add($no); $f.CancelButton = $no
  if ($f.ShowDialog() -ne 'OK') { return $null }
  return @{ data = $rows.data.Text; library = $rows.library.Text; port = [int]$np.Value; autostart = $ca.Checked; firewall = $cf.Checked; https_port = $(if ($ch.Checked) { [int]$nh.Value } else { 0 }); cert = $hr.cert.Text.Trim().Trim('"'); key = $hr.key.Text.Trim().Trim('"') }
}

$ask = $Setup -or (-not $known -and -not $NoDialog -and -not $Data)
if ($ask) {
  $r = Show-Setup $cfg
  if (-not $r) { Write-Host 'Abgebrochen.'; exit 1 }
  # Library left inside the data folder (as typed now or as stored before)? Then take the new data folder
  $inside = @((Join-Path $r.data.Trim().TrimEnd('\') 'library'), (Join-Path $cfg.data 'library')) -contains $r.library.Trim().TrimEnd('\')
  $cfg.data = Resolve-Target $r.data 'Layerholm' $isData
  $cfg.library = if ($inside) { Join-Path $cfg.data 'library' } else { Resolve-Target $r.library $LibraryFolder $isLibrary }
  $cfg.port = $r.port
  if ($r.autostart -ne $cfg.autostart) { if ($r.autostart) { $Autostart = $true } else { Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue } }
  $cfg.autostart = $r.autostart
  # HTTPS chosen anew here: the choice made on the settings page of the app is dropped at the start (https-reset.flag)
  $httpsChosen = "$($cfg.https_port)|$($cfg.cert)|$($cfg.key)" -ne "$($r.https_port)|$($r.cert)|$($r.key)"
  $cfg.firewall = $r.firewall; $cfg.https_port = $r.https_port; $cfg.cert = $r.cert; $cfg.key = $r.key
}
# HTTPS needs both files
if ($cfg.https_port -gt 0 -and -not ((Test-Path -LiteralPath $cfg.cert) -and (Test-Path -LiteralPath $cfg.key))) {
  Write-Host "HTTPS: Zertifikat oder Schlüssel nicht gefunden. HTTPS bleibt aus. (start-windows.cmd -Setup)" -ForegroundColor Yellow
  $cfg.https_port = 0
}
# Windows firewall: rules "Layerholm …" (private networks only). Changing them needs administrator rights – only when necessary.
$want = if ($cfg.firewall) { "$($cfg.port)|$($cfg.https_port)" } else { '' }
if ($want -ne $cfg.firewall_set -and -not $NoDialog) {
  $cmd = "Get-NetFirewallRule -DisplayName 'Layerholm*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule"
  if ($cfg.firewall) {
    $cmd += "; New-NetFirewallRule -DisplayName 'Layerholm (Heimnetz)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $($cfg.port) -Profile Private -RemoteAddress LocalSubnet | Out-Null"
    if ($cfg.https_port -gt 0) { $cmd += "; New-NetFirewallRule -DisplayName 'Layerholm (HTTPS)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $($cfg.https_port) -Profile Private | Out-Null" }
  }
  try {
    Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile', '-Command', $cmd
    $cfg.firewall_set = $want
    $ports = "$($cfg.port)"; if ($cfg.https_port -gt 0) { $ports += " und $($cfg.https_port)" }
    Write-Host $(if ($cfg.firewall) { "✓ Windows-Firewall: Port $ports für das Heimnetz freigegeben" } else { '✓ Firewall-Regeln von Layerholm entfernt' })
  } catch { Write-Host 'Windows-Firewall nicht geändert (Administratorrechte abgelehnt).' -ForegroundColor Yellow }
}
# Values on the command line take precedence. A folder that is not the stored one is treated like one from the window: with foreign content a subfolder.
function Test-SamePath([string]$a, [string]$b) { $a.Trim().Trim('"').TrimEnd('\') -eq $b.Trim().Trim('"').TrimEnd('\') }
if ($Data) {
  # a library that lay inside the former data folder moves with it, an own one stays
  $follow = -not $known
  if (-not (Test-SamePath $Data $cfg.data)) {
    $follow = $follow -or (Test-SamePath $cfg.library (Join-Path $cfg.data 'library'))
    $cfg.data = Resolve-Target $Data 'Layerholm' $isData
  }
  if (-not $Library -and $follow) { $cfg.library = Join-Path $cfg.data 'library' }
}
if ($Library -and -not (Test-SamePath $Library $cfg.library)) {
  $cfg.library = if ($Data -and (Test-SamePath $Library (Join-Path $Data 'library'))) { Join-Path $cfg.data 'library' } else { Resolve-Target $Library $LibraryFolder $isLibrary }
}
if ($Port) { $cfg.port = $Port }
if ($Autostart) { $cfg.autostart = $true }

if (-not $NoDialog) { Write-LegacyNotes $cfg.data }
New-Item -ItemType Directory -Force -Path $cfg.data, (Join-Path $cfg.data 'printfiles'), $cfg.library | Out-Null
if ($httpsChosen) { Set-Content -Path (Join-Path $cfg.data 'https-reset.flag') -Value 'Setup chose HTTPS on purpose.' }
try { $cfg | ConvertTo-Json | Set-Content -Path $InfoFile -Encoding UTF8 } catch { Write-Host "Hinweis: $InfoFile nicht schreibbar." }

# Autostart: task in the task scheduler at login (no window, no browser; paths from installation.json)
if ($Autostart) {
  # Old spelling on purpose: the stored task must also run after a rollback to an older version (the aliases accept it here).
  $arg = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`" $(Get-OldName 'flag' '-NoBrowser') $(Get-OldName 'flag' '-NoDialog')"
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg -WorkingDirectory $App
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Description 'Layerholm beim Anmelden starten' -Force | Out-Null
  Write-Host "Autostart eingerichtet (Aufgabenplanung: $task). Entfernen mit: start-windows.cmd -NoAutostart"
}

$env:PORT = "$($cfg.port)"
$env:DATA_DIR = $cfg.data
if ($cfg.library -ne (Join-Path $cfg.data 'library')) { $env:LIBRARY_DIR = $cfg.library } else { Remove-Item Env:LIBRARY_DIR -ErrorAction SilentlyContinue }
if ($cfg.https_port -gt 0) { $env:HTTPS_PORT = "$($cfg.https_port)"; $env:TLS_CERT = $cfg.cert; $env:TLS_KEY = $cfg.key } else { 'HTTPS_PORT', 'TLS_CERT', 'TLS_KEY' | ForEach-Object { Remove-Item "Env:$_" -ErrorAction SilentlyContinue } }
$env:PYTHONDONTWRITEBYTECODE = '1'
Write-Host ''
Write-Host "Layerholm startet: http://localhost:$($cfg.port)   (Handy im gleichen Netz: http://<IP dieses PCs>:$($cfg.port))" -ForegroundColor Green
Write-Host "Daten:      $($cfg.data)"
Write-Host "Bibliothek: $($cfg.library)"
Write-Host 'Beenden: dieses Fenster schließen oder Strg+C.  Ordner ändern: start-windows.cmd -Setup'
if ($cfg.https_port -gt 0) { Write-Host "HTTPS:      https://<Name>:$($cfg.https_port)" }
if (-not $cfg.firewall) { Write-Host 'Hinweis: Fragt die Windows-Firewall nach, für private Netzwerke zulassen, damit das Handy die App erreicht.' }
Write-Host ''
# A taken port: the app says so (shared/port-open.js, with the Windows remedy), and the browser must not show the other program
$env:LAYERHOLM_STARTER = 'start-windows'
$taken = $false
try { $probe = New-Object System.Net.Sockets.TcpClient; $probe.Connect('127.0.0.1', $cfg.port); $taken = $true; $probe.Close() } catch { }
if (-not $NoBrowser -and -not $taken) { Start-Job -ScriptBlock { param($u) Start-Sleep 3; Start-Process $u } -ArgumentList "http://localhost:$($cfg.port)" | Out-Null }
Set-Location $App
& node --disable-warning=ExperimentalWarning (Join-Path $App 'server.js')
