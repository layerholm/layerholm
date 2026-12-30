# Sets up or removes the update helper (task "Layerholm-Update"). Called by layerholm.iss, never by hand.
#   -Mode install   the task runs update-helper\run.mjs as SYSTEM. It has no trigger: only administrators and the service of the app may start it, and the
#                   service may change nothing about it. Writes update-state\helper.json, which tells the app that the helper is there, and
#                   the mark of this choice: with a new mark the app switches on „Updates auf Klick einspielen“ once. An update keeps the mark.
#   -Mode remove    removes the task and what the helper wrote. Works too when nothing is there.
# Exit code: 0 = done, 1 = failed (nothing half: the app then finds no helper.json).
param([Parameter(Mandatory)] [ValidateSet('install', 'remove')] [string]$Mode)
$ErrorActionPreference = 'Stop'
$Name = 'Layerholm-Update'
$Helper = $PSScriptRoot
$State = Join-Path (Split-Path $Helper -Parent) 'update-state'
$Info = Join-Path $State 'helper.json'

# The account that may start the task: the service itself (NT SERVICE\Layerholm). Without a service SID it is LocalService, as with the data folder.
function Get-ServiceSid {
  if ((& "$env:SystemRoot\System32\sc.exe" qsidtype Layerholm | Out-String) -notmatch 'UNRESTRICTED') { return 'S-1-5-19' }
  return (New-Object Security.Principal.NTAccount('NT SERVICE\Layerholm')).Translate([Security.Principal.SecurityIdentifier]).Value
}

# What the helper writes is for administrators and the app: it says when Layerholm is printing and which folders it uses
function Set-StateRights([string]$sid) {
  & "$env:SystemRoot\System32\icacls.exe" $State /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' "*${sid}:(OI)(CI)RX" /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "rights of $State not set ($LASTEXITCODE)" }
}

function Get-TaskXml {
  $node = [Security.SecurityElement]::Escape((Join-Path $Helper 'node.exe'))
  $script = [Security.SecurityElement]::Escape((Join-Path $Helper 'run.mjs'))
  return @"
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Spielt eine neue Version von Layerholm ein, wenn du in der App auf Update starten tippst.</Description></RegistrationInfo>
  <Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <ExecutionTimeLimit>PT1H</ExecutionTimeLimit>
    <Priority>6</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>"$node"</Command><Arguments>"$script"</Arguments><WorkingDirectory>$([Security.SecurityElement]::Escape($Helper))</WorkingDirectory></Exec></Actions>
</Task>
"@
}

# The mark of the last choice: from here, or from the program folder the task of an earlier installation still points to
function Get-Mark {
  $files = @($Info)
  foreach ($task in @($root.GetTasks(1) | Where-Object { $_.Name -eq $Name })) {
    $folder = @($task.Definition.Actions | ForEach-Object { $_.WorkingDirectory })[0]
    if ($folder) { $files += Join-Path (Split-Path $folder -Parent) 'update-state\helper.json' }
  }
  foreach ($file in $files) {
    if (-not (Test-Path -LiteralPath $file)) { continue }
    $mark = [regex]::Match([IO.File]::ReadAllText($file), '"chosen":"([0-9a-f]{32})"').Groups[1].Value
    if ($mark) { return $mark }
  }
}

$service = New-Object -ComObject 'Schedule.Service'
$service.Connect()
$root = $service.GetFolder('\')
if ($Mode -eq 'remove') {
  if (Test-Path -LiteralPath $Info) { Remove-Item -LiteralPath $Info -Force }
  if (@($root.GetTasks(1) | Where-Object { $_.Name -eq $Name }).Count) { $root.DeleteTask($Name, 0) }
  if (Test-Path -LiteralPath $State) { Remove-Item -LiteralPath $State -Recurse -Force }
  exit 0
}
$chosen = Get-Mark
if (-not $chosen) { $chosen = [guid]::NewGuid().ToString('N') }
if (Test-Path -LiteralPath $Info) { Remove-Item -LiteralPath $Info -Force }
# full access for SYSTEM and administrators, read and start for the service of the app; 6 = create or update, 5 = service account
$rights = "O:BAG:SYD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;$(Get-ServiceSid))"
[void]$root.RegisterTask($Name, (Get-TaskXml), 6, $null, $null, 5, $rights)
New-Item -ItemType Directory -Force $State | Out-Null
Set-StateRights (Get-ServiceSid)
$key = [bool](Select-String -LiteralPath (Join-Path $Helper 'release-signers') -Pattern '^[^#\s]' -Quiet)
[IO.File]::WriteAllText($Info, "{""protocol"":1,""key"":$($key.ToString().ToLower()),""chosen"":""$chosen""}`n", (New-Object Text.UTF8Encoding($false)))
