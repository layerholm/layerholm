# Layerholm setup: checks and secures the program folder and the data folder (S13B-2, -3). Called by layerholm.iss, never by hand.
# Nothing is ever deleted except a junction or link that a non-administrator made (the link itself, never its target).
#   -Mode program  -Path <app>            a folder for a new installation: 0 = usable, 3 = holds files that other users may change,
#                                         1 = could not be looked at
#   -Mode data     -Path <data> [-Existing] [-Default <folder>] [-Profile <folder>] [-Out <file>]
#                                         a data folder the setup has not used before: 0 = usable, 3 = refused (holds other files, or a drive root),
#                                         10 = a folder that no administrator owns was renamed aside (new path in -Out), 1 = that rename failed
#                                         -Existing (update with another data folder): only refuse, never move anything
#   -Mode lock     -Path <app> [-Keep <data>]   program folder: only SYSTEM and administrators may change it, users and services may read and run
#   -Mode reset    -Path <folder>         everything inside belongs to the administrators and only inherits rights; links are not entered
#   -Mode parents  -Path <app>            may others rename or delete a folder above? Then they could put their own program in its place, which the
#                                         update helper would start as SYSTEM: 0 = no, 3 = yes, 4 = the folder or one above is a link, 1 = could not be looked at (no NTFS)
#   -Mode readable -Path <file>           may the service of Layerholm (LocalService with its own SID) read this file? 0 = yes, 3 = no
#   -Mode links    -Path <data>           removes links a non-administrator put where the setup sets rights or copies (library, print folder, gateway key)
param(
  [Parameter(Mandatory)] [ValidateSet('program', 'data', 'lock', 'reset', 'links', 'parents', 'readable', 'shared')] [string]$Mode,
  [Parameter(Mandatory)] [string]$Path,
  [switch]$Existing,
  [string]$Default = '',
  [string]$ProfileDir = '',
  [string]$Keep = '',
  [string]$Out = ''
)
$ErrorActionPreference = 'Stop'
$Administrators = 'S-1-5-32-544'
$Users = 'S-1-5-32-545'
$System = 'S-1-5-18'
$TrustedInstaller = 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'

# SIDs that may own a folder of Layerholm: SYSTEM, the administrators group and its members, TrustedInstaller and the account running the setup
function Get-TrustedSids {
  $sids = @($System, $Administrators, $TrustedInstaller, [Security.Principal.WindowsIdentity]::GetCurrent().User.Value)
  try {
    $name = (New-Object Security.Principal.SecurityIdentifier($Administrators)).Translate([Security.Principal.NTAccount]).Value.Split('\')[-1]
    foreach ($member in ([ADSI]"WinNT://./$name,group").Invoke('Members')) {
      $bytes = $member.GetType().InvokeMember('objectSid', 'GetProperty', $null, $member, $null)
      $sids += (New-Object Security.Principal.SecurityIdentifier($bytes, 0)).Value
    }
  } catch { Write-Output "administrators group not readable: $($_.Exception.Message)" }
  return $sids
}

# Owner of the entry itself. For a junction or link the owner of the LINK counts, not of its target (dir /q lists the entry).
function Get-OwnerSid([string]$entry) {
  $item = Get-Item -LiteralPath $entry -Force
  if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    return (Get-Acl -LiteralPath $entry).GetOwner([Security.Principal.SecurityIdentifier]).Value
  }
  if (-not ('LayerholmLink' -as [type])) {
    Add-Type -Name LayerholmLink -Namespace '' -MemberDefinition @'
[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr sa, uint disposition, uint flags, IntPtr template);
[DllImport("advapi32.dll")] public static extern uint GetSecurityInfo(IntPtr handle, int type, int info, out IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl, out IntPtr descriptor);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
'@
  }
  # read-control access, all shares, open an existing entry, backup and open-reparse-point flags: the link, not what it points to
  $handle = [LayerholmLink]::CreateFileW($item.FullName, 0x20000, 7, [IntPtr]::Zero, 3, 0x02200000, [IntPtr]::Zero)
  if ($handle -eq [IntPtr](-1)) { return '' }
  try {
    $owner = [IntPtr]::Zero; $descriptor = [IntPtr]::Zero
    if ([LayerholmLink]::GetSecurityInfo($handle, 1, 1, [ref]$owner, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [ref]$descriptor) -ne 0) { return '' }
    return (New-Object Security.Principal.SecurityIdentifier($owner)).Value
  } finally { [void][LayerholmLink]::CloseHandle($handle) }
}

