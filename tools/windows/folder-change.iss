// Rollback and change of the program folder (included by layerholm.iss, inside [Code]): where the installation really is, and, when the new version
// does not run, everything goes back to the values from before this run, whether the folder changed or not: the service description, what Windows
// remembers about the installation (the next setup, also the one of the update helper, reads it), the firewall rules, the task of the update
// helper, the start menu entries and the address behind them.
var
  ChangedFrom: String;   // previous program folder when this update moves to another one, empty = same folder
  PreviousPort: String;  // port of the installation before this run (its service description still names it)
  BeforeNames, BeforeTexts: TArrayOfString; // entry of the installation in Windows before this run
  BeforeNumbers: array of Cardinal;
  BeforeIsText: array of Boolean;
  BeforeNetwork, BeforeHttps, BeforeHelper: Boolean;
  BeforeHttpsPort, BeforeData: String;
  BeforeDesktop, BeforeGateway: Boolean;
  BeforeXml: AnsiString; // service description in {app} before this run (empty = none)
  RolledToBefore: Boolean; // the previous version runs with its previous settings again

// The folder the service runs from. It counts more than the entry of Windows: after a change that was rolled back an older setup left the
// other folder there. Empty = no service of a setup.
function RunningFolder(): String;
var Image: String;
begin
  Result := '';
  if not RegQueryStringValue(HKLM, 'SYSTEM\CurrentControlSet\Services\Layerholm', 'ImagePath', Image) then exit;
  Result := RemoveBackslashUnlessRoot(ExtractFileDir(RemoveQuotes(Image)));
  if (Result <> '') and (ServiceShell(Result) = '') then Result := '';
end;

// Do both names mean the same folder? A junction leads to the real folder under another name: that is no other program folder.
function SameFolder(One, Other: String): Boolean;
var Mark: String;
begin
  Result := CompareText(One, Other) = 0;
  if Result or (One = '') or not DirExists(Other) then exit;
  Mark := '\.layerholm-same-folder';
  if not SaveStringToFile(Other + Mark, '', False) then exit;
  Result := FileExists(One + Mark);
  DeleteFile(Other + Mark);
end;

procedure ValueRemember(I: Integer);
begin
  BeforeIsText[I] := RegQueryStringValue(HKLM, UNINSTALL_KEY, BeforeNames[I], BeforeTexts[I]);
  if not BeforeIsText[I] then
    if not RegQueryDWordValue(HKLM, UNINSTALL_KEY, BeforeNames[I], BeforeNumbers[I]) then BeforeNames[I] := '';
end;

// Before anything is changed
procedure StateRemember();
var I, Count: Integer;
begin
  if not RegGetValueNames(HKLM, UNINSTALL_KEY, BeforeNames) then SetArrayLength(BeforeNames, 0);
  Count := GetArrayLength(BeforeNames);
  SetArrayLength(BeforeTexts, Count); SetArrayLength(BeforeNumbers, Count); SetArrayLength(BeforeIsText, Count);
  for I := 0 to Count - 1 do ValueRemember(I);
  BeforeNetwork := GetPreviousData('Erreichbar', '0') = '0';
  BeforeHttps := GetPreviousData('Https', '0') = '1';
  BeforeHttpsPort := GetPreviousData('HttpsPort', '8443');
  BeforeHelper := FileExists(ExpandConstant('{sys}\Tasks\Layerholm-Update'));
  BeforeData := GetPreviousData('Daten', '');
  BeforeDesktop := FileExists(ExpandConstant('{autodesktop}\Layerholm.lnk'));
  BeforeGateway := RegKeyExists(HKLM, 'SYSTEM\CurrentControlSet\Services\LayerholmGateway') or
    RegKeyExists(HKLM, 'SYSTEM\CurrentControlSet\Services\LayerholmPforte');
  // the setup deletes and rewrites it ([InstallDelete], WriteServiceXml): the bytes are kept as they are
  if not LoadStringFromFile(ExpandConstant('{app}\layerholm-service.xml'), BeforeXml) then BeforeXml := '';
end;

function WasBefore(Name: String): Boolean;
var I: Integer;
begin
  Result := False;
  for I := 0 to GetArrayLength(BeforeNames) - 1 do
    if CompareText(BeforeNames[I], Name) = 0 then Result := True;
end;

// Windows remembers the installation as it was: folder, data folder, port, access, HTTPS and tasks
procedure RegistryBack();
var Now: TArrayOfString; I: Integer;
begin
  if GetArrayLength(BeforeNames) = 0 then exit;
  if RegGetValueNames(HKLM, UNINSTALL_KEY, Now) then
    for I := 0 to GetArrayLength(Now) - 1 do
      if not WasBefore(Now[I]) then RegDeleteValue(HKLM, UNINSTALL_KEY, Now[I]);
  for I := 0 to GetArrayLength(BeforeNames) - 1 do
    if BeforeNames[I] <> '' then
      if BeforeIsText[I] then RegWriteStringValue(HKLM, UNINSTALL_KEY, BeforeNames[I], BeforeTexts[I])
      else RegWriteDWordValue(HKLM, UNINSTALL_KEY, BeforeNames[I], BeforeNumbers[I]);
