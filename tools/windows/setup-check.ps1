# Runs a built Layerholm-Setup.exe for real and checks what it promises. One line per check, passed or failed.
#
# ONLY IN A THROWAWAY WINDOWS VM (snapshot first): the script installs, breaks, updates and uninstalls Layerholm and DELETES
# its data folders. It refuses to run without -DestroyData. It needs no network and no accounts of yours; it creates its own test
# account with a random password on the freshly installed app.
#
# Usage (elevated PowerShell on the desktop of the VM; -Gui needs a visible desktop, the rest also runs from a service account):
#   powershell -ExecutionPolicy Bypass -File setup-check.ps1 -Setup C:\x\Layerholm-Setup.exe -DestroyData `
#     [-BrokenSetup C:\x\Layerholm-Setup-broken.exe] [-OldSetup C:\x\old\Layerholm-Setup.exe] [-Gui] [-Only fresh,scope]
#   -BrokenSetup  build of the same state whose server does not start (tools\windows\setup-check-build.ps1)
#   -OldSetup     build of an older commit, for the update from a previous version
# Every setup run is also checked for steps that failed ("Process exit code" in its log).
# Exit code: number of failed checks. Log of every setup run: %TEMP%\layerholm-setup-check\*.log
param(
  [Parameter(Mandatory)] [string]$Setup,
  [string]$BrokenSetup = '',
  [string]$OldSetup = '',
  [switch]$Gui,
  [string[]]$Only = @(),
  [switch]$DestroyData
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (-not $DestroyData) { Write-Output 'Refused: this script deletes Layerholm and its data. Use it only in a throwaway VM and pass -DestroyData.'; exit 99 }
$admin = (New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Output 'Refused: run it in an elevated PowerShell.'; exit 99 }
foreach ($f in @($Setup, $BrokenSetup, $OldSetup)) { if ($f -and -not (Test-Path -LiteralPath $f)) { Write-Output "Not found: $f"; exit 99 } }

$Work = Join-Path $env:TEMP 'layerholm-setup-check'
New-Item -ItemType Directory -Force $Work | Out-Null
$App = Join-Path $env:ProgramFiles 'Layerholm'
$Data = Join-Path $env:ProgramData 'Layerholm'
$Gate = Join-Path $env:ProgramData 'Layerholm-Gateway'
$UninstallKey = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\{6E2B6C3A-9F7D-4C1E-B5A1-3D2F9C8E7A10}_is1'
$Rules = @('Layerholm (Heimnetz)', 'Layerholm (Druckersuche)', 'Layerholm Gast-Pforte', 'Layerholm (HTTPS Heimnetz)')
$script:Failed = 0
$script:Run = 0

# ---- helpers ----
function Check($Name, $Good, $Detail = '') {
  if ($Good) { Write-Output "OK     $Name" } else { $script:Failed++; Write-Output "FEHLER $Name $Detail" }
}

# Run a setup silently and return its exit code (the setup says 10/11/12/13 about a version that does not start).
function Invoke-Setup($Exe, [string[]]$More = @()) {
  $script:Run++
  $log = Join-Path $Work ("setup-{0:d2}.log" -f $script:Run)
  $list = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"") + $More
  $p = Start-Process -FilePath $Exe -ArgumentList $list -PassThru
  $null = $p.Handle
  if (-not $p.WaitForExit(600000)) { $p.Kill(); return -1 }
  $script:LastLog = $log
  Check-Log $log "run $($script:Run)"
  return $p.ExitCode
}

# A step of [Run] or [UninstallRun] that fails is silent for the user; the log says "Process exit code". Only deleting a firewall
# rule that is not there may end with 1.
function Check-Log($Log, $Label) {
  if (-not (Test-Path -LiteralPath $Log)) { return }
  $bad = @(); $command = ''
  foreach ($line in Get-Content -LiteralPath $Log -Encoding UTF8) {
    if ($line -match ' Filename: (.*)$') { $command = $Matches[1] }
    elseif ($line -match ' Parameters: (.*)$') { $command += ' ' + $Matches[1] }
    elseif ($line -match 'Process exit code: (\d+)' -and $Matches[1] -ne '0' -and $command -notmatch 'firewall delete rule') {
      if ($Matches[1] -eq '1060' -and $command -match '\.exe (stop|uninstall)$') { continue }  # the service is already gone
      $bad += "exit $($Matches[1]): $(if ($command.Length -gt 160) { $command.Substring(0, 160) } else { $command })"
    }
  }
  if ($bad.Count) { Check "${Label}: every step of the setup ends with 0" $false "($($bad -join ' | '))" }
}

function Get-ServiceInfo($Name) { Get-CimInstance Win32_Service -Filter "Name='$Name'" }

function Get-HttpStatus($Url, $Tries = 1) {
  for ($i = 0; $i -lt $Tries; $i++) {
    try { return (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri $Url).StatusCode } catch { Start-Sleep -Seconds 1 }
  }
  return 0
}

function Get-AuthState($Port = 3000) {
  try { return (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$Port/api/auth/state").Content | ConvertFrom-Json } catch { return $null }
}

# -State 2: the listening sockets (the number, so that no word of the state list stands here)
function Get-Bound($Port) {
  @(Get-NetTCPConnection -State 2 -LocalPort $Port -ErrorAction SilentlyContinue | ForEach-Object LocalAddress | Sort-Object -Unique)
}

function Get-LanAddress {
  Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1 -ExpandProperty IPAddress
}

# The rule as Windows stores it: direction, protocol, ports, profile and allowed remote addresses
function Get-Rule($Name) {
  $r = @(Get-NetFirewallRule -DisplayName $Name -ErrorAction SilentlyContinue)
  if ($r.Count -ne 1) { return $null }
  $p = $r[0] | Get-NetFirewallPortFilter
  $a = $r[0] | Get-NetFirewallAddressFilter
  return "$($r[0].Direction)/$($r[0].Action)/$($p.Protocol)/$(@($p.LocalPort) -join ',')/$($r[0].Profile)/$(@($a.RemoteAddress) -join ',')"
}

function Get-Sid($Name) { (New-Object Security.Principal.NTAccount($Name)).Translate([Security.Principal.SecurityIdentifier]).Value }

# Access entries of a folder as "sid|Allow|rights" lines
function Get-Aces($Path) {
  (Get-Acl -LiteralPath $Path).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) |
    ForEach-Object { "$($_.IdentityReference.Value)|$($_.AccessControlType)|$($_.FileSystemRights)" }
}
function Test-Ace($Aces, $Sid, $Type, $Rights) { [bool](@($Aces) | Where-Object { $_ -like "$Sid|$Type|*$Rights*" }) }

# Create the first account on the running app with the code from the data folder (older versions have no code). The password is random and
# kept only in memory.
function New-TestAccount($Port = 3000, $Folder = $Data) {
  $headers = @{ Origin = "http://127.0.0.1:$Port" }
  $file = Join-Path $Folder 'setup-code.txt'
  if (Test-Path -LiteralPath $file) { $headers['x-setup-code'] = [regex]::Match((Get-Content -LiteralPath $file -Raw), '[A-Z0-9]{4}(-[A-Z0-9]{4})+').Value }
  $body = @{ name = 'setupcheck'; password = [guid]::NewGuid().ToString('N') } | ConvertTo-Json
  $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -Method Post -Uri "http://127.0.0.1:$Port/api/auth/setup" -ContentType 'application/json' `
    -Headers $headers -Body $body
  return $r.StatusCode
}

function Get-TreeHash($Folder) {
  $files = Get-ChildItem -LiteralPath $Folder -Recurse -File | Where-Object { $_.FullName -notmatch '\\__pycache__\\' } | Sort-Object FullName
  $text = ($files | ForEach-Object { "$($_.FullName.Substring($Folder.Length)) $((Get-FileHash -LiteralPath $_.FullName).Hash)" }) -join "`n"
  return (Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($text)))).Hash
}

