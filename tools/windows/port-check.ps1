# Does another program listen on the port already? Used by the setup (https.iss) before anything is changed.
# The running service of Layerholm does not count, it is replaced. Nothing is changed.
# Exit code: 0 = free (or only Layerholm), 3 = taken by another program, 4 = cannot be checked.
param(
  [Parameter(Mandatory)] [int]$Port,
  [int]$ServicePid = -1   # process of the service; -1 = ask Windows
)
$ErrorActionPreference = 'Stop'
try {
  $listeners = @(Get-NetTCPConnection -State listen | Where-Object { $_.LocalPort -eq $Port })
  if (-not $listeners.Count) { exit 0 }
  if ($ServicePid -lt 0) {
    $service = Get-CimInstance Win32_Service -Filter "Name='Layerholm'"
    $ServicePid = if ($service) { [int]$service.ProcessId } else { 0 }
  }
  foreach ($owner in @($listeners | ForEach-Object { [int]$_.OwningProcess } | Sort-Object -Unique)) {
    # the service shell starts the app as its child process
    $parent = [int](Get-CimInstance Win32_Process -Filter "ProcessId=$owner").ParentProcessId
    if ($ServicePid -le 0 -or ($owner -ne $ServicePid -and $parent -ne $ServicePid)) { exit 3 }
  }
  exit 0
} catch {
  Write-Output $_.Exception.Message
  exit 4
}
