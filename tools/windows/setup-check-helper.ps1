# Block "helper" of setup-check.ps1: the update helper with a real click in the app, a real scheduled task and a real setup. Dot-sourced by setup-check.ps1.
# GitHub is played by setup-check-release.mjs on 127.0.0.1 with a key that exists only during the check. No request leaves the VM.
$HelperPort = 3999
$TaskName = 'Layerholm-Update'
$HelperFolder = Join-Path $App 'update-helper'
$HelperState = Join-Path $App 'update-state'

function Get-HelperTask { Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue }
function Get-HelperStatus { try { Get-Content -LiteralPath "$HelperState\status.json" -Raw -ErrorAction Stop | ConvertFrom-Json } catch { $null } }

# Offer this setup as a newer release. The program runs with a copy of node.exe, the installed one is replaced during the update.
function Start-Release($Exe, [string]$Damaged = '') {
  Stop-Release
  Copy-Item -LiteralPath "$App\runtime\node.exe" (Join-Path $Work 'release-node.exe') -Force
  $script:ReleaseTag = 'v' + ([Diagnostics.FileVersionInfo]::GetVersionInfo($Exe).ProductVersion.Trim() -replace '^(\d+)-(\d+)-(\d+(-\d+)?).*$', '$1.$2.$3')
  if ($script:ReleaseTag -notmatch '^v\d{4}\.\d{1,2}\.\d{1,2}') { throw "the setup carries no version with a date ($script:ReleaseTag): build it with setup-check-build.ps1" }
  $out = Join-Path $Work 'release.txt'
  Remove-Item -LiteralPath $out -ErrorAction SilentlyContinue
  $list = @("`"$PSScriptRoot\setup-check-release.mjs`"", "`"$HelperFolder`"", "`"$Exe`"", $script:ReleaseTag, $HelperPort, $Damaged) | Where-Object { $_ }
  $script:Release = Start-Process -FilePath (Join-Path $Work 'release-node.exe') -ArgumentList $list -RedirectStandardOutput $out -PassThru -WindowStyle Hidden
  if (-not (Wait-Until { (Get-Content -LiteralPath $out -ErrorAction SilentlyContinue) -contains 'ready' } 30)) { throw 'stand-in for the release does not start' }
}
function Stop-Release { if ($script:Release -and -not $script:Release.HasExited) { $script:Release.Kill(); $script:Release.WaitForExit() }; $script:Release = $null }

# Make the installed version look older and let the app ask the stand-in; the service reads both at its start
function Set-OlderVersion {
  Stop-Service Layerholm -Force
  Set-Content -LiteralPath "$App\app\VERSION" '2026-01-01 (older)' -Encoding ASCII
  $xml = [IO.File]::ReadAllText("$App\layerholm-service.xml")
  if ($xml -notmatch 'LAYERHOLM_UPDATE_URL') {
    $xml = $xml.Replace('<env name="PORT"', "<env name=""LAYERHOLM_UPDATE_URL"" value=""http://127.0.0.1:$HelperPort/api/latest""/><env name=""PORT""")
    [IO.File]::WriteAllText("$App\layerholm-service.xml", $xml, (New-Object Text.UTF8Encoding($true)))
  }
  Start-Service Layerholm
  if ((Get-HttpStatus 'http://127.0.0.1:3000/health' 40) -ne 200) { throw 'app does not start with the older version' }
}