function Wait-Until($Condition, $Seconds = 60) {
  for ($i = 0; $i -lt ($Seconds * 2); $i++) { if (& $Condition) { return $true }; Start-Sleep -Milliseconds 500 }
  return $false
}

# Uninstall what is there (silently) and wait until the uninstaller has ended
function Invoke-Uninstall($Folder) {
  $exe = Join-Path $Folder 'unins000.exe'
  if (-not (Test-Path -LiteralPath $exe)) { return }
  $script:Run++
  $log = Join-Path $Work ("uninstall-{0:d2}.log" -f $script:Run)
  $p = Start-Process -FilePath $exe -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"" -PassThru
  $p.WaitForExit(120000) | Out-Null
  # while Windows is still deleting it, asking for the file is answered with "access denied": it is not gone yet
  Wait-Until { try { -not (Test-Path -LiteralPath $exe) -and -not (Get-Process -Name '_iu*' -ErrorAction SilentlyContinue) } catch { $false } } 90 | Out-Null
  Check-Log $log "uninstall $($script:Run)"
}

# Back to a machine without Layerholm, without its data
function Reset-Machine {
  $folders = @($App)
  if (Test-Path $UninstallKey) { $folders += (Get-ItemProperty $UninstallKey).'Inno Setup: App Path' }
  foreach ($f in $folders) { if ($f) { Invoke-Uninstall $f.TrimEnd('\') } }
  foreach ($s in 'Layerholm', 'LayerholmGateway', 'LayerholmPforte') {
    if (Get-Service $s -ErrorAction SilentlyContinue) { Stop-Service $s -Force -ErrorAction SilentlyContinue; & sc.exe delete $s | Out-Null }
  }
  Unregister-ScheduledTask -TaskName 'Layerholm-Update' -Confirm:$false -ErrorAction SilentlyContinue
  foreach ($r in $Rules) { Remove-NetFirewallRule -DisplayName $r -ErrorAction SilentlyContinue }
  Remove-Item $UninstallKey -Recurse -Force -ErrorAction SilentlyContinue
  foreach ($d in @($App, $Data, $Gate, "$env:ProgramData\Layerholm-Pforte", $script:OddRoot, "$env:LOCALAPPDATA\Layerholm")) {
    if ($d -and (Test-Path -LiteralPath $d)) { & cmd.exe /c rd /s /q "$d" 2>$null | Out-Null }
  }
}

# Folder with space, umlaut and ampersand (the XML of the service and every command line of the setup must cope)
$script:OddRoot = Join-Path $env:SystemDrive ('Layerholm Pr' + [char]0x00FC + 'f & ' + [char]0x00C4 + 'rger')

# A folder outside of Layerholm whose files carry their own owner and rights: a junction to it must not let the setup change them
function New-Bystander($Name) {
  $folder = Join-Path $script:OddRoot $Name
  New-Item -ItemType Directory -Force "$folder\sub" | Out-Null
  foreach ($file in "$folder\keep.txt", "$folder\sub\keep.txt") {
    Set-Content -LiteralPath $file 'untouched'
    & icacls.exe $file /grant '*S-1-1-0:F' /Q | Out-Null
    & icacls.exe $file /setowner '*S-1-5-32-545' /Q | Out-Null
  }
  return $folder
}
function Get-Rights($Folder) {
  (@($Folder) + @(Get-ChildItem -LiteralPath $Folder -Recurse -Force | ForEach-Object FullName) | ForEach-Object { (Get-Acl -LiteralPath $_).Sddl }) -join '|'
}

# ---- blocks ----
function Test-Fresh {
  Reset-Machine
  $code = Invoke-Setup $Setup
  Check 'fresh: setup ends with 0' ($code -eq 0) "(exit $code)"
  $svc = Get-ServiceInfo 'Layerholm'
  Check 'fresh: service runs' ($svc.State -eq 'Running')
  Check 'fresh: service starts automatically, not delayed' ($svc.StartMode -eq 'Auto' -and -not $svc.DelayedAutoStart) "($($svc.StartMode), delayed $($svc.DelayedAutoStart))"
  Check 'fresh: service account is LocalService' ($svc.StartName -eq 'NT AUTHORITY\LocalService') "($($svc.StartName))"
  Check 'fresh: page answers on localhost' ((Get-HttpStatus 'http://localhost:3000/' 30) -eq 200)
  Check 'fresh: /health answers 200' ((Get-HttpStatus 'http://127.0.0.1:3000/health') -eq 200)
  Check 'fresh: no account yet and a set-up code is required' ((Get-AuthState).setup -and (Get-AuthState).setup_code)
  Check 'fresh: setup-code.txt is in the data folder' (Test-Path -LiteralPath "$Data\setup-code.txt")
  $bound = Get-Bound 3000
  Check 'fresh: listens on the network' (@($bound | Where-Object { $_ -in '0.0.0.0', '::' }).Count -gt 0) "($($bound -join ', '))"
  $lan = Get-LanAddress
  if ($lan) { Check 'fresh: answers on the LAN address of this PC' ((Get-HttpStatus "http://${lan}:3000/health") -eq 200) "($lan)" }
  $rule = Get-Rule 'Layerholm (Heimnetz)'
  Check 'fresh: firewall rule for the home network (TCP 3000, private, local subnet)' ($rule -eq 'Inbound/Allow/TCP/3000/Private/LocalSubnet') "($rule)"
  $rule = Get-Rule 'Layerholm (Druckersuche)'
  Check 'fresh: firewall rule for the printer search (UDP 2021,1990, private, local subnet)' ($rule -eq 'Inbound/Allow/UDP/2021,1990/Private/LocalSubnet') "($rule)"
  Check 'fresh: no guest gateway without its task' (-not (Get-Service 'LayerholmGateway' -ErrorAction SilentlyContinue) -and -not (Get-Rule 'Layerholm Gast-Pforte'))
  Check 'fresh: completion mark .setup-running is gone' (-not (Test-Path -LiteralPath "$App\app\.setup-running"))
  Check 'fresh: no app.old' (-not (Test-Path -LiteralPath "$App\app.old"))
  Check 'fresh: way back script next to app' ((Test-Path "$App\rollback-windows.ps1") -and (Test-Path "$App\zurueck-windows.ps1"))
  $menu = "$env:ProgramData\Microsoft\Windows\Start Menu\Programs"
  $links = @('Layerholm.lnk', 'Layerholm Bibliothek (Modelle).lnk', 'Layerholm Einrichtungscode.lnk', 'Layerholm Vorige Fassung wiederherstellen.lnk')
  Check 'fresh: four start menu entries' (@($links | Where-Object { Test-Path -LiteralPath (Join-Path $menu $_) }).Count -eq 4)
  Check 'fresh: the script for the set-up code shows it' ((Get-CodeScriptOutput).Contains((Get-Content -LiteralPath "$Data\setup-code.txt" -Raw).Trim()))
  Check 'fresh: no desktop link without its task' (-not (Test-Path "$env:PUBLIC\Desktop\Layerholm.lnk"))
  Test-AccessRights 'fresh' $Data 0
}

# Rights of the data folder: 0 = locked with an open library and print folder (default), 1 = completely locked, 2 = Windows default
function Test-AccessRights($Label, $Folder, $Choice) {
  $users = 'S-1-5-32-545'
  $aces = Get-Aces $Folder
  $svcSid = (& sc.exe showsid Layerholm | Select-String 'S-1-5-80-[0-9-]+').Matches.Value
  if ($Choice -ne 2) {
    Check "${Label}: data folder closed to normal users" (-not (Test-Ace $aces $users 'Allow' '')) "($($aces -join '; '))"
    Check "${Label}: data folder owned by the administrators" ((Get-Acl -LiteralPath $Folder).GetOwner([Security.Principal.SecurityIdentifier]).Value -eq 'S-1-5-32-544')
  } else {
    Check "${Label}: data folder readable by users (Windows default)" (Test-Ace $aces $users 'Allow' 'Read') "($($aces -join '; '))"
  }
  foreach ($name in 'library', 'printfiles') {
    $inner = Get-Aces (Join-Path $Folder $name)
    if ($Choice -eq 0) { Check "${Label}: $name writable by users" (Test-Ace $inner $users 'Allow' 'Modify') }
    if ($Choice -eq 1) { Check "${Label}: $name closed to users" (-not (Test-Ace $inner $users 'Allow' '')) }
  }
  Check "${Label}: service SID may write the data folder" (Test-Ace $aces $svcSid 'Allow' 'Modify') "($($aces -join '; '))"
  Check "${Label}: no right for LocalService as a whole" (-not (Test-Ace $aces 'S-1-5-19' 'Allow' 'Modify'))
  $logs = Get-Aces "$App\logs"
  if (Test-Path "$App\logs") { Check "${Label}: service SID may write the logs" (Test-Ace $logs $svcSid 'Allow' 'Modify') }
}

function Test-Update {
  Reset-Machine
  Invoke-Setup $Setup | Out-Null
  Check 'update: test account created' ((New-TestAccount) -eq 200)
  Set-Content -LiteralPath "$Data\sentinel.txt" 'keep me'
  Set-Content -LiteralPath "$App\app\sentinel-previous.txt" 'previous'
  $code = Invoke-Setup $Setup
  Check 'update: setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'update: previous version kept as app.old' (Test-Path -LiteralPath "$App\app.old\sentinel-previous.txt")
  Check 'update: new program folder is fresh' (-not (Test-Path -LiteralPath "$App\app\sentinel-previous.txt"))
  Check 'update: data stay' (Test-Path -LiteralPath "$Data\sentinel.txt")
  Check 'update: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  Check 'update: account stays' (-not (Get-AuthState).setup)
  Check 'update: completion mark is gone' (-not (Test-Path -LiteralPath "$App\app\.setup-running"))
  Check 'update: still exactly one firewall rule each' (@(Get-NetFirewallRule -DisplayName 'Layerholm (*' -ErrorAction SilentlyContinue).Count -eq 2)

  # the same setup once more (repair): app.old stays the version before, not a second copy of the running one
  Check 'repair: the setup carries a version' ([bool](Get-Content -LiteralPath "$App\app\VERSION" -ErrorAction SilentlyContinue))
  Set-Content -LiteralPath "$App\app.old\VERSION" 'before'
  $code = Invoke-Setup $Setup
  Check 'repair: previous version stays app.old' ($code -eq 0 -and (Test-Path -LiteralPath "$App\app.old\sentinel-previous.txt")) "(exit $code)"
  Check 'repair: no spare folder left' (-not (Test-Path -LiteralPath "$App\app.older") -and -not (Test-Path -LiteralPath "$App\app.delete"))

  # power cut between the two renames: app.old is still called app.older
  Rename-Item -LiteralPath "$App\app.old" 'app.older'
  $code = Invoke-Setup $Setup
  Check 'cut between the renames: previous version is app.old again' ($code -eq 0 -and (Test-Path -LiteralPath "$App\app.old\sentinel-previous.txt") -and -not (Test-Path -LiteralPath "$App\app.older")) "(exit $code)"

  # aborted right after both renames: no app, the installed version in app.old, the one before in app.older
  Rename-Item -LiteralPath "$App\app.old" 'app.older'
  Stop-Service Layerholm -Force   # it holds files in app open; the setup has removed it at this point
  $moved = Wait-Until { try { Rename-Item -LiteralPath "$App\app" 'app.old' -ErrorAction Stop; $true } catch { $false } } 30
  Check 'cut after the renames: state produced' $moved
  $code = Invoke-Setup $Setup
  Check 'cut after the renames: previous version is app.old again' ($code -eq 0 -and (Test-Path -LiteralPath "$App\app.old\sentinel-previous.txt") -and -not (Test-Path -LiteralPath "$App\app.older")) "(exit $code)"

  # a real update: the version that ran takes the place, the one before goes
  Set-Content -LiteralPath "$App\app\VERSION" 'middle'
  Set-Content -LiteralPath "$App\app\sentinel-middle.txt" 'middle'
  $code = Invoke-Setup $Setup
  Check 'next update: app.old is the version that ran' ($code -eq 0 -and (Test-Path -LiteralPath "$App\app.old\sentinel-middle.txt") -and -not (Test-Path -LiteralPath "$App\app.old\sentinel-previous.txt")) "(exit $code)"
  Check 'next update: only one previous version' (-not (Test-Path -LiteralPath "$App\app.older"))
  Set-Content -LiteralPath "$App\app.old\sentinel-previous.txt" 'previous'

  # half copied folder of an aborted setup: app.old stays the good version, the half app is thrown away
  Set-Content -LiteralPath "$App\app\.setup-running" 'aborted'
  Set-Content -LiteralPath "$App\app\sentinel-half.txt" 'half'
  $code = Invoke-Setup $Setup
  Check 'aborted setup: next run ends with 0' ($code -eq 0) "(exit $code)"
  Check 'aborted setup: app.old is still the good version' (Test-Path -LiteralPath "$App\app.old\sentinel-previous.txt")
  Check 'aborted setup: half folder is gone' (-not (Test-Path -LiteralPath "$App\app.old\sentinel-half.txt") -and -not (Test-Path -LiteralPath "$App\app\sentinel-half.txt"))

  # the folder an older setup called app.alt is the newer previous version: it takes the place of app.old
  Remove-Item -LiteralPath "$App\app.old" -Recurse -Force
  Copy-Item -LiteralPath "$App\app" "$App\app.alt" -Recurse
  Set-Content -LiteralPath "$App\app.alt\sentinel-older-setup.txt" 'kept by an older setup'
  Set-Content -LiteralPath "$App\app\.setup-running" 'aborted'
  $code = Invoke-Setup $Setup
  Check 'folder of an older setup: becomes app.old' ($code -eq 0 -and (Test-Path -LiteralPath "$App\app.old\sentinel-older-setup.txt") -and -not (Test-Path -LiteralPath "$App\app.alt")) "(exit $code)"

  # a program holds a file open: the setup must abort, keep the previous version and bring the service back
  $hold = [IO.File]::Open("$App\app\LICENSE", 'Open', 'Read', 'None')
  try {
    $code = Invoke-Setup $Setup
  } finally { $hold.Close() }
  Check 'folder held open: setup aborts' ($code -ne 0) "(exit $code)"
  Check 'folder held open: previous version stays' (Test-Path -LiteralPath "$App\app\server.js")
  Check 'folder held open: app.old stays' ((Test-Path -LiteralPath "$App\app.old\sentinel-older-setup.txt") -and -not (Test-Path -LiteralPath "$App\app.older"))
  Check 'folder held open: service runs again' (Wait-Until { (Get-Service Layerholm -ErrorAction SilentlyContinue).Status -eq 'Running' } 30)
  Check 'folder held open: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
}

function Test-Rollback {
  if (-not $BrokenSetup) { Write-Output 'SKIP   rollback: no -BrokenSetup'; return }
  Reset-Machine
  $code = Invoke-Setup $BrokenSetup
  Check 'broken first install: exit code 12' ($code -eq 12) "(exit $code)"
  Reset-Machine
  Invoke-Setup $Setup | Out-Null
  $before = Get-TreeHash "$App\app"
  Set-Content -LiteralPath "$Data\sentinel.txt" 'keep me'
  New-Item -ItemType Directory -Force "$App\app.old" | Out-Null
  Set-Content -LiteralPath "$App\app.old\sentinel-before.txt" 'the version before the installed one'
  $code = Invoke-Setup $BrokenSetup
  Check 'broken update: exit code 10 (rolled back)' ($code -eq 10) "(exit $code)"
  Check 'broken update: previous program files are back' ((Test-Path "$App\app\server.js") -and (Get-TreeHash "$App\app") -eq $before)
  Check 'broken update: app.old is the version before again' ((Test-Path -LiteralPath "$App\app.old\sentinel-before.txt") -and -not (Test-Path -LiteralPath "$App\app.older"))
  Check 'broken update: service runs' ((Get-Service Layerholm -ErrorAction SilentlyContinue).Status -eq 'Running')
  Check 'broken update: previous version answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  Check 'broken update: data stay' (Test-Path -LiteralPath "$Data\sentinel.txt")

  # neither version can start (another program holds the port): the setup says so
  Stop-Service Layerholm -Force
  $blocker = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Any, 3000)
  $blocker.Server.ExclusiveAddressUse = $true
  $blocker.Start()
  try { $code = Invoke-Setup $Setup } finally { $blocker.Stop() }
  Check 'port taken: exit code 11 (rolled back, does not run either)' ($code -eq 11) "(exit $code)"
}

function Test-Older {
  if (-not $OldSetup) { Write-Output 'SKIP   older version: no -OldSetup'; return }
  Reset-Machine
  $code = Invoke-Setup $OldSetup
  Check 'older version: installs' ($code -eq 0 -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200) "(exit $code)"
  Check 'older version: test account created' ((New-TestAccount) -eq 200)
  $before = Get-TreeHash "$App\app"
  $code = Invoke-Setup $Setup
  Check 'update from older: setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'update from older: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  Check 'update from older: account stays' (-not (Get-AuthState).setup)
  $entry = "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Layerholm Einrichtungscode.lnk"
  Check 'update from older: the entry for the set-up code is there' (Test-Path -LiteralPath $entry)
  # back to the older version: the entry and its script lie outside of app and keep working
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$App\rollback-windows.ps1" -Program $App -Yes | Out-Null
  Check 'way back to the older version: ends with 0' ($LASTEXITCODE -eq 0) "(exit $LASTEXITCODE)"
  Check 'way back to the older version: the entry still works' ((Test-Path -LiteralPath $entry) -and (Get-CodeScriptOutput) -like '*schon ein Konto*')
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$App\rollback-windows.ps1" -Program $App -Yes | Out-Null
  Check 'forward again after the way back' ($LASTEXITCODE -eq 0 -and (Get-TreeHash "$App\app.old") -eq $before) "(exit $LASTEXITCODE)"
  Check 'update from older: app.old is the older version' ((Test-Path "$App\app.old\server.js") -and (Get-TreeHash "$App\app.old") -eq $before)
  Check 'update from older: one service, registered on the current shell' ((Get-ServiceInfo 'Layerholm').PathName -like '*layerholm-service.exe*') "($((Get-ServiceInfo 'Layerholm').PathName))"
  $stale = @('layerholm-dienst.exe', 'layerholm-dienst.xml', 'LIZENZEN-WINDOWS.txt' | Where-Object { Test-Path "$App\$_" })
  Check 'update from older: files under the old names are gone' ($stale.Count -eq 0) "($($stale -join ', '))"
  if ($BrokenSetup) {
    Reset-Machine
    Invoke-Setup $OldSetup | Out-Null
    New-TestAccount | Out-Null
    $code = Invoke-Setup $BrokenSetup
    Check 'broken update from older: exit code 10' ($code -eq 10) "(exit $code)"
    Check 'broken update from older: older version runs again' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
    # an older version without the English names gets the data from before the update back (rollback-windows.ps1 -Auto)
    if (-not (Test-Path "$App\app\lib\db\names-migration.js")) {
      Check 'broken update from a version without the English names: data were restored' ((Get-Content -LiteralPath $script:LastLog -Raw -Encoding UTF8) -match 'rollback-windows.ps1 -Auto\): 20')
    }
    Check 'broken update from older: account stays' (-not (Get-AuthState).setup)
    Check 'broken update from older: service registered on the current shell' ((Get-ServiceInfo 'Layerholm').State -eq 'Running')
  }
}

function Test-Scope {
  Reset-Machine
  $code = Invoke-Setup $Setup @('/LISTEN=local')
  Check 'local only: a choice on purpose resets the setting stored in the app' ((Get-Content -LiteralPath $script:LastLog -Raw -Encoding UTF8) -match 'Erreichbar bewusst')
  Check 'local only: setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'local only: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  $bound = Get-Bound 3000
  Check 'local only: listens on loopback only' ($bound.Count -gt 0 -and @($bound | Where-Object { $_ -notin '127.0.0.1', '::1' }).Count -eq 0) "($($bound -join ', '))"
  Check 'local only: no firewall rules' (-not (Get-Rule 'Layerholm (Heimnetz)') -and -not (Get-Rule 'Layerholm (Druckersuche)'))
  Check 'local only: service description sets LAYERHOLM_BIND_DEFAULT=local' ((Get-Content "$App\layerholm-service.xml" -Raw) -match 'LAYERHOLM_BIND_DEFAULT" value="local"')
  Invoke-Setup $Setup | Out-Null
  Check 'local only: a plain update does not reset the setting of the app' ((Get-Content -LiteralPath $script:LastLog -Raw -Encoding UTF8) -notmatch 'Erreichbar bewusst')
  $bound = Get-Bound 3000
  Check 'local only: an update without /LISTEN keeps the choice' (@($bound | Where-Object { $_ -in '0.0.0.0', '::' }).Count -eq 0 -and -not (Get-Rule 'Layerholm (Heimnetz)')) "($($bound -join ', '))"
  Invoke-Setup $Setup @('/LISTEN=network') | Out-Null
  Check 'back to the network: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  $bound = Get-Bound 3000
  Check 'back to the network: listens on the network again' (@($bound | Where-Object { $_ -in '0.0.0.0', '::' }).Count -gt 0) "($($bound -join ', '))"
  Check 'back to the network: firewall rule is back' ((Get-Rule 'Layerholm (Heimnetz)') -eq 'Inbound/Allow/TCP/3000/Private/LocalSubnet')
  Check 'back to the network: the choice reset the setting of the app (flag used up)' (-not (Test-Path "$Data\listen-reset.flag"))
}

function Test-Folder {
  Reset-Machine
  Invoke-Setup $Setup | Out-Null
  Set-Content -LiteralPath "$Data\sentinel.txt" 'keep me'
  $new = Join-Path $script:OddRoot 'Programm'
  $code = Invoke-Setup $Setup @("/DIR=`"$new`"")
  Check 'new folder (space, umlaut, &): setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'new folder: service runs from there' ((Get-ServiceInfo 'Layerholm').PathName -like "*$new\layerholm-service.exe*") "($((Get-ServiceInfo 'Layerholm').PathName))"
  Check 'new folder: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  Check 'new folder: data stay' (Test-Path -LiteralPath "$Data\sentinel.txt")
  Invoke-Setup $Setup | Out-Null
  Check 'new folder: the next update keeps it' ((Get-ServiceInfo 'Layerholm').PathName -like "*$new\layerholm-service.exe*" -and (Test-Path -LiteralPath "$new\app.old"))
  if ($BrokenSetup) {
    $third = Join-Path $script:OddRoot 'Neu'
    $code = Invoke-Setup $BrokenSetup @("/DIR=`"$third`"")
    Check 'broken update into another folder: exit code 10' ($code -eq 10) "(exit $code)"
    Check 'broken update into another folder: previous installation runs again' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
    Check 'broken update into another folder: service is back on the previous folder' ((Get-ServiceInfo 'Layerholm').PathName -like "*$new\layerholm-service.exe*") "($((Get-ServiceInfo 'Layerholm').PathName))"
    Test-RolledBack $new
    Test-Links $new
  }
  Test-MovedFolder $new
  Invoke-Uninstall (Get-ItemProperty $UninstallKey).'Inno Setup: App Path'.TrimEnd('\')
  Check 'new folder: uninstall removes the service' (-not (Get-Service Layerholm -ErrorAction SilentlyContinue))
}

# After a rollback into the previous folder Windows remembers that folder and its choices; a second failure (as the update helper would start it,
# into the running folder) goes back to app.old there
function Test-RolledBack($Folder) {
  $entry = Get-ItemProperty $UninstallKey
  Check 'rolled back: Windows remembers the previous folder' ($entry.'Inno Setup: App Path'.TrimEnd('\') -eq $Folder) "($($entry.'Inno Setup: App Path'))"
  $code = Invoke-Setup $BrokenSetup @('/LISTEN=local', "/DIR=`"$(Join-Path $script:OddRoot 'Dritter')`"")
  $entry = Get-ItemProperty $UninstallKey
  Check 'broken update with another scope: the previous scope is remembered' ($code -eq 10 -and $entry.'Inno Setup CodeFile: Erreichbar' -eq '0') "(exit $code, $($entry.'Inno Setup CodeFile: Erreichbar'))"
  Check 'broken update with another scope: the firewall rule of the home network is back' ([bool](Get-Rule 'Layerholm (Heimnetz)'))
  $code = Invoke-Setup $BrokenSetup @("/DIR=`"$Folder`"")
  Check 'second failure after a folder change: the previous version of the running folder comes back' ($code -eq 10 -and
    (Get-ServiceInfo 'Layerholm').PathName -like "*$Folder\layerholm-service.exe*" -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200) "(exit $code)"
}

# After the rollback the start menu entries lead into the folder that runs again
function Test-Links($Folder) {
  $shell = New-Object -ComObject WScript.Shell
  $menu = "$env:ProgramData\Microsoft\Windows\Start Menu\Programs"
  $open = $shell.CreateShortcut("$menu\Layerholm.lnk").TargetPath
  Check 'rolled back: the start menu entry leads into the previous folder' ($open -eq "$Folder\Layerholm.url") "($open)"
  $back = $shell.CreateShortcut("$menu\Layerholm Vorige Fassung wiederherstellen.lnk").Arguments
  Check 'rolled back: the entry for the previous version leads there too' ($back.Contains("$Folder\rollback-windows.ps1")) "($back)"
}

# Somebody moved the program folder and left a junction: the update through the real path is no change of the folder
function Test-MovedFolder($Folder) {
  $real = "$Folder echt"
  Stop-Service Layerholm -Force
  Move-Item -LiteralPath $Folder $real
  New-Item -ItemType Junction -Path $Folder -Target $real | Out-Null
  $code = Invoke-Setup $Setup @("/DIR=`"$real`"")
  Check 'moved folder behind a junction: setup ends with 0, app answers' ($code -eq 0 -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200) "(exit $code)"
  Check 'moved folder behind a junction: the previous version is kept' (Test-Path -LiteralPath "$real\app.old\server.js")
  if ($BrokenSetup) {
    $code = Invoke-Setup $BrokenSetup @("/DIR=`"$real`"")
    Check 'moved folder, broken update: exit code 10, app answers' ($code -eq 10 -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200) "(exit $code)"
  }
  [IO.Directory]::Delete($Folder)
}

function Test-Gateway {
  Reset-Machine
  $new = Join-Path $script:OddRoot 'Mit Pforte'
  $code = Invoke-Setup $Setup @('/TASKS=pforte,desktop', "/DIR=`"$new`"")
  Check 'gateway: setup ends with 0' ($code -eq 0) "(exit $code)"
  $svc = Get-ServiceInfo 'LayerholmGateway'
  Check 'gateway: service runs' ($svc.State -eq 'Running')
  Check 'gateway: virtual service account, never LocalSystem' ($svc.StartName -eq 'NT SERVICE\LayerholmGateway') "($($svc.StartName))"
  Check 'gateway: starts automatically, not delayed' ($svc.StartMode -eq 'Auto' -and -not $svc.DelayedAutoStart)
  Check 'gateway: answers on port 3100' ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)
  $rule = Get-Rule 'Layerholm Gast-Pforte'
  Check 'gateway: firewall rule (TCP 3100, private, local subnet)' ($rule -eq 'Inbound/Allow/TCP/3100/Private/LocalSubnet') "($rule)"
  Check 'gateway: key for the app in the data folder' (Test-Path "$Data\gateway-key.json")
  Check 'gateway: same key as in the gateway folder' ((Test-Path "$Data\gateway-key.json") -and (Test-Path "$Gate\sync-key.json") -and
    (Get-FileHash "$Data\gateway-key.json").Hash -eq (Get-FileHash "$Gate\sync-key.json").Hash)
  Check 'gateway: app knows the gateway' ((Get-Content "$new\layerholm-service.xml" -Raw -Encoding UTF8) -match 'GATEWAY_URL' -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  $sid = (& sc.exe showsid LayerholmGateway | Select-String 'S-1-5-80-[0-9-]+').Matches.Value
  Check 'gateway: its account is shut out of the data folder' ((Test-Ace (Get-Aces $Data) $sid 'Deny' '') -and (Test-Ace (Get-Aces "$Data\library") $sid 'Deny' '') -and (Test-Ace (Get-Aces "$Data\printfiles") $sid 'Deny' ''))
  Check 'gateway: its folder is closed to normal users' (-not (Test-Ace (Get-Aces $Gate) 'S-1-5-32-545' 'Allow' ''))
  Check 'gateway: desktop link with its task' (Test-Path "$env:PUBLIC\Desktop\Layerholm.lnk")
  Invoke-Setup $Setup @('/TASKS=pforte') | Out-Null
  $deny = @(Get-Aces $Data | Where-Object { $_ -like "$sid|Deny|*" })
  Check 'gateway update: one deny entry, not one per update' ($deny.Count -eq 1) "($($deny.Count))"
  Check 'gateway update: answers' ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)
  # the way back after an update that does not start takes the gateway with it, also when the program folder changed
  if ($BrokenSetup) {
    foreach ($more in @(), @("/DIR=`"$(Join-Path $script:OddRoot 'Woanders')`"")) {
      $label = if ($more.Count) { 'broken update with gateway into another folder' } else { 'broken update with gateway' }
      $code = Invoke-Setup $BrokenSetup (@('/TASKS=pforte') + $more)
      Check "${label}: exit code 10" ($code -eq 10) "(exit $code)"
      Check "${label}: app answers again" ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
      Check "${label}: gateway answers again" ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)
      Check "${label}: gateway runs from the previous folder, not as LocalSystem" ((Get-ServiceInfo 'LayerholmGateway').PathName -like "*$new\layerholm-gateway-service.exe*" -and
        (Get-ServiceInfo 'LayerholmGateway').StartName -eq 'NT SERVICE\LayerholmGateway') "($((Get-ServiceInfo 'LayerholmGateway').PathName))"
      Check "${label}: its account stays shut out of the data folder" (Test-Ace (Get-Aces $Data) $sid 'Deny' '')
    }
  }
  # folder name from before 16.12.2026: the update renames it and keeps the content
  Stop-Service LayerholmGateway -Force
  Set-Content "$Gate\sentinel.txt" 'keep me'
  Rename-Item $Gate 'Layerholm-Pforte'
  Invoke-Setup $Setup @('/TASKS=pforte') | Out-Null
  Check 'gateway: old folder name is renamed, content stays' ((Test-Path "$Gate\sentinel.txt") -and -not (Test-Path "$env:ProgramData\Layerholm-Pforte"))
  Check 'gateway after rename: answers' ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)
  Invoke-Uninstall $new
  Check 'gateway uninstall: services and rules are gone' (-not (Get-Service 'Layerholm*' -ErrorAction SilentlyContinue) -and -not (Get-Rule 'Layerholm Gast-Pforte') -and -not (Get-Rule 'Layerholm (Heimnetz)'))
  Check 'gateway uninstall: gateway data stay' (Test-Path "$Gate\sentinel.txt")
}

# Something else lies where the gateway folder belongs: a junction, or a folder that a normal user owns
function Test-Planted {
  Reset-Machine
  $target = Join-Path $script:OddRoot 'junction target'
  New-Item -ItemType Directory -Force $target | Out-Null
  Set-Content -LiteralPath "$target\keep.txt" 'untouched'
  $targetRights = (Get-Acl -LiteralPath $target).Sddl
  New-Item -ItemType Junction -Path $Gate -Target $target | Out-Null
  $code = Invoke-Setup $Setup @('/TASKS=pforte')
  Check 'junction at the gateway folder: setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'junction at the gateway folder: replaced by a real folder' (-not ((Get-Item -LiteralPath $Gate -Force).Attributes -band [IO.FileAttributes]::ReparsePoint))
  Check 'junction at the gateway folder: its target is untouched' (((Get-ChildItem -LiteralPath $target -Force | ForEach-Object Name) -join ',') -eq 'keep.txt' -and
    (Get-Acl -LiteralPath $target).Sddl -eq $targetRights)
  Check 'junction at the gateway folder: gateway answers' ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)

  Reset-Machine
  New-Item -ItemType Directory -Force $Gate | Out-Null
  Set-Content -LiteralPath "$Gate\planted.txt" 'planted'
  & icacls.exe $Gate /setowner '*S-1-5-32-545' | Out-Null
  $code = Invoke-Setup $Setup @('/TASKS=pforte')
  Check 'foreign owner of the gateway folder: setup ends with 0' ($code -eq 0) "(exit $code)"
  $aside = @(Get-ChildItem -LiteralPath $env:ProgramData -Directory -Filter 'Layerholm-Gateway.fremd-*')
  Check 'foreign owner of the gateway folder: moved aside with its content' ($aside.Count -eq 1 -and (Test-Path -LiteralPath "$($aside[0].FullName)\planted.txt"))
  Check 'foreign owner of the gateway folder: new folder has no planted file' ((Test-Path -LiteralPath $Gate) -and -not (Test-Path -LiteralPath "$Gate\planted.txt"))
  $sid = (& sc.exe showsid LayerholmGateway | Select-String 'S-1-5-80-[0-9-]+').Matches.Value
  $who = @(Get-Aces $Gate | ForEach-Object { $_.Split('|')[0] } | Sort-Object -Unique)
  Check 'foreign owner of the gateway folder: rights only for SYSTEM, administrators and the gateway account' (@($who | Where-Object { $_ -notin 'S-1-5-18', 'S-1-5-32-544', $sid }).Count -eq 0) "($($who -join ', '))"
  Check 'foreign owner of the gateway folder: gateway answers' ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)
  foreach ($d in $aside) { Remove-Item -LiteralPath $d.FullName -Recurse -Force -ErrorAction SilentlyContinue }

  # the account of the gateway may write in its folder: a junction it puts there must not lead the next update elsewhere
  $target = New-Bystander 'beside the gateway'
  New-Item -ItemType Directory -Force "$Gate\sub" | Out-Null
  New-Item -ItemType Junction -Path "$Gate\sub\inner link" -Target $target | Out-Null
  $before = Get-Rights $target
  $code = Invoke-Setup $Setup @('/TASKS=pforte')
  Check 'junction inside the gateway folder: files behind it unchanged' ($code -eq 0 -and (Get-Rights $target) -eq $before) "(exit $code)"
  [IO.Directory]::Delete("$Gate\sub\inner link")
}

function Test-Uninstall {
  Reset-Machine
  Invoke-Setup $Setup @('/TASKS=desktop') | Out-Null
  Set-Content -LiteralPath "$Data\sentinel.txt" 'keep me'
  Invoke-Setup $Setup @('/TASKS=desktop') | Out-Null
  Invoke-Uninstall $App
  Check 'uninstall: service is gone' (-not (Get-Service Layerholm -ErrorAction SilentlyContinue))
  Check 'uninstall: firewall rules are gone' (-not (Get-Rule 'Layerholm (Heimnetz)') -and -not (Get-Rule 'Layerholm (Druckersuche)'))
  Check 'uninstall: program folder is gone (also app.old)' (Wait-Until { -not (Test-Path -LiteralPath $App) } 30) "($(Get-ChildItem -LiteralPath $App -Force -ErrorAction SilentlyContinue))"
  Check 'uninstall: data stay' ((Test-Path -LiteralPath "$Data\sentinel.txt") -and (Test-Path -LiteralPath "$Data\layerholm.db"))
  Check 'uninstall: start menu and desktop links are gone' (-not (Test-Path "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Layerholm.lnk") -and -not (Test-Path "$env:PUBLIC\Desktop\Layerholm.lnk") -and
    -not (Test-Path "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Layerholm Einrichtungscode.lnk"))
  $code = Invoke-Setup $Setup
  Check 'install again: keeps and uses the data' ($code -eq 0 -and (Test-Path -LiteralPath "$Data\sentinel.txt") -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  # a file of the user in the program folder is not the setup's to delete
  Set-Content -LiteralPath "$App\my own note.txt" 'mine'
  New-Item -ItemType Directory -Force "$App\app.alt" | Out-Null
  Invoke-Uninstall $App
  Start-Sleep -Seconds 8  # the empty folder is removed a few seconds after the uninstaller
  Check 'uninstall: a file of the user stays in the program folder' (Test-Path -LiteralPath "$App\my own note.txt")
  Check 'uninstall: app, app.alt and app.old are gone' (-not (Test-Path -LiteralPath "$App\app") -and -not (Test-Path -LiteralPath "$App\app.alt") -and -not (Test-Path -LiteralPath "$App\app.old"))
}

# Data of the earlier variant (start-windows.cmd) in %LOCALAPPDATA%\Layerholm keep being used
function Test-Legacy {
  Reset-Machine
  New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\Layerholm" | Out-Null
  New-Item -ItemType File "$env:LOCALAPPDATA\Layerholm\layerholm.db" | Out-Null
  $code = Invoke-Setup $Setup
  $xml = Get-Content "$App\layerholm-service.xml" -Raw -Encoding UTF8
  Check 'earlier variant: its data folder is preselected' ($code -eq 0 -and $xml.Contains("$env:LOCALAPPDATA\Layerholm") -and -not (Test-Path "$Data\layerholm.db")) "(exit $code)"
}

# May anybody but SYSTEM, administrators and TrustedInstaller write here?
function Get-OthersWrite($Path) {
  $write = 0x2 -bor 0x4 -bor 0x40 -bor 0x10000 -bor 0x40000 -bor 0x80000 -bor 0x40000000 -bor 0x10000000
  @((Get-Acl -LiteralPath $Path).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object {
      $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin 'S-1-5-18', 'S-1-5-32-544', 'S-1-3-0', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464' -and
      (([int]$_.FileSystemRights) -band $write) } | ForEach-Object { $_.IdentityReference.Value })
}
function Get-Owner($Path) { (Get-Acl -LiteralPath $Path).GetOwner([Security.Principal.SecurityIdentifier]).Value }

# The program folder is closed to normal users wherever it lies (S13B-2)
function Test-ProgramRights {
  Reset-Machine
  $new = Join-Path $script:OddRoot 'Programm'
  $code = Invoke-Setup $Setup @("/DIR=`"$new`"")
  Check 'program folder outside Program Files: setup ends with 0' ($code -eq 0) "(exit $code)"
  foreach ($item in '', 'app', 'app\server.js', 'runtime', 'runtime\node.exe', 'layerholm-service.exe', 'layerholm-service.xml') {
    $who = Get-OthersWrite (Join-Path $new $item)
    Check "program folder outside Program Files: only administrators may change '$item'" ($who.Count -eq 0) "($($who -join ', '))"
  }
  Check 'program folder outside Program Files: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  # an installation from before the fix: inherited rights again, then the update closes them
  & icacls.exe $new /inheritance:e /grant '*S-1-5-11:(OI)(CI)M' /Q | Out-Null
  & icacls.exe "$new\app" /grant '*S-1-5-32-545:(OI)(CI)M' /Q | Out-Null
  $target = New-Bystander 'beside the program'
  New-Item -ItemType Junction -Path "$new\app\inner link" -Target $target | Out-Null
  $before = Get-Rights $target
  $code = Invoke-Setup $Setup
  Check 'junction inside the program folder: files behind it unchanged' ((Get-Rights $target) -eq $before)
  $who = @(Get-OthersWrite $new) + @(Get-OthersWrite "$new\app") + @(Get-OthersWrite "$new\runtime\node.exe")
  Check 'update of an open program folder: closed again' ($code -eq 0 -and $who.Count -eq 0) "(exit $code; $($who -join ', '))"

  Reset-Machine
  $taken = Join-Path $script:OddRoot 'fremd'
  New-Item -ItemType Directory -Force $taken | Out-Null
  Set-Content -LiteralPath "$taken\planted.dll" 'planted'
  & icacls.exe $taken /grant '*S-1-5-32-545:(OI)(CI)M' /Q | Out-Null
  $code = Invoke-Setup $Setup @("/DIR=`"$taken`"")
  Check 'program folder with files of others: setup refuses' ($code -ne 0 -and -not (Get-Service Layerholm -ErrorAction SilentlyContinue)) "(exit $code)"
  Check 'program folder with files of others: nothing changed there' ((@(Get-ChildItem -LiteralPath $taken -Force).Name -join ',') -eq 'planted.dll')
}

# A data folder somebody else prepared is put aside before the first installation; kept data of a real installation never is (S13B-3, -4)
function Test-DataFolder {
  Reset-Machine
  Remove-Item "$env:ProgramData\Layerholm.fremd-*" -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force $Data | Out-Null
  Set-Content -LiteralPath "$Data\layerholm.db" 'planted'
  & icacls.exe $Data /setowner '*S-1-5-32-545' /T /Q | Out-Null
  $code = Invoke-Setup $Setup
  Check 'prepared data folder: setup ends with 0' ($code -eq 0) "(exit $code)"
  $aside = @(Get-ChildItem -LiteralPath $env:ProgramData -Directory -Filter 'Layerholm.fremd-*')
  Check 'prepared data folder: moved aside, nothing deleted' ($aside.Count -eq 1 -and (Get-Content -LiteralPath "$($aside[0].FullName)\layerholm.db" -Raw) -match 'planted') "($($aside.Count))"
  Check 'prepared data folder: the app starts with its own empty data' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200 -and (Get-AuthState).setup)
  Check 'prepared data folder: the new one belongs to the administrators' ((Get-Owner $Data) -eq 'S-1-5-32-544')
  Check 'prepared data folder: the log names the new place' ($aside.Count -eq 1 -and (Get-Content -LiteralPath $script:LastLog -Raw -Encoding UTF8).Contains($aside[0].Name))
  foreach ($d in $aside) { Remove-Item -LiteralPath $d.FullName -Recurse -Force -ErrorAction SilentlyContinue }

  Reset-Machine
  $other = Join-Path $script:OddRoot 'Fotos'
  New-Item -ItemType Directory -Force $other | Out-Null
  Set-Content -LiteralPath "$other\holiday.txt" 'mine'
  $rights = (Get-Acl -LiteralPath "$other\holiday.txt").Sddl
  $code = Invoke-Setup $Setup @("/DATA=`"$other`"")
  Check 'folder with other files as data folder: setup refuses' ($code -ne 0 -and -not (Get-Service Layerholm -ErrorAction SilentlyContinue)) "(exit $code)"
  Check 'folder with other files as data folder: untouched' ((Get-Acl -LiteralPath "$other\holiday.txt").Sddl -eq $rights)

  # the most important part: data of a real installation survive update and new installation, for every access choice
  foreach ($choice in 'library', 'locked', 'open') {
    foreach ($place in @($Data, (Join-Path $script:OddRoot 'Daten'))) {
      $label = "kept data ($choice, $(if ($place -eq $Data) { 'default folder' } else { 'own folder' }))"
      Reset-Machine
      $more = @("/ACCESS=$choice", "/DATA=`"$place`"")
      Invoke-Setup $Setup $more | Out-Null
      Check "${label}: test account created" ((New-TestAccount 3000 $place) -eq 200)
      Set-Content -LiteralPath "$place\sentinel.txt" 'keep me'
      $code = Invoke-Setup $Setup
      Check "${label}: update keeps the account" ($code -eq 0 -and (Test-Path -LiteralPath "$place\sentinel.txt") -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200 -and -not (Get-AuthState).setup) "(exit $code)"
      Invoke-Uninstall $App
      $code = Invoke-Setup $Setup $more
      Check "${label}: new installation keeps the account" ($code -eq 0 -and (Test-Path -LiteralPath "$place\sentinel.txt") -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200 -and -not (Get-AuthState).setup) "(exit $code)"
      Check "${label}: nothing was moved aside" (@(Get-ChildItem -LiteralPath (Split-Path $place) -Directory -Filter '*.fremd-*').Count -eq 0)
      if ($choice -eq 'open') {
        $who = @(Get-OthersWrite $place | Where-Object { $_ -in 'S-1-5-32-545', 'S-1-5-11', 'S-1-1-0' }) + @(Get-OthersWrite "$place\layerholm.db" | Where-Object { $_ -in 'S-1-5-32-545', 'S-1-5-11', 'S-1-1-0' })
        Check "${label}: users may read but not change" ($who.Count -eq 0 -and (Test-Ace (Get-Aces "$place\layerholm.db") 'S-1-5-32-545' 'Allow' 'Read')) "($($who -join ', '))"
      } else { Test-AccessRights $label $place $(if ($choice -eq 'library') { 0 } else { 1 }) }
    }
  }

  # links: into the data folder they are not followed; a link of a normal user where the setup sets rights is removed
  Reset-Machine
  Invoke-Setup $Setup | Out-Null
  $target = New-Bystander 'link target'
  $before = Get-Rights $target
  Stop-Service Layerholm -Force
  New-Item -ItemType Junction -Path "$Data\inner link" -Target $target | Out-Null
  New-Item -ItemType Directory -Force "$Data\printfiles\sub" | Out-Null
  New-Item -ItemType Junction -Path "$Data\printfiles\sub\inner link" -Target $target | Out-Null
  Set-Content -LiteralPath "$Data\printfiles\sub\planted.txt" 'planted'
  & icacls.exe "$Data\printfiles\sub\planted.txt" /grant '*S-1-1-0:F' /Q | Out-Null
  Remove-Item -LiteralPath "$Data\library" -Recurse -Force
  New-Item -ItemType Junction -Path "$Data\library" -Target $target | Out-Null
  & icacls.exe "$Data\library" /setowner '*S-1-5-32-545' /L /Q | Out-Null
  $code = Invoke-Setup $Setup
  Check 'links in the data folder: setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'links in the data folder: files behind them unchanged' ((Get-Rights $target) -eq $before)
  Check 'links in the data folder: a file deep inside loses its own entry' (-not (Test-Ace (Get-Aces "$Data\printfiles\sub\planted.txt") 'S-1-1-0' 'Allow' ''))
  Check 'link of a normal user at the library: replaced by a real folder' ((Test-Path -LiteralPath "$Data\library") -and -not ((Get-Item -LiteralPath "$Data\library" -Force).Attributes -band [IO.FileAttributes]::ReparsePoint))
  # a library an administrator moved with a symbolic link: stays, and the folder behind it keeps its rights
  Stop-Service Layerholm -Force
  Remove-Item -LiteralPath "$Data\library" -Recurse -Force
  New-Item -ItemType SymbolicLink -Path "$Data\library" -Target $target | Out-Null
  $before = (Get-Acl -LiteralPath $target).Sddl
  $code = Invoke-Setup $Setup
  Check 'library behind a link of an administrator: link stays, rights behind it unchanged' ($code -eq 0 -and (Get-Acl -LiteralPath $target).Sddl -eq $before -and
    [bool]((Get-Item -LiteralPath "$Data\library" -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) "(exit $code)"
  Stop-Service Layerholm -Force
  [IO.Directory]::Delete("$Data\library")
  foreach ($link in "$Data\inner link", "$Data\printfiles\sub\inner link") { if (Test-Path -LiteralPath $link) { [IO.Directory]::Delete($link) } }
}

. (Join-Path $PSScriptRoot 'setup-check-gui.ps1')
. (Join-Path $PSScriptRoot 'setup-check-helper.ps1')
. (Join-Path $PSScriptRoot 'setup-check-https.ps1')

# ---- run ----
$blocks = [ordered]@{ fresh = 'Test-Fresh'; update = 'Test-Update'; rollback = 'Test-Rollback'; older = 'Test-Older'; scope = 'Test-Scope'
  folder = 'Test-Folder'; gateway = 'Test-Gateway'; planted = 'Test-Planted'; uninstall = 'Test-Uninstall'; legacy = 'Test-Legacy'
  programrights = 'Test-ProgramRights'; datafolder = 'Test-DataFolder'; https = 'Test-Https'; helper = 'Test-Helper'; gui = 'Test-Gui' }
# "-File" passes "a,b" as one text. Chosen blocks run in the order they were given, a name that does not exist counts as failed.
$chosen = @($Only | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$order = if ($chosen.Count) { $chosen } else { @($blocks.Keys) }
foreach ($name in $order) {
  if ($name -eq 'gui' -and -not $Gui) { Write-Output 'SKIP   gui: no -Gui'; continue }
  Write-Output "== $name"
  try { & $blocks[$name] } catch { $script:Failed++; Write-Output "FEHLER ${name}: stopped by an error: $($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))" }
}
if (-not $chosen.Count) { Reset-Machine }
Write-Output "RESULT $($script:Failed) failed"
exit $script:Failed