end;

procedure FirewallRun(Params: String);
var Code: Integer;
begin
  Exec(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall ' + Params, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure FirewallAdd(Name, Rest: String);
begin
  FirewallRun('add rule name="' + Name + '" dir=in action=allow profile=private remoteip=localsubnet ' + Rest);
end;

// The same rules as in [Run], with the values of the old installation
procedure FirewallBack(Folder: String);
begin
  FirewallRun('delete rule name="Layerholm (Heimnetz)"');
  FirewallRun('delete rule name="Layerholm (Druckersuche)"');
  // the HTTPS rule may come from the command of the app: left alone unless this run changed it
  if HttpsRuleTouched then FirewallRun('delete rule name="Layerholm (HTTPS Heimnetz)"');
  if not BeforeNetwork then exit;
  FirewallAdd('Layerholm (Heimnetz)', 'protocol=TCP localport=' + PreviousPort);
  FirewallAdd('Layerholm (Druckersuche)', 'protocol=UDP localport=2021,1990 program="' + Folder + '\runtime\node.exe"');
  if BeforeHttps and HttpsRuleTouched then FirewallAdd('Layerholm (HTTPS Heimnetz)', 'protocol=TCP localport=' + BeforeHttpsPort);
end;

// The task of the update helper starts the program of one folder: it goes back to the old one, or away if there was none
procedure HelperBack(Folder: String);
var Code: Integer; Script: String;
begin
  Script := Folder + '\update-helper\update-task.ps1';
  if BeforeHelper and FileExists(Script) then
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + Script + '" -Mode install', '', SW_HIDE, ewWaitUntilTerminated, Code)
  else if not BeforeHelper then
    Exec(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "Layerholm-Update" /F', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

// The previous service description in {app} again, before the previous version is started there. False = there is none, then the service keeps
// the new one and nothing else goes back either, so that everything stays in step.
function ServiceXmlBack(): Boolean;
begin
  Result := (BeforeXml <> '') and (GetArrayLength(BeforeNames) > 0);
  if Result then Result := SaveStringToFile(ExpandConstant('{app}\layerholm-service.xml'), BeforeXml, False);
  if not Result then Log('Dienstbeschreibung von vorher nicht wiederhergestellt');
end;

procedure ShortcutBack(Link, About, Target, Params, Folder, Icon: String);
begin
  try
    CreateShellLink(Link, About, Target, Params, Folder, Icon, 0, SW_SHOWNORMAL);
  except
    Log('Verknüpfung nicht zurückgestellt: ' + Link);
  end;
end;

// The entries of [Icons], pointing into the folder that runs again and to the previous data folder
procedure ShortcutsBack(Folder: String);
var Programs, Icon, Script, Code: String;
begin
  Programs := ExpandConstant('{autoprograms}\');
  Icon := Folder + '\layerholm.ico';
  Script := Folder + '\rollback-windows.ps1';
  ShortcutBack(Programs + 'Layerholm.lnk', 'Layerholm im Browser öffnen', Folder + '\Layerholm.url', '', '', Icon);
  if BeforeDesktop then
    ShortcutBack(ExpandConstant('{autodesktop}\Layerholm.lnk'), '', Folder + '\Layerholm.url', '', '', Icon)
  else DeleteFile(ExpandConstant('{autodesktop}\Layerholm.lnk'));
  if FileExists(Script) then
    ShortcutBack(Programs + 'Layerholm Vorige Fassung wiederherstellen.lnk', 'Die Fassung vor dem letzten Update wiederherstellen',
      ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -ExecutionPolicy Bypass -File "' + Script + '"', Folder, Icon)
  else DeleteFile(Programs + 'Layerholm Vorige Fassung wiederherstellen.lnk');
  // the version before the start menu entry for the set-up code has no script in its folder: no dead entry
  Code := Folder + '\setup-code-windows.ps1';
  if FileExists(Code) then
    ShortcutBack(Programs + 'Layerholm Einrichtungscode.lnk', 'Den Code für das erste Konto anzeigen',
      ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -ExecutionPolicy Bypass -File "' + Code + '"', Folder, Icon)
  else DeleteFile(Programs + 'Layerholm Einrichtungscode.lnk');
  if BeforeData <> '' then
    ShortcutBack(Programs + 'Layerholm Bibliothek (Modelle).lnk', '', BeforeData + '\library', '', '', '');
end;

// Everything outside the service goes back to the values from before this run; Folder = program folder that runs again
procedure SettingsBack(Folder: String);
begin
  RolledToBefore := True;
  // a scope chosen on purpose in this run must not reset the setting stored in the app of the previous version
  DeleteFile(GetDataDir('') + '\listen-reset.flag');
  DeleteFile(GetDataDir('') + '\https-reset.flag');
  RegistryBack();
  FirewallBack(Folder);
  HelperBack(Folder);
  ShortcutsBack(Folder);
  SetIniString('InternetShortcut', 'URL', 'http://localhost:' + PreviousPort + '/', Folder + '\Layerholm.url');
  Log('Einträge in Windows stehen wieder auf den Werten von vorher, Programmordner ' + Folder);
end;