# The app as the browser uses it: one signed-in admin
$HelperLogin = @{ name = 'setupcheck'; password = [guid]::NewGuid().ToString('N') }
function Invoke-App($Method, $Route, $Body = $null, $More = @{}) {
  $headers = @{ Origin = 'http://127.0.0.1:3000' } + $More
  $call = @{ UseBasicParsing = $true; TimeoutSec = 90; Method = $Method; Uri = "http://127.0.0.1:3000/api/$Route"; Headers = $headers; WebSession = $script:Session }
  if ($null -ne $Body) { $call.ContentType = 'application/json'; $call.Body = ($Body | ConvertTo-Json -Depth 6) }
  # a refusal without the sentence of the app cannot be explained afterwards
  try { $answer = Invoke-WebRequest @call } catch {
    $said = ''
    if ($_.Exception.Response) { $said = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream(), [Text.Encoding]::UTF8)).ReadToEnd() }
    throw "$Method ${Route}: $($_.Exception.Message) $said"
  }
  return $answer.Content | ConvertFrom-Json
}
function New-HelperLogin {
  $script:Session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $code = [regex]::Match((Get-Content -LiteralPath "$Data\setup-code.txt" -Raw), '[A-Z0-9]{4}(-[A-Z0-9]{4})+').Value
  Invoke-App 'Post' 'auth/setup' $HelperLogin @{ 'x-setup-code' = $code } | Out-Null
  Invoke-App 'Put' 'settings' @{ ui = @{ features = @{ update_check = $true } } } | Out-Null
}

# Click „Update starten“ and wait until the helper has finished this run
function Invoke-Click($Seconds = 600, $During = $null) {
  $begin = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  Invoke-App 'Post' 'update/check' | Out-Null
  $script:Offer = Invoke-App 'Get' 'update'
  $answer = Invoke-App 'Post' 'update/install' @{ tag = $script:ReleaseTag }
  if ($During) { & $During }
  $null = Wait-Until { $s = Get-HelperStatus; $s -and $s.state -ne 'running' -and $s.finished -ge $begin } $Seconds
  $null = Wait-Until { (Get-HelperTask).State -ne 'Running' } 60
  return $answer
}
function Show-HelperLog { Get-Content -LiteralPath "$HelperState\update.log" -Encoding UTF8 -Tail 12 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "       $_" } }

# After a run: both services run themselves (a node.exe left alone would answer on the port as well), no step of the setup failed, and the
# services may write their logs. Keeps a copy of the logs, the uninstaller deletes them.
function Test-AfterRun($Label) {
  $script:HelperRun++
  Copy-Item -LiteralPath $HelperState (Join-Path $Work ("helper-{0:d2}" -f $script:HelperRun)) -Recurse -Force -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath "$HelperState\setup.log") { Check-Log "$HelperState\setup.log" $Label }
  Start-Sleep -Seconds 12
  foreach ($id in 'Layerholm', 'LayerholmGateway') {
    $svc = Get-CimInstance Win32_Service -Filter "Name='$id'"
    $child = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ParentProcessId -eq $svc.ProcessId })
    Check "${Label}: service $id runs with its program" ($svc.State -eq 'Running' -and $child.Count -eq 1) "($($svc.State), $($child.Count))"
  }
  $alone = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like "$App\runtime\*" }).Count
  Check "${Label}: no program is left alone" ($alone -eq 2) "($alone)"
  Check "${Label}: service may write its log" (Test-Ace (Get-Aces "$App\logs") (Get-Sid 'NT SERVICE\Layerholm') 'Allow' 'Modify') "($((Get-Aces "$App\logs") -join ' '))"
}

