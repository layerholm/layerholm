# Layerholm (Windows setup): show the set-up code for the first account and copy it to the clipboard.
# Start: the Start menu entry "Layerholm Einrichtungscode". Asks for administrator rights (the code file is readable only for
# administrators, and a double click on it is not enough). It never starts a browser: that would run it with administrator rights.
# Tests (tests/unit/windows-setup-code.test.mjs) pass the folders with the parameters below.
param(
  [string]$Program = $PSScriptRoot,   # install folder (contains layerholm-service.xml)
  [string]$Data = ''                  # data folder; default: DATA_DIR from layerholm-service.xml
)
$ErrorActionPreference = 'Stop'
$Interactive = -not $PSBoundParameters.ContainsKey('Program')
# Wait for Enter so that the window does not vanish with the message
function Wait-End { if ($Interactive) { try { Read-Host 'Enter zum Schließen' | Out-Null } catch { } } }

if ($Interactive -and -not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  try { Start-Process "$([Environment]::SystemDirectory)\WindowsPowerShell\v1.0\powershell.exe" -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"") }
  catch { Write-Host 'Ohne Administratorrechte lässt sich der Code nicht lesen. Öffne den Eintrag noch einmal und bestätige die Abfrage mit Ja.'; Wait-End; exit 1 }
  exit 0
}

# Value of <env name="..."> in the WinSW service file, or '' if missing
function Get-XmlEnv([string]$xmlFile, [string]$name) {
  if (-not (Test-Path -LiteralPath $xmlFile)) { return '' }
  $m = [regex]::Match([IO.File]::ReadAllText($xmlFile), '<env name="' + [regex]::Escape($name) + '" value="([^"]*)"')
  if (-not $m.Success) { return '' }
  return $m.Groups[1].Value.Replace('&lt;', '<').Replace('&gt;', '>').Replace('&quot;', '"').Replace('&apos;', "'").Replace('&amp;', '&')
}

$xml = Join-Path $Program 'layerholm-service.xml'
if (-not $Data) { $Data = Get-XmlEnv $xml 'DATA_DIR' }
if (-not $Data) { Write-Host "Den Datenordner kenne ich nicht ($xml fehlt oder ist unvollständig). Führe das Setup noch einmal aus."; Wait-End; exit 1 }
$port = Get-XmlEnv $xml 'PORT'; if (-not $port) { $port = '3000' }

# Ask first: the app writes a missing code file again, and a left-over file must not pass for a valid code
$state = $null
try { $state = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$port/api/auth/state").Content | ConvertFrom-Json } catch { }
if ($state -and $state.setup -eq $false) {
  Write-Host 'Es gibt schon ein Konto. Du brauchst keinen Einrichtungscode mehr.'
  Write-Host 'Öffne Layerholm über das Startmenü und melde dich an.'
  Wait-End; exit 0
}
$code = ''
try { $code = ([IO.File]::ReadAllText((Join-Path $Data 'setup-code.txt'))).Trim() } catch { }
if ($code -notmatch '^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$') {
  if (-not $state) {
    Write-Host 'Layerholm läuft nicht. Starte den PC neu und öffne den Eintrag dann noch einmal.'
  } elseif ($state.setup_code) {
    Write-Host "Den Code kann ich nicht lesen. Er sollte in $Data\setup-code.txt stehen. Starte den PC neu und versuche es noch einmal."
  } else {
    Write-Host 'Layerholm verlangt keinen Einrichtungscode. Öffne Layerholm über das Startmenü und leg dein Konto an.'
  }
  Wait-End; exit 1
}

Write-Host ''
Write-Host "    Einrichtungscode:  $code" -ForegroundColor Green
Write-Host ''
try { Set-Clipboard -Value $code; Write-Host 'Der Code ist kopiert. Füge ihn im Browser mit Strg+V ein.' }
catch { Write-Host 'Das Kopieren hat nicht geklappt. Tippe den Code im Browser ab.' }
if ($state) { Write-Host 'Öffne dafür Layerholm über das Startmenü.' }
else { Write-Host 'Layerholm antwortet gerade nicht. Starte den PC neu und öffne dann Layerholm über das Startmenü.' }
Wait-End
