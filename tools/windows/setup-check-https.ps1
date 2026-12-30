# Block "https" of setup-check.ps1: own HTTPS of the setup (off, on, kept at an update, wrong key, unreadable key, run out, firewall, removal).
# Dot-sourced by setup-check.ps1. The test certificates are made here, in memory and as files; nothing goes into a certificate store.
$TlsFolder = Join-Path $env:SystemDrive 'lh-setup-check-tls'
$TlsRule = 'Layerholm (HTTPS Heimnetz)'

function ConvertTo-Pem($Label, [byte[]]$Bytes) {
  return "-----BEGIN $Label-----`n" + [Convert]::ToBase64String($Bytes, [Base64FormattingOptions]::InsertLineBreaks).Replace("`r`n", "`n") + "`n-----END $Label-----`n"
}

# A key without a name stays in memory only ($null would arrive as the name "" and be stored).
# A self-signed pair "<name>.pem" and "<name>-key.pem", valid from -FromDays to -ToDays (days from now)
function New-TestPem($Folder, $Name, $FromDays = -1, $ToDays = 30) {
  New-Item -ItemType Directory -Force $Folder | Out-Null
  $settings = New-Object Security.Cryptography.CngKeyCreationParameters
  $settings.ExportPolicy = [Security.Cryptography.CngExportPolicies]::AllowPlaintextExport
  $length = New-Object Security.Cryptography.CngProperty('Length', [BitConverter]::GetBytes(2048), [Security.Cryptography.CngPropertyOptions]::None)
  $settings.Parameters.Add($length)
  $key = [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::Rsa, [NullString]::Value, $settings)
  try {
    $rsa = New-Object Security.Cryptography.RSACng($key)
    $request = New-Object Security.Cryptography.X509Certificates.CertificateRequest('CN=layerholm-setup-check', $rsa,
      [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $now = [DateTimeOffset]::UtcNow
    $cert = $request.CreateSelfSigned($now.AddDays($FromDays), $now.AddDays($ToDays))
    $files = @{ cert = Join-Path $Folder "$Name.pem"; key = Join-Path $Folder "$Name-key.pem" }
    [IO.File]::WriteAllText($files.cert, (ConvertTo-Pem 'CERTIFICATE' $cert.RawData))
    [IO.File]::WriteAllText($files.key, (ConvertTo-Pem 'PRIVATE KEY' $key.Export([Security.Cryptography.CngKeyBlobFormat]::Pkcs8PrivateBlob)))
    return $files
  } finally { $key.Dispose() }
}

function Get-Https($Port = 8443, $Tries = 1) {
  for ($i = 0; $i -lt $Tries; $i++) {
    $code = & curl.exe -ks -o NUL -w '%{http_code}' --max-time 5 "https://127.0.0.1:$Port/health"
    if ($code -eq '200') { return 200 }
    Start-Sleep -Seconds 1
  }
  return 0
}

function Get-ServiceXml { Get-Content -LiteralPath "$App\layerholm-service.xml" -Raw -Encoding UTF8 }

# A new choice that must be refused: nothing changes, the running HTTPS stays
function Test-Refused($Label, [string[]]$More) {
  $before = Get-ServiceXml
  $code = Invoke-Setup $Setup $More
  Check "https refused, ${Label}: setup stops" ($code -ne 0) "(exit $code)"
  Check "https refused, ${Label}: nothing changed, the app answers" ((Get-ServiceXml) -eq $before -and (Get-Https 8443 30) -eq 200)
}

# A new version that does not start, in the same folder, with another choice in the same run: service, firewall, Windows and the start menu
# address stand on the values from before again
function Get-Settings {
  $entry = Get-ItemProperty $UninstallKey
  $url = (Get-Content -LiteralPath "$App\Layerholm.url" | Where-Object { $_ -like 'URL=*' })
  return @((Get-ServiceXml), (Get-Rule 'Layerholm (Heimnetz)'), (Get-Rule $TlsRule), $url, $entry.'Inno Setup CodeFile: Erreichbar',
    $entry.'Inno Setup CodeFile: Https', $entry.'Inno Setup CodeFile: HttpsPort', $entry.DisplayVersion) -join "`n"
}

function Test-RolledBackSettings {
  if (-not $BrokenSetup) { Write-Output 'SKIP   rolled back settings: no -BrokenSetup'; return }
  $before = Get-Settings
  foreach ($more in @(@('/LISTEN=local', '/HTTPSPORT=9443'), @('/HTTPS=off'))) {
    $code = Invoke-Setup $BrokenSetup $more
    Check "broken update with $($more -join ' '): exit code 10" ($code -eq 10) "(exit $code)"
    $now = Get-Settings
    Check "broken update with $($more -join ' '): service, rules, Windows and address as before" ($now -eq $before) "($now)"
    Check "broken update with $($more -join ' '): http and https answer" ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200 -and (Get-Https 8443 30) -eq 200)
  }
}

# Signs up the first account on the running app and returns the web session (random password, kept only in memory)
function New-TestSession {
  $headers = @{ Origin = 'http://127.0.0.1:3000' }
  $file = Join-Path $Data 'setup-code.txt'
  if (Test-Path -LiteralPath $file) { $headers['x-setup-code'] = [regex]::Match((Get-Content -LiteralPath $file -Raw), '[A-Z0-9]{4}(-[A-Z0-9]{4})+').Value }
  $body = @{ name = 'setupcheck'; password = [guid]::NewGuid().ToString('N') } | ConvertTo-Json
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -Method Post -Uri 'http://127.0.0.1:3000/api/auth/setup' -ContentType 'application/json' `
    -Headers $headers -Body $body -SessionVariable web | Out-Null
  return $web
}

# HTTPS chosen on the settings page of the app (here over its API), then updates: an unchanged choice leaves it, a new one in the setup drops it
function Test-HttpsApp($Pair) {
  Reset-Machine
  $code = Invoke-Setup $Setup
  Check 'https app: fresh setup' ($code -eq 0 -and (Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200) "(exit $code)"
  $web = New-TestSession
  $body = @{ on = $true; port = 9443; cert = $Pair.cert; key = $Pair.key } | ConvertTo-Json
  $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 30 -Method Put -Uri 'http://127.0.0.1:3000/api/auth/https' -ContentType 'application/json' `
    -Headers @{ Origin = 'http://127.0.0.1:3000' } -Body $body -WebSession $web
  $state = $r.Content | ConvertFrom-Json
  Check 'https app: the service reads the files and answers on 9443 at once' ($r.StatusCode -eq 200 -and (Get-Https 9443 30) -eq 200)
  # the command of the page, run as the administrator this check is; it names the program of the service
  Invoke-Expression $state.command
  $want = 'Inbound/Allow/TCP/9443/Private/LocalSubnet'
  Check 'https app: the command of the page makes the rule' ((Get-Rule $TlsRule) -eq $want) "($(Get-Rule $TlsRule))"
  $code = Invoke-Setup $Setup
  Check 'https app, plain update: choice and rule stay' ($code -eq 0 -and (Get-Https 9443 30) -eq 200 -and (Get-Rule $TlsRule) -eq $want) "(exit $code, $(Get-Rule $TlsRule))"
  if ($BrokenSetup) {
    $code = Invoke-Setup $BrokenSetup @('/HTTPS=off')
    Check 'https app, broken update with a new choice: exit code 10' ($code -eq 10) "(exit $code)"
    Check 'https app, rolled back: the choice of the app still counts' ((Get-Https 9443 30) -eq 200 -and -not (Test-Path -LiteralPath "$Data\https-reset.flag"))
  }
  $code = Invoke-Setup $Setup @('/HTTPS=on', "/TLSCERT=`"$($Pair.cert)`"", "/TLSKEY=`"$($Pair.key)`"")
  Check 'https app, new choice in the setup: it counts again' ($code -eq 0 -and (Get-Https 8443 30) -eq 200 -and (Get-Https 9443) -eq 0) "(exit $code)"
  Check 'https app, new choice in the setup: its rule' ((Get-Rule $TlsRule) -eq 'Inbound/Allow/TCP/8443/Private/LocalSubnet') "($(Get-Rule $TlsRule))"
  Invoke-Uninstall $App
}

function Test-Https {
  Reset-Machine
  $pair = New-TestPem $TlsFolder 'good'
  $other = New-TestPem $TlsFolder 'other'
  $old = New-TestPem $TlsFolder 'old' -40 -1
  $code = Invoke-Setup $Setup
  Check 'https off by default: no variables, no rule' ($code -eq 0 -and (Get-ServiceXml) -notmatch 'HTTPS_PORT|TLS_' -and -not (Get-Rule $TlsRule)) "(exit $code)"
  $on = @('/HTTPS=on', "/TLSCERT=`"$($pair.cert)`"", "/TLSKEY=`"$($pair.key)`"")
  $code = Invoke-Setup $Setup $on
  $xml = Get-ServiceXml
  Check 'https on: setup ends with 0' ($code -eq 0) "(exit $code)"
  Check 'https on: the service gets port and paths' ($xml -match 'HTTPS_PORT" value="8443"' -and $xml.Contains($pair.cert) -and $xml.Contains($pair.key))
  Check 'https on: answers on 8443, http on 3000' ((Get-Https 8443 30) -eq 200 -and (Get-HttpStatus 'http://127.0.0.1:3000/health') -eq 200)
  Check 'https on: firewall rule (TCP 8443, private, local subnet)' ((Get-Rule $TlsRule) -eq 'Inbound/Allow/TCP/8443/Private/LocalSubnet') "($(Get-Rule $TlsRule))"
  Check 'https on: nothing of the key in the setup log' (-not (Get-Content -LiteralPath $script:LastLog -Raw -Encoding UTF8).Contains('PRIVATE KEY'))
  $code = Invoke-Setup $Setup
  Check 'https update: the choice stays' ($code -eq 0 -and (Get-ServiceXml) -match 'HTTPS_PORT" value="8443"' -and (Get-Https 8443 30) -eq 200 -and (Get-Rule $TlsRule)) "(exit $code)"
  Test-Refused 'key of another certificate' @("/TLSKEY=`"$($other.key)`"")
  Test-Refused 'certificate has run out' @("/TLSCERT=`"$($old.cert)`"", "/TLSKEY=`"$($old.key)`"")
  Test-Refused 'port of http' @('/HTTPSPORT=3000')
  $blocker = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Any, 9443)
  $blocker.Start()
  try { Test-Refused 'port of another program' @('/HTTPSPORT=9443') } finally { $blocker.Stop() }
  $code = Invoke-Setup $Setup @('/HTTPSPORT=443')
  Check 'https on port 443: answers, rule follows' ($code -eq 0 -and (Get-Https 443 30) -eq 200 -and (Get-Rule $TlsRule) -eq 'Inbound/Allow/TCP/443/Private/LocalSubnet') "(exit $code)"
  Invoke-Setup $Setup @('/HTTPSPORT=8443') | Out-Null
  & icacls.exe $pair.key /grant '*S-1-5-32-545:R' /Q | Out-Null
  $code = Invoke-Setup $Setup
  Check 'https, key readable by all users: a line in the log, the update goes through' ($code -eq 0 -and (Get-Content -LiteralPath $script:LastLog -Raw -Encoding UTF8) -match 'HTTPS-Hinweis') "(exit $code)"
  Test-RolledBackSettings
  $locked = New-TestPem $TlsFolder 'locked'
  & icacls.exe $locked.key /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F' /Q | Out-Null
  Test-Refused 'service may not read the key' @("/TLSCERT=`"$($locked.cert)`"", "/TLSKEY=`"$($locked.key)`"")
  Remove-Item -LiteralPath $pair.cert -Force
  $code = Invoke-Setup $Setup
  Check 'https kept, certificate gone: the update goes through' ($code -eq 0) "(exit $code)"
  Check 'https kept, certificate gone: the app answers over http only' ((Get-HttpStatus 'http://127.0.0.1:3000/health' 30) -eq 200 -and (Get-Https 8443) -eq 0)
  Check 'https kept, certificate gone: the service log says why' ([bool](Select-String -Path "$App\logs\*.log" -Pattern 'HTTPS nicht gestartet' -Quiet))
  $pair = New-TestPem $TlsFolder 'good'
  $code = Invoke-Setup $Setup @('/LISTEN=local')
  Check 'https only on this PC: no firewall rule, answers locally' ($code -eq 0 -and -not (Get-Rule $TlsRule) -and (Get-Https 8443 30) -eq 200) "(exit $code)"
  $code = Invoke-Setup $Setup @('/LISTEN=network')
  Check 'https back in the home network: the rule is there again' ($code -eq 0 -and (Get-Rule $TlsRule)) "(exit $code)"
  $code = Invoke-Setup $Setup @('/HTTPS=off')
  Check 'https off again: no variables, no rule' ($code -eq 0 -and (Get-ServiceXml) -notmatch 'HTTPS_PORT|TLS_' -and -not (Get-Rule $TlsRule)) "(exit $code)"
  Invoke-Setup $Setup @('/HTTPS=on') | Out-Null
  Check 'https on again: the remembered files are used' ((Get-Https 8443 30) -eq 200)
  Invoke-Uninstall $App
  Check 'https uninstall: the rule is gone' (-not (Get-Rule $TlsRule))
  Check 'https uninstall: the files of the user stay' ((Test-Path -LiteralPath $pair.cert) -and (Test-Path -LiteralPath $pair.key))
  Test-HttpsApp $pair
  Remove-Item -LiteralPath $TlsFolder -Recurse -Force
}