function Test-HelperRights {
  $task = Get-HelperTask
  Check 'helper: task runs as SYSTEM and has no trigger' ($task -and $task.Principal.UserId -in 'SYSTEM', 'S-1-5-18' -and -not $task.Triggers) "($($task.Principal.UserId), $($task.Triggers))"
  $service = New-Object -ComObject 'Schedule.Service'; $service.Connect()
  $sddl = $service.GetFolder('\').GetTask($TaskName).GetSecurityDescriptor(4)
  $acl = (New-Object Security.AccessControl.RawSecurityDescriptor($sddl)).DiscretionaryAcl
  $sid = Get-Sid 'NT SERVICE\Layerholm'
  $others = @($acl | Where-Object { $_.SecurityIdentifier.Value -notin 'S-1-5-18', 'S-1-5-32-544', $sid })
  # 0x000D0116: write, append, write attributes and extended attributes, delete, change rights or owner
  $own = @($acl | Where-Object { $_.SecurityIdentifier.Value -eq $sid })
  Check 'helper: the service may start the task, not change it' ($own.Count -eq 1 -and -not ($own[0].AccessMask -band 0x000D0116)) "($sddl)"
  Check 'helper: nobody else has rights on the task' (-not $others.Count) "($sddl)"
  foreach ($folder in $HelperFolder, $HelperState) {
    $write = @(Get-OthersWrite $folder)
    Check "helper: only administrators may change $(Split-Path $folder -Leaf)" (-not $write.Count) "($($write -join ', '))"
  }
}

function Test-Helper {
  Reset-Machine
  $code = Invoke-Setup $Setup
  Check 'helper: not set up without being asked' ($code -eq 0 -and -not (Get-HelperTask) -and -not (Test-Path -LiteralPath $HelperFolder)) "(exit $code)"
  $code = Invoke-Setup $Setup @('/TASKS=updatehelper,pforte')
  Check 'helper: setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'helper: app finds it with its key' ((Get-Content -LiteralPath "$HelperState\helper.json" -Raw) -match '"key":true')
  Check 'helper: the choice is marked for the app' ((Get-Content -LiteralPath "$HelperState\helper.json" -Raw) -match '"chosen":"[0-9a-f]{32}"')
  $mark = Get-Content -LiteralPath "$HelperState\helper.json" -Raw
  Check 'helper: the setup names its version' ([Diagnostics.FileVersionInfo]::GetVersionInfo($Setup).ProductVersion.Trim() -eq (Get-Content -LiteralPath "$App\app\VERSION" -TotalCount 1).Trim())
  # installed into another program folder: the mark comes along, so a feature switched off in the app stays off
  $moved = Join-Path $Work 'moved'
  New-Item -ItemType Directory -Force $moved | Out-Null
  Copy-Item -LiteralPath $HelperFolder (Join-Path $moved 'update-helper') -Recurse -Force
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$moved\update-helper\update-task.ps1" -Mode install
  Check 'helper: another program folder keeps the mark' ((Get-Content -LiteralPath "$moved\update-state\helper.json" -Raw -ErrorAction SilentlyContinue) -eq $mark)
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$HelperFolder\update-task.ps1" -Mode install
  Test-HelperRights
  New-HelperLogin
  Check 'helper: the tick switched on the feature in the app' ((Invoke-App 'Get' 'settings').ui.features.self_update -eq $true)

  # ---- the click: new version, everything chosen before stays ----
  Set-OlderVersion
  Start-Release $Setup
  $answer = Invoke-Click
  $s = Get-HelperStatus
  Check 'click: window offers the installation' ($script:Offer.install.mode -eq 'helper') "($($script:Offer.install | ConvertTo-Json -Compress))"
  Check 'click: app says it is waiting' ($answer.run.state -eq 'waiting')
  Check 'click: update succeeds' ($s.state -eq 'ok') "($($s | ConvertTo-Json -Compress))"
  if ($s.state -ne 'ok') { Show-HelperLog }
  Check 'click: new version is installed' ((Get-Content -LiteralPath "$App\app\VERSION" -TotalCount 1) -notmatch 'older')
  Check 'click: version before is app.old' ((Get-Content -LiteralPath "$App\app.old\VERSION" -TotalCount 1) -match 'older')
  Check 'click: app answers' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  Check 'click: app reports the success' ((Invoke-App 'Get' 'update/install').run.state -eq 'ok')
  Check 'click: gateway stays and answers' ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)
  Check 'click: helper stays set up' ((Get-HelperTask) -and (Test-Path -LiteralPath "$HelperState\helper.json"))
  Check 'click: an update keeps the mark of the choice' ((Get-Content -LiteralPath "$HelperState\helper.json" -Raw) -eq $mark)
  Check 'click: files of the helper are renewed' ((Get-Content -LiteralPath "$HelperFolder\source.mjs" -Raw) -match 'https://github.com/layerholm/layerholm')
  Check 'click: nothing is left behind' (-not (Test-Path -LiteralPath "$Data\update-request") -and -not (Get-ChildItem -LiteralPath $HelperState -Filter 'work-*'))

  Test-AfterRun 'click'

  # ---- refused: signature does not fit ----
  Set-OlderVersion
  Start-Release $Setup 'damaged'
  Invoke-Click | Out-Null
  $s = Get-HelperStatus
  Check 'wrong signature: refused, old version runs on' ($s.code -eq 'signature' -and (Get-Content -LiteralPath "$App\app\VERSION" -TotalCount 1) -match 'older' -and
    (Get-HttpStatus 'http://127.0.0.1:3000/health') -eq 200) "($($s | ConvertTo-Json -Compress))"
  Check 'second run: node.exe from before the update is gone' (-not (Test-Path -LiteralPath "$HelperFolder\node-old.exe"))

  # ---- the setup breaks off while it copies ----
  Start-Release $Setup
  Invoke-Click 600 {
    $null = Wait-Until { Test-Path -LiteralPath "$App\app\.setup-running" } 180
    Get-Process -Name 'Layerholm-Setup*' -ErrorAction SilentlyContinue | Stop-Process -Force
  } | Out-Null
  $s = Get-HelperStatus
  Check 'setup breaks off: helper brings the old version back' ($s.code -eq 'install' -and $s.rolled_back) "($($s | ConvertTo-Json -Compress))"
  if (-not $s.rolled_back) { Show-HelperLog }
  Check 'setup breaks off: old version answers' ((Get-Content -LiteralPath "$App\app\VERSION" -TotalCount 1) -match 'older' -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
  Check 'setup breaks off: gateway answers again' ((Get-HttpStatus 'http://127.0.0.1:3100/health' 30) -eq 200)

  Test-AfterRun 'setup breaks off'

  # ---- the setup breaks off while it sets up services and rights: the new program is complete, the old one has to come back all the same ----
  # without their own entries before the click: what is there afterwards, the helper has set
  & icacls.exe "$Data\gateway-key.json" /reset | Out-Null
  foreach ($folder in "$Data\library", "$Data\printfiles") { & icacls.exe $folder /remove:d 'NT SERVICE\LayerholmGateway' | Out-Null }
  Start-Release $Setup
  Invoke-Click 600 {
    $null = Wait-Until { -not (Get-Service Layerholm -ErrorAction SilentlyContinue) } 180
    $null = Wait-Until { [bool](Get-Service Layerholm -ErrorAction SilentlyContinue) } 180
    Get-Process -Name 'Layerholm-Setup*' -ErrorAction SilentlyContinue | Stop-Process -Force
  } | Out-Null
  $s = Get-HelperStatus
  Check 'setup breaks off late: helper brings the old version back' ($s.code -eq 'install' -and $s.rolled_back) "($($s | ConvertTo-Json -Compress))"
  Check 'setup breaks off late: no half-written file stays' (-not (Get-ChildItem -LiteralPath $App -Filter 'is-*.tmp'))
  Check 'setup breaks off late: old version is there' ((Get-Content -LiteralPath "$App\app\VERSION" -TotalCount 1) -match 'older')
  Test-AfterRun 'setup breaks off late'
  foreach ($folder in $Data, "$Data\library", "$Data\printfiles") {
    Check "setup breaks off late: gateway stays shut out of $(Split-Path $folder -Leaf)" (Test-Ace (Get-Aces $folder) (Get-Sid 'NT SERVICE\LayerholmGateway') 'Deny' '')
  }
  Check 'setup breaks off late: users may not read what the helper wrote' (-not (@(Get-Aces $HelperState) -match 'S-1-5-32-545')) "($((Get-Aces $HelperState) -join ' '))"
  $key = Get-Aces "$Data\gateway-key.json"
  Check 'setup breaks off late: the app may only read the key for the gateway' (($key.Count -eq 3) -and (Test-Ace $key (Get-Sid 'NT SERVICE\Layerholm') 'Allow' 'Read') -and
    -not (Test-Ace $key (Get-Sid 'NT SERVICE\Layerholm') 'Allow' 'Modify')) "($($key -join ' '))"

  # ---- the new version does not start ----
  if ($BrokenSetup) {
    Set-OlderVersion
    Start-Release $BrokenSetup
    Invoke-Click | Out-Null
    $s = Get-HelperStatus
    Check 'broken version: failed and rolled back' ($s.code -eq 'install' -and $s.rolled_back) "($($s | ConvertTo-Json -Compress))"
    if (-not $s.rolled_back) { Show-HelperLog }
    Check 'broken version: old version answers' ((Get-Content -LiteralPath "$App\app\VERSION" -TotalCount 1) -match 'older' -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200)
    Test-AfterRun 'broken version'
  } else { Write-Output 'SKIP   helper with a broken version: no -BrokenSetup' }
  Stop-Release

  # ---- away again: not chosen any more, then the uninstaller ----
  $code = Invoke-Setup $Setup @('/TASKS=pforte')
  Check 'helper not chosen any more: task and files are gone' ($code -eq 0 -and -not (Get-HelperTask) -and -not (Test-Path -LiteralPath $HelperFolder) -and -not (Test-Path -LiteralPath $HelperState)) "(exit $code)"
  Invoke-Setup $Setup @('/TASKS=updatehelper') | Out-Null
  Check 'helper chosen again: task is there' ([bool](Get-HelperTask))
  # another program folder without the helper: the task of the old folder goes, but only once the new version runs
  $other = Join-Path $script:OddRoot 'Programm'
  if ($BrokenSetup) {
    $code = Invoke-Setup $BrokenSetup @("/DIR=`"$other`"", '/TASKS=')
    Check 'other program folder, broken version: old task stays' ($code -eq 10 -and (Get-HelperTask)) "(exit $code)"
    # Windows now remembers the other folder and no helper, the click has to update the folder that runs
    Set-OlderVersion
    Start-Release $Setup
    Invoke-Click | Out-Null
    Stop-Release
    $s = Get-HelperStatus
    Check 'click after a folder change that was rolled back: the running folder is updated, helper stays' ($s.state -eq 'ok' -and (Get-HelperTask) -and
      (Get-Content -LiteralPath "$App\app\VERSION" -TotalCount 1) -notmatch 'older' -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200) "($($s | ConvertTo-Json -Compress))"
    if ($s.state -ne 'ok') { Show-HelperLog }
  }
  $code = Invoke-Setup $Setup @("/DIR=`"$other`"", '/TASKS=')
  Check 'other program folder without the helper: old task is gone' ($code -eq 0 -and -not (Get-HelperTask)) "(exit $code)"
  # C:\ lets every signed-in user change what lies in a new folder there, so they could rename the folder above
  $code = Invoke-Setup $Setup @("/DIR=`"$other`"", '/TASKS=updatehelper')
  Check 'folder above can be renamed by others: helper refused, app runs on' ($code -ne 0 -and -not (Get-HelperTask) -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200) "(exit $code)"
  Reset-Machine
  # the folder above does not exist yet: the setup would create it, open for everyone
  $code = Invoke-Setup $Setup @("/DIR=`"$(Join-Path $script:OddRoot 'Neu\Programm')`"", '/TASKS=updatehelper')
  Check 'folder above does not exist yet: helper refused, nothing installed' ($code -ne 0 -and -not (Get-HelperTask) -and -not (Get-Service Layerholm -ErrorAction SilentlyContinue)) "(exit $code)"
  Reset-Machine
  Invoke-Setup $Setup @('/TASKS=updatehelper') | Out-Null
  Check 'helper: users may not read what it wrote, the app may' (-not (@(Get-Aces $HelperState) -match 'S-1-5-32-545') -and (Test-Ace (Get-Aces $HelperState) (Get-Sid 'NT SERVICE\Layerholm') 'Allow' 'Read')) "($((Get-Aces $HelperState) -join ' '))"
  Invoke-Uninstall $App
  Check 'uninstall: task of the helper is gone' (-not (Get-HelperTask))
  Check 'uninstall: program folder is gone' (Wait-Until { -not (Test-Path -LiteralPath $App) } 30) "($((Get-ChildItem -LiteralPath $App -Recurse -ErrorAction SilentlyContinue | Select-Object -First 5 -ExpandProperty FullName) -join ', '))"
}