function Test-Link([string]$entry) { [bool]((Get-Item -LiteralPath $entry -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) }

# Removes the link itself; what it points to stays untouched
function Remove-Link([string]$entry) {
  if ((Get-Item -LiteralPath $entry -Force).PSIsContainer) { [IO.Directory]::Delete($entry) } else { [IO.File]::Delete($entry) }
  Write-Output "link removed: $entry"
}

# May somebody else than SYSTEM, administrators and TrustedInstaller add or change something in the folder?
function Test-OthersWrite([string]$folder) {
  # write data, append, delete child, delete, change rights, take ownership, generic write, generic all
  $write = 0x2 -bor 0x4 -bor 0x40 -bor 0x10000 -bor 0x40000 -bor 0x80000 -bor 0x40000000 -bor 0x10000000
  $rules = (Get-Acl -LiteralPath $folder).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -ne 'Allow') { continue }
    if ($rule.IdentityReference.Value -in $System, $Administrators, $TrustedInstaller, 'S-1-3-0') { continue }   # S-1-3-0: creator owner
    if (([int]$rule.FileSystemRights) -band $write) { return $true }
  }
  return $false
}

function Test-Empty([string]$folder) { -not (Get-ChildItem -LiteralPath $folder -Force | Select-Object -First 1) }

# Windows takes a moment to delete a folder (the version before was just uninstalled); until then every look at it fails with "access denied".
# Look again for up to ten seconds, then the error counts.
function Invoke-Settled([scriptblock]$look) {
  for ($try = 1; $try -lt 20; $try++) {
    try { return (& $look) } catch { Start-Sleep -Milliseconds 500 }
  }
  return (& $look)
}

function Test-ProgramFolder([string]$folder) {
  if (-not (Test-Path -LiteralPath $folder)) { return 0 }
  $trusted = (Get-TrustedSids) -contains (Get-OwnerSid $folder)
  if (Test-Link $folder) { if ($trusted) { return 0 } else { return 3 } }
  if (Test-Empty $folder) { return 0 }
  if ($trusted -and -not (Test-OthersWrite $folder)) { return 0 }
  return 3
}

# May somebody else than SYSTEM, administrators and TrustedInstaller put another folder in the place of this one (rename or delete it, or give
# themselves the right to)? For a drive only its entries count, a drive itself cannot be renamed. What only the entries inside inherit does not count,
# unless the setup still has to create the folder below: then exactly that counts.
function Test-OthersReplace([string]$folder, [bool]$creates) {
  # delete child, change rights, take ownership, generic all; for a folder also: delete
  $mask = 0x40 -bor 0x40000 -bor 0x80000 -bor 0x10000000
  if ($creates -or (Split-Path -Parent $folder)) { $mask = $mask -bor 0x10000 }
  $acl = Get-Acl -LiteralPath $folder
  if ((Get-TrustedSids) -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value) { return $true }
  foreach ($rule in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    if ($rule.AccessControlType -ne 'Allow' -or $rule.IdentityReference.Value -in $System, $Administrators, $TrustedInstaller, 'S-1-3-0') { continue }
    $here = -not ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)
    $below = $creates -and ($rule.InheritanceFlags -band [Security.AccessControl.InheritanceFlags]::ContainerInherit)
    if (-not $here -and -not $below) { continue }
    if (([int]$rule.FileSystemRights) -band $mask) { return $true }
  }
  return $false
}

function Test-Parents([string]$folder) {
  $creates = $false
  # a link shows a folder that may lie anywhere, its own parents are not looked at
  if ((Test-Path -LiteralPath $folder) -and (Test-Link $folder)) { return 4 }
  for ($above = Split-Path -Parent $folder; $above; $above = Split-Path -Parent $above) {
    if (-not (Test-Path -LiteralPath $above)) { $creates = $true; continue }
    if (Test-Link $above) { return 4 }
    if (Test-OthersReplace $above $creates) { Write-Output "others may replace: $above" | Out-Host; return 3 }
    $creates = $false
  }
  return 0
}

