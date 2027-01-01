# Part of setup-check.ps1 (dot-sourced): walks the wizard with its windows and reads the pages. Needs a visible desktop of an
# elevated user. The controls are driven with window messages (no keystrokes, no focus needed).
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, StringBuilder l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessage")] static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll", EntryPoint = "SendMessage")] public static extern IntPtr Send(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static IntPtr[] Top() { var l = new List<IntPtr>(); EnumWindows((h, p) => { if (IsWindowVisible(h)) l.Add(h); return true; }, IntPtr.Zero); return l.ToArray(); }
  public static IntPtr[] Children(IntPtr parent) { var l = new List<IntPtr>(); EnumChildWindows(parent, (h, p) => { if (IsWindowVisible(h)) l.Add(h); return true; }, IntPtr.Zero); return l.ToArray(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static string Text(IntPtr h) { var s = new StringBuilder(8192); SendMessage(h, 0x000D, (IntPtr)8192, s); return s.ToString(); }
  public static void SetText(IntPtr h, string t) { SendText(h, 0x000C, IntPtr.Zero, t); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
}
'@

function Get-Controls($Window) {
  [Win]::Children($Window) | ForEach-Object { [pscustomobject]@{ Handle = $_; Class = [Win]::Class($_); Text = [Win]::Text($_) } }
}

# The wizard window of the running setup (class TWizardForm), or $null
function Get-Wizard { [Win]::Top() | Where-Object { [Win]::Class($_) -eq 'TWizardForm' } | Select-Object -First 1 }

# A message box of the setup (some appear after the wizard has closed: after "Fertigstellen")
function Get-SetupDialog($Ids) {
  [Win]::Top() | Where-Object { [Win]::Class($_) -eq '#32770' -and [Win]::Pid($_) -in $Ids } | Select-Object -First 1
}

function Find-Button($Controls, $Label) {
  $Controls | Where-Object { $_.Class -like '*Button' -and ($_.Text -replace '&', '').StartsWith($Label) -and [Win]::IsWindowEnabled($_.Handle) } | Select-Object -First 1
}
# Mouse down and up rather than BM_CLICK: that one can be ignored while the window is not the active one
function Push($Control) {
  [Win]::PostMessage($Control.Handle, 0x0201, [IntPtr]1, [IntPtr]0x00050005) | Out-Null
  [Win]::PostMessage($Control.Handle, 0x0202, [IntPtr]::Zero, [IntPtr]0x00050005) | Out-Null
}

# The window of the start menu entry "Layerholm Einrichtungscode", as the entry runs it (without a console it does not wait at the end)
function Get-CodeScriptOutput {
  (& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$App\setup-code-windows.ps1") -join "`n"
}

# Choose entry $Index of a check list box (the input option pages are exclusive lists): select, then space
function Select-Entry($List, $Index) {
  [Win]::Send($List.Handle, 0x0186, [IntPtr]$Index, [IntPtr]::Zero) | Out-Null
  [Win]::Send($List.Handle, 0x0100, [IntPtr]0x20, [IntPtr]::Zero) | Out-Null
  [Win]::Send($List.Handle, 0x0101, [IntPtr]0x20, [IntPtr]::Zero) | Out-Null
}

# Walk the wizard. $Fill: scriptblock that gets the controls of each page. Returns the texts of the ready and finish page, the code
# field and the message boxes that appeared. $Log: write the setup log there and leave "open in the browser" ticked.
function Invoke-Wizard($Exe, $Fill, $Log = '') {
  $list = @('/NORESTART'); if ($Log) { $list += "/LOG=`"$Log`"" }
  $p = Start-Process -FilePath $Exe -ArgumentList $list -PassThru
  $seen = @{ Ready = ''; ReadyScrolls = $false; Finish = ''; Code = ''; CodeReadOnly = $false; Overlap = $true; ListRoom = $false; Messages = @(); Done = $false }
  $until = (Get-Date).AddMinutes(8)
  while ((Get-Date) -lt $until) {
    Start-Sleep -Milliseconds 700
    $ids = @(Get-Process -Name 'Layerholm-Setup*' -ErrorAction SilentlyContinue | ForEach-Object Id)
    if (-not $ids) { break }
    $box = Get-SetupDialog $ids
    if ($box) {
      $seen.Messages += ((Get-Controls $box | ForEach-Object Text) -join ' ')
      $ok = Get-Controls $box | Where-Object { $_.Class -eq 'Button' } | Select-Object -First 1
      if ($ok) { Push $ok } else { [Win]::PostMessage($box, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
      continue
    }
    $w = Get-Wizard
    if (-not $w) { continue }
    if ($seen.Done) {  # the click did not arrive: once more
      $again = Find-Button (Get-Controls $w) 'Fertigstellen'
      if ($again) { Push $again }
      continue
    }
    $c = @(Get-Controls $w)
    $finish = Find-Button $c 'Fertigstellen'
    if ($finish) {
      # the page is filled step by step (the button is enabled again a moment before the code field exists): read it once it is complete
      Start-Sleep -Seconds 2
      $c = @(Get-Controls $w)
      $finish = Find-Button $c 'Fertigstellen'
      $seen.Finish = ($c | Where-Object { $_.Class -eq 'TNewStaticText' } | ForEach-Object Text) -join "`n"
      $field = $c | Where-Object { $_.Class -eq 'TNewEdit' } | Select-Object -First 1
      if ($field) {
        $seen.Code = $field.Text
        $seen.CodeReadOnly = ([Win]::GetWindowLong($field.Handle, -16) -band 0x0800) -ne 0  # read-only style bit of an edit control
      }
      $list = $c | Where-Object { $_.Class -eq 'TNewCheckListBox' } | Select-Object -First 1
      if ($list) {
        # the list "open in browser" must lie below the added text and the code field, never under them
        $top = New-Object Win+Rect; [Win]::GetWindowRect($list.Handle, [ref]$top) | Out-Null
        $below = @($c | Where-Object { $_.Class -eq 'TNewEdit' -or ($_.Class -eq 'TNewStaticText' -and $_.Text -like '*Datenordner*') } |
          ForEach-Object { $r = New-Object Win+Rect; [Win]::GetWindowRect($_.Handle, [ref]$r) | Out-Null; $r.Bottom } | Sort-Object -Descending)
        $seen.Overlap = $below.Count -eq 0 -or $below[0] -gt $top.Top
        $seen.ListRoom = ($top.Bottom - $top.Top) -ge 15
        if (-not $Log) { Select-Entry $list 0 }  # do not open the browser
      }
      Push $finish
      $seen.Done = $true
      continue
    }
    $memo = $c | Where-Object { $_.Class -eq 'TNewMemo' -and $_.Text -like '*Datenordner:*' } | Select-Object -First 1
    if ($memo) {
      $seen.Ready = $memo.Text
      $seen.ReadyScrolls = ([Win]::GetWindowLong($memo.Handle, -16) -band 0x00100000) -ne 0  # the horizontal scroll bar style bit
    }
    $accept = $c | Where-Object { $_.Class -eq 'TNewRadioButton' -and ($_.Text -replace '&', '') -like 'Ich akzeptiere*' } | Select-Object -First 1
    if ($accept) { Push $accept; Start-Sleep -Milliseconds 300; $c = @(Get-Controls $w) }
    & $Fill $c
    $next = Find-Button $c 'Installieren'
    if (-not $next) { $next = Find-Button $c 'Weiter' }
    if (-not $next) { $next = Find-Button $c 'Ja' }
    if ($next) { Push $next }
  }
  if (-not $p.HasExited) { $p.WaitForExit(30000) | Out-Null }
  if (-not $p.HasExited) { $p.Kill() }
  # the wizard runs in a child process of the setup: a stuck one would keep the log open and disturb the next block
  Get-Process -Name 'Layerholm-Setup*' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  return $seen
}

function Test-Gui {
  Reset-Machine
  $folder = Join-Path $script:OddRoot 'Daten'
  $port = 3005
  $fill = {
    param($c)
    $text = ($c | Where-Object { $_.Class -eq 'TNewStaticText' } | ForEach-Object Text) -join "`n"
    # the data page uses TNewPathEdit, the port page TPasswordEdit
    $edit = $c | Where-Object { $_.Class -like 'T*Edit' } | Select-Object -First 1
    if ($edit -and $text -like '*Datenordner:*') { [Win]::SetText($edit.Handle, $folder) }
    elseif ($edit -and $text -like '*Port:*') { [Win]::SetText($edit.Handle, "$port") }
  }
  # somebody else prepared the data folder: the setup moves it aside and says so (the longest finish page there is)
  New-Item -ItemType Directory -Force $folder | Out-Null
  Set-Content -LiteralPath "$folder\layerholm.db" 'planted'
  & icacls.exe $folder /setowner '*S-1-5-32-545' /T /Q | Out-Null
  $public = @(Get-NetConnectionProfile)
  try {
    # a public network, so that the hint about it must appear
    $public | ForEach-Object { Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Public -ErrorAction SilentlyContinue }
    $log = Join-Path $Work 'setup-gui-first.log'
    $seen = Invoke-Wizard $Setup $fill $log
  } finally {
    $public | ForEach-Object { Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory $_.NetworkCategory -ErrorAction SilentlyContinue }
  }
  Check 'gui: wizard finishes' $seen.Done "($($seen.Messages -join ' | '))"
  Check 'gui: ready page names data folder, port, access and reachability' ($seen.Ready -like "*$folder*" -and $seen.Ready -like "*Port: $port*" -and
    $seen.Ready -like '*Zugriff: Nur Administratoren*' -and $seen.Ready -like '*Erreichbar: Auf diesem PC und im Heimnetz*') "($($seen.Ready))"
  Check 'gui: ready page has no carried-over mark at a first install' ($seen.Ready -notlike '*bernommen*')
  Check 'gui: ready page wraps (no horizontal scroll bar)' (-not $seen.ReadyScrolls)
  Check 'gui: app answers on the chosen port' ((Get-HttpStatus "http://127.0.0.1:$port/health" 30) -eq 200)
  $file = Join-Path $folder 'setup-code.txt'
  $code = if (Test-Path -LiteralPath $file) { (Get-Content -LiteralPath $file -Raw).Trim() } else { '' }
  Check 'gui: finish page shows the set-up code' ($code -and $seen.Code -eq $code) "(field '$($seen.Code.Length)' characters, file $($code.Length))"
  Check 'gui: the code field cannot be edited' $seen.CodeReadOnly
  Check 'gui: finish page names the start menu entry for the code' ($seen.Finish -like '*Layerholm Einrichtungscode*') "($($seen.Finish))"
  # the log holds the code: it is only searched, never printed, and removed
  Start-Sleep -Seconds 2
  $text = [string](Get-Content -LiteralPath $log -Raw -Encoding UTF8 -ErrorAction SilentlyContinue)
  Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue
  Check 'gui: "open in the browser" runs as the original user with the code behind "#"' ($code -and
    $text -match ('Run as: Original user[^\n]*\n[^\n]*Type: ShellExec[^\n]*\n[^\n]*Filename: http://localhost:' + $port + '/#setup-code=' + [regex]::Escape($code)))
  # what the browser got (information only: under the account of this run it may not start at all)
  Start-Sleep -Seconds 3
  $browser = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'msedge.exe', 'iexplore.exe' -and $_.CommandLine -like '*localhost:*' })
  Write-Output "INFO   gui: browser processes with the address: $($browser.Count), with the part behind #: $(@($browser | Where-Object { $_.CommandLine -like "*#setup-code=$code*" }).Count)"
  $browser | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Check 'gui: the start menu link and Layerholm.url carry no code' ((Get-Content "$App\Layerholm.url" -Raw) -notlike '*setup-code*')
  $entry = (New-Object -ComObject WScript.Shell).CreateShortcut("$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Layerholm Einrichtungscode.lnk")
  Check 'gui: start menu entry "Layerholm Einrichtungscode" starts the script' ($entry.Arguments -like "*$App\setup-code-windows.ps1*") "($($entry.Arguments))"
  $out = Get-CodeScriptOutput
  Check 'gui: the entry shows the code' ($code -and $out.Contains($code))
  Check 'gui: the entry copies the code' ($code -and (Get-Clipboard) -eq $code)
  Check 'gui: the list below does not cover text or code field' (-not $seen.Overlap)
  Check 'gui: the box "open in the browser" still has room on the finish page' $seen.ListRoom
  Check 'gui: finish page names where the folder of somebody else went' ($seen.Finish -like ('*' + $folder + '.fremd-*')) "($($seen.Finish))"
  Check 'gui: ready page puts the data folder on its own indented line' ($seen.Ready -match ('Datenordner:\r?\n +' + [regex]::Escape($folder)))
  Check 'gui: finish page names the data folder' ($seen.Finish -like "*Datenordner: $folder*") "($($seen.Finish))"
  Check 'gui: hint about the public network' (@($seen.Messages | Where-Object { $_ -like '*ffentlich*' }).Count -gt 0) "($($seen.Messages -join ' | '))"
  Check 'gui: firewall rule has the chosen port' ((Get-Rule 'Layerholm (Heimnetz)') -eq "Inbound/Allow/TCP/$port/Private/LocalSubnet")
  Check 'gui: start menu link opens the chosen port' ((Get-Content "$App\Layerholm.url" -Raw) -match "localhost:$port/")
  Check 'gui: library link leads into the chosen folder' ((New-Object -ComObject WScript.Shell).CreateShortcut("$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Layerholm Bibliothek (Modelle).lnk").TargetPath -eq "$folder\library")
  Test-AccessRights 'gui' $folder 0

  # second run with windows: values carried over, no code with an account; then the other access choices
  New-TestAccount $port $folder | Out-Null
  $out = Get-CodeScriptOutput
  Check 'gui: with an account the entry says so and shows no code' ($out -like '*schon ein Konto*' -and -not $out.Contains($code))
  $seen = Invoke-Wizard $Setup {
    param($c)
    $text = ($c | Where-Object { $_.Class -eq 'TNewStaticText' } | ForEach-Object Text) -join "`n"
    $list = $c | Where-Object { $_.Class -eq 'TNewCheckListBox' } | Select-Object -First 1
    if ($list -and $text -like '*Datenordner schauen*') { Select-Entry $list 1 }
  }
  Check 'gui update: unchanged data folder, port and reachability are marked as carried over' ($seen.Ready -match "Port: $port \(.bernommen\)" -and
    ([regex]::Matches($seen.Ready, '\(.bernommen\)')).Count -eq 3) "($($seen.Ready))"
  Check 'gui update: changed access is not marked' ($seen.Ready -match 'Zugriff: Nur Administratoren, auch Bibliothek und Druckordner\s*\r?\n') "($($seen.Ready))"
  Check 'gui update: no set-up code once an account exists' ($seen.Done -and -not $seen.Code -and $seen.Finish -notlike '*Einrichtungscode*') "($($seen.Finish))"
  Check 'gui update: the data folder is the chosen one' ($seen.Finish -like "*Datenordner: $folder*")
  Test-AccessRights 'gui update (locked)' $folder 1
  # third run: access back to the Windows default, only this PC, both tasks, on a public network
  $public = @(Get-NetConnectionProfile)
  try {
    $public | ForEach-Object { Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Public -ErrorAction SilentlyContinue }
    $seen = Invoke-Wizard $Setup {
      param($c)
      $text = ($c | Where-Object { $_.Class -eq 'TNewStaticText' } | ForEach-Object Text) -join "`n"
      $list = $c | Where-Object { $_.Class -eq 'TNewCheckListBox' } | Select-Object -First 1
      if (-not $list) { return }
      if ($text -like '*Datenordner schauen*') { Select-Entry $list 2 }
      elseif ($text -like '*Wer darf Layerholm aufrufen*') { Select-Entry $list 1 }
      elseif ($text -like '*Aufgaben*') { Select-Entry $list 0; Select-Entry $list 1 }
    }
  } finally {
    $public | ForEach-Object { Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory $_.NetworkCategory -ErrorAction SilentlyContinue }
  }
  Check 'gui local only: ready page names access, reachability, gateway folder and desktop link' ($seen.Done -and $seen.Ready -like '*Alle Benutzer dieses PCs*' -and
    $seen.Ready -like '*Erreichbar: Nur auf diesem PC*' -and $seen.Ready -like '*Gast-Zugang (Port 3100), Datenordner:*' -and $seen.Ready -like '*Desktop: ja*') "($($seen.Ready))"
  Check 'gui local only: finish page names the folder of the gateway' ($seen.Finish -like "*Datenordner des Gast-Zugangs: $Gate*") "($($seen.Finish))"
  Check 'gui local only: no hint about the public network' (@($seen.Messages | Where-Object { $_ -like '*ffentlich*' }).Count -eq 0) "($($seen.Messages -join ' | '))"
  Test-AccessRights 'gui update (open)' $folder 2
}