# Does the folder hold data of Layerholm (also of an earlier version)?
function Test-LayerholmData([string]$folder) {
  if (Get-ChildItem -LiteralPath $folder -Force -File -Filter '*.db' | Select-Object -First 1) { return $true }
  foreach ($name in 'backups', 'library', 'printfiles', 'bibliothek', 'druckdateien', 'setup-code.txt') {
    if (Test-Path -LiteralPath (Join-Path $folder $name)) { return $true }
  }
  return $false
}

# Renames the folder (or the link) to a free name beside it; nothing is deleted
function Move-Aside([string]$folder) {
  $leaf = Split-Path -Leaf $folder
  $name = "$leaf.fremd-$(Get-Date -Format yyyyMMddHHmmss)"
  $target = Join-Path (Split-Path -Parent $folder) $name
  if (Test-Link $folder) { [IO.Directory]::Move($folder, $target) } else { Rename-Item -LiteralPath $folder -NewName $name }
  if ($Out) { [IO.File]::WriteAllText($Out, $target) }
  Write-Output "moved aside: $folder -> $target"
}

function Test-DataFolder([string]$folder) {
  if ($folder.TrimEnd('\') -match '^[A-Za-z]:$') { return 3 }   # a whole drive
  if (-not (Test-Path -LiteralPath $folder)) { return 0 }
  $trusted = (Get-TrustedSids) -contains (Get-OwnerSid $folder)
  # the profile of the installing user: only that user and administrators can put something there
  if ($ProfileDir -and $folder.StartsWith($ProfileDir.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { $trusted = $true }
  $isDefault = $Default -and ($folder.TrimEnd('\') -ieq $Default.TrimEnd('\'))
  $link = Test-Link $folder
  if (-not $link -and (Test-Empty $folder)) { return 0 }
  $ours = $isDefault -or (Test-LayerholmData $folder)
  if (-not $ours) { if ($link -and $trusted) { return 0 } else { return 3 } }
  if ($trusted -or $Existing) { return 0 }
  try { Move-Aside $folder | Out-Host; return 10 } catch { Write-Output "rename failed: $($_.Exception.Message)" | Out-Host; return 1 }
}

# SIDs in the token of the service "Layerholm": Everyone, authenticated users, users, LocalService, services, local logon and its own SID
function Get-ServiceSids {
  $own = [regex]::Match((& "$env:SystemRoot\System32\sc.exe" showsid Layerholm | Out-String), 'S-1-5-80-[0-9-]+').Value
  return @('S-1-1-0', 'S-1-5-11', $Users, 'S-1-5-19', 'S-1-5-6', 'S-1-2-0', $own)
}

# May the service read the file? Only the rights of the file count (every account may pass through folders). The entries stand in the order
# in which Windows reads them: the first one that names "read data" decides. Nothing is changed.
function Test-ServiceReads([string]$file, [string[]]$mine = (Get-ServiceSids)) {
  # read data, generic read, generic all
  $read = 0x1 -bor 0x80000000 -bor 0x10000000
  foreach ($rule in (Get-Acl -LiteralPath $file).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    if ($mine -notcontains $rule.IdentityReference.Value -or -not (([int]$rule.FileSystemRights) -band $read)) { continue }
    if ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) { continue }
    if ($rule.AccessControlType -eq 'Allow') { return 0 } else { return 3 }
  }
  return 3
}

# May every account of the PC read the file: "Everyone", "Authenticated Users" or "Users"? (exit code 3 = yes)
function Test-Shared([string]$file) {
  foreach ($group in 'S-1-1-0', 'S-1-5-11', $Users) { if ((Test-ServiceReads $file @($group)) -eq 0) { return 3 } }
  return 0
}

# Owner = administrators and inherited rights only, for one entry or for "<folder>\*". With /L a junction or link is changed itself,
# never what it points to. Never with /T: that goes into junctions and changes the files behind them, /L does not stop it.
function Set-Inherited([string]$target) {
  $bad = 0
  & "$env:SystemRoot\System32\icacls.exe" $target /setowner "*$Administrators" /C /L /Q | Out-Host
  if ($LASTEXITCODE -ne 0) { $bad = $LASTEXITCODE }
  & "$env:SystemRoot\System32\icacls.exe" $target /reset /C /L /Q | Out-Host
  if ($LASTEXITCODE -ne 0) { $bad = $LASTEXITCODE }
  return $bad
}

# Set-Inherited for everything inside a folder, level by level. A level is closed before its subfolders are looked at, so
# nobody can swap a subfolder for a junction in between.
function Reset-Inside([string]$folder) {
  if (Test-Empty $folder) { return 0 }
  $bad = Set-Inherited "$folder\*"
  foreach ($dir in Get-ChildItem -LiteralPath $folder -Force -Directory) {
    if (Test-Link $dir.FullName) { continue }
    # a folder that cannot be read (path too long) must not keep the folders after it from being closed
    try { $code = Reset-Inside $dir.FullName } catch { Write-Output "not reset: $($dir.FullName): $($_.Exception.Message)" | Out-Host; $code = 1 }
    if ($code -ne 0) { $bad = $code }
  }
  return $bad
}

# Exactly these three entries, inherited ones off; one step, so that there is no moment with inherited rights
function Set-RootRights([string]$folder) {
  New-Item -ItemType Directory -Force $folder | Out-Null
  $acl = New-Object Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  $acl.SetOwner((New-Object Security.Principal.SecurityIdentifier($Administrators)))
  foreach ($pair in @(@($System, 'FullControl'), @($Administrators, 'FullControl'), @($Users, 'ReadAndExecute'))) {
    $sid = New-Object Security.Principal.SecurityIdentifier($pair[0])
    $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid, $pair[1], 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
  }
  [IO.Directory]::SetAccessControl($folder, $acl)
}

function Set-ProgramRights([string]$folder) {
  Set-RootRights $folder
  $trusted = Get-TrustedSids
  $data = $Keep.TrimEnd('\')
  $bad = 0
  foreach ($item in Get-ChildItem -LiteralPath $folder -Force) {
    # the data folder has its own rights ([Run] of the setup), also when somebody put it inside the program folder
    if ($data -and ($data -ieq $item.FullName -or $data.StartsWith($item.FullName + '\', [StringComparison]::OrdinalIgnoreCase))) { continue }
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      if ($trusted -notcontains (Get-OwnerSid $item.FullName)) { Remove-Link $item.FullName }
      continue
    }
    $code = Set-Inherited $item.FullName
    if ($code -ne 0) { $bad = $code }
    if ($item.PSIsContainer) { $code = Reset-Inside $item.FullName; if ($code -ne 0) { $bad = $code } }
  }
  return $bad
}

switch ($Mode) {
  'program' { $code = Invoke-Settled { Test-ProgramFolder $Path } }
  'data' { $code = Invoke-Settled { Test-DataFolder $Path } }
  'lock' { $code = Set-ProgramRights $Path }
  'reset' { $code = Reset-Inside $Path }
  'parents' { $code = Test-Parents $Path }
  'readable' { $code = Test-ServiceReads $Path }
    'shared' { $code = Test-Shared $Path }
  'links' {
    $code = 0
    $trusted = Get-TrustedSids
    # an administrator may have moved these to another drive; nobody has a reason to put a link in the place of the files
    $folders = 'library', 'bibliothek', 'printfiles', 'druckdateien'
    foreach ($name in 'library', 'bibliothek', 'printfiles', 'druckdateien', 'gateway-key.json', 'pforte-schluessel.json', 'listen-reset.flag') {
      $entry = Join-Path $Path $name
      if ((Test-Path -LiteralPath $entry) -and (Test-Link $entry) -and ($name -notin $folders -or $trusted -notcontains (Get-OwnerSid $entry))) { Remove-Link $entry }
    }
  }
}
# functions print with Out-Host; the last value is the exit code
exit @($code)[-1]
