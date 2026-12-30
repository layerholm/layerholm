// Own HTTPS of the app (included by layerholm.iss, inside [Code]): page "HTTPS" (off by default), the checks before anything is installed, and what
// the service and the firewall get. The certificate is the user's own: the setup creates none, stores none in Windows and downloads nothing. The
// service gets the PATHS of the two PEM files (not a copy), so that a renewed certificate counts without a new setup: the app reads them again
// every twelve hours. No rights of the files are changed. Silent installation: /HTTPS=on|off, /HTTPSPORT=8443, /TLSCERT="…", /TLSKEY="…".
// The same can be set up later on the settings page of the app (Windows only). The app's choice counts until the user chooses here on purpose
// (HttpsChosenOnPurpose): then the setup drops it (https-reset.flag, like listen-reset.flag).
var
  HttpsPage: TWizardPage;
  HttpsBox: TNewCheckBox;
  HttpsPortEdit, CertEdit, KeyEdit: TNewEdit;
  HttpsNewChoice: Boolean;   // the user chose HTTPS on purpose in this run
  HttpsRuleTouched: Boolean; // this run deleted or added the firewall rule

function GetDriveType(Root: String): Integer;
external 'GetDriveTypeW@kernel32.dll stdcall';

// A value of the previous installation, the switch of a silent installation wins
function HttpsValue(Param, Previous, Default: String): String;
begin
  Result := GetPreviousData(Previous, Default);
  if ExpandConstant('{param:' + Param + '|}') <> '' then Result := ExpandConstant('{param:' + Param + '|}');
end;

procedure HttpsBrowse(Sender: TObject);
var Edit: TNewEdit; FileName: String;
begin
  if TNewButton(Sender).Tag = 1 then Edit := CertEdit else Edit := KeyEdit;
  FileName := Edit.Text;
  if GetOpenFileName('', FileName, ExtractFileDir(FileName), 'PEM-Dateien (*.pem;*.crt;*.key)|*.pem;*.crt;*.key|Alle Dateien|*.*', 'pem') then
    Edit.Text := FileName;
end;

function HttpsText(Text: String; Top: Integer): TNewStaticText;
var Part: TNewStaticText;
begin
  Part := TNewStaticText.Create(HttpsPage);
  Part.Parent := HttpsPage.Surface;
  Part.Top := ScaleY(Top);
  Part.AutoSize := False;
  Part.WordWrap := True;
  Part.Width := HttpsPage.SurfaceWidth;
  Part.Caption := Text;
  Part.AdjustHeight();
  Result := Part;
end;

function HttpsEdit(Top, Width: Integer; Value: String): TNewEdit;
begin
  Result := TNewEdit.Create(HttpsPage);
  Result.Parent := HttpsPage.Surface;
  Result.Top := ScaleY(Top);
  Result.Width := Width;
  Result.Text := Value;
end;

// Label, field and button for one of the two files
function HttpsFileRow(Caption: String; Top, Which: Integer; Value: String): TNewEdit;
var Button: TNewButton;
begin
  HttpsText(Caption, Top);
  Result := HttpsEdit(Top + 17, HttpsPage.SurfaceWidth - ScaleX(100), Value);
  Button := TNewButton.Create(HttpsPage);
  Button.Parent := HttpsPage.Surface;
  Button.Caption := 'Wählen …';
  Button.SetBounds(HttpsPage.SurfaceWidth - ScaleX(90), Result.Top - ScaleY(1), ScaleX(90), Result.Height + ScaleY(2));
  Button.Tag := Which;
  Button.OnClick := @HttpsBrowse;
end;

procedure HttpsPageCreate(After: Integer);
begin
  HttpsPage := CreateCustomPage(After, 'HTTPS', 'Soll Layerholm zusätzlich verschlüsselt erreichbar sein?');
  HttpsText('Die meisten brauchen das nicht. Voraussetzung ist ein eigenes Zertifikat: zwei PEM-Dateien auf diesem PC. Nur fürs Heimnetz: ' +
    'Gib den Port nie im Router frei. Die Adresse mit http bleibt daneben erreichbar. Du kannst das auch später in der App unter Einstellungen einrichten.', 0);
  HttpsBox := TNewCheckBox.Create(HttpsPage);
  HttpsBox.Parent := HttpsPage.Surface;
  HttpsBox.SetBounds(0, ScaleY(66), HttpsPage.SurfaceWidth, ScaleY(17));
  HttpsBox.Caption := 'HTTPS einschalten';
  HttpsBox.Checked := (HttpsValue('HTTPS', 'Https', '0') = '1') or (ExpandConstant('{param:HTTPS|}') = 'on');
  if ExpandConstant('{param:HTTPS|}') = 'off' then HttpsBox.Checked := False;
  HttpsText('Port (normal 8443):', 92).Width := ScaleX(120);
  HttpsPortEdit := HttpsEdit(89, ScaleX(90), HttpsValue('HTTPSPORT', 'HttpsPort', '8443'));
  HttpsPortEdit.Left := ScaleX(130);
  CertEdit := HttpsFileRow('Zertifikat (PEM, z. B. fullchain.pem):', 114, 1, HttpsValue('TLSCERT', 'TlsCert', ''));
  KeyEdit := HttpsFileRow('Schlüssel (PEM, z. B. privkey.pem):', 159, 2, HttpsValue('TLSKEY', 'TlsKey', ''));
end;

function HttpsOn(): Boolean;
begin
  Result := HttpsBox.Checked;
end;

function GetHttpsPort(Param: String): String;
begin
  Result := Trim(HttpsPortEdit.Text);
  if Result = '' then Result := '8443';
end;

// Paths are often pasted with quotes around them
function HttpsCert(): String;
begin
  Result := RemoveQuotes(Trim(CertEdit.Text));
end;

function HttpsKey(): String;
begin
  Result := RemoveQuotes(Trim(KeyEdit.Text));
end;

// The choice is the one of the last installation
function HttpsKept(): Boolean;
begin
  Result := (GetPreviousData('Https', '0') = '1') and HttpsOn() and (GetPreviousData('HttpsPort', '') = GetHttpsPort('')) and
    (GetPreviousData('TlsCert', '') = HttpsCert()) and (GetPreviousData('TlsKey', '') = HttpsKey());
end;

function HttpsPortProblem(): String;
var P: Integer; Http: String;
begin
  Result := '';
  P := StrToIntDef(GetHttpsPort(''), 0);
  Http := Trim(PortPage.Values[0]);
  if Http = '' then Http := '3000';
  if (P <> 443) and ((P < 1024) or (P > 65535)) then Result := 'Der HTTPS-Port muss 443 oder eine Zahl zwischen 1024 und 65535 sein (normal: 8443).'
  else if (IntToStr(P) = Http) or (P = 3100) or (P = 3101) then
    Result := 'Der HTTPS-Port darf nicht der normale Port sein und auch nicht 3100 oder 3101 (die nutzt der Gast-Zugang).';
end;

// A program that listens already would keep the app from using the port. The running Layerholm itself does not count (port-check.ps1); when
// Windows cannot say, nothing is refused and the status page of the app tells later.
function HttpsPortTaken(): String;
var Code: Integer;
begin
  Result := '';
  ExtractTemporaryFile('port-check.ps1');
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ' +
    Quoted(ExpandConstant('{tmp}\port-check.ps1')) + ' -Port ' + IntToStr(StrToIntDef(GetHttpsPort(''), 0)), '', SW_HIDE, ewWaitUntilTerminated, Code) then Code := -1;
  Log('HTTPS: Port geprüft, Ergebnis ' + IntToStr(Code));
  if Code = 3 then Result := 'Den Port ' + GetHttpsPort('') + ' benutzt schon ein anderes Programm. Wähle einen anderen HTTPS-Port (normal: 8443).';
end;

// Can every account of this PC read the key? Only a hint, nothing is refused.
function HttpsKeyShared(): String;
begin
  Result := '';
  if HttpsOn() and FileExists(HttpsKey()) then
    if FolderRights('-Mode shared -Path ' + Quoted(HttpsKey())) = 3 then
      Result := 'Den Schlüssel kann jedes Benutzerkonto auf diesem PC lesen: ' + HttpsKey() + #13#10#13#10 +
        'Wer ihn hat, kann sich im Netz als dein Layerholm ausgeben. Gib in den Eigenschaften der Datei (Reiter „Sicherheit“) ' +
        'das Leserecht nur Administratoren, SYSTEM und dem Konto „LOKALER DIENST“.';
end;

// One of the two files: on a drive of this PC, there, and readable for the account of the service
function HttpsFileProblem(FileName: String): String;
var Code: Integer;
begin
  Result := '';
  if (Length(FileName) < 3) or (Copy(FileName, 2, 2) <> ':\') or (Pos('%', FileName) > 0) or (GetDriveType(Copy(FileName, 1, 3)) = 4) then begin
    Result := 'Der Dienst sieht nur Dateien auf diesem PC. Kopiere diese Datei in einen Ordner auf einem Laufwerk dieses PCs: ' + FileName;
    exit;
  end;
  if not FileExists(FileName) then begin Result := 'Diese Datei gibt es nicht: ' + FileName; exit; end;
  Code := FolderRights('-Mode readable -Path ' + Quoted(FileName));
  if Code = 3 then
    Result := 'Der Dienst von Layerholm (Konto „Lokaler Dienst“) darf diese Datei nicht lesen: ' + FileName + #13#10#13#10 +
      'Lege sie in einen Ordner, den er lesen darf, oder gib in den Eigenschaften der Datei (Reiter „Sicherheit“) dem Konto ' +
      '„LOKALER DIENST“ das Leserecht.'
  else if Code <> 0 then Result := 'Das Setup kann nicht prüfen, wer diese Datei lesen darf: ' + FileName;
end;

// Return of tls-check.mjs
function HttpsPairText(Code: Integer): String;
begin
  case Code of
    0: Result := '';
    2: Result := 'Das Zertifikat lässt sich nicht lesen.';
    3: Result := 'Der Schlüssel lässt sich nicht lesen.';
    4: Result := 'Die Datei für das Zertifikat enthält kein Zertifikat im PEM-Format.';
    5: Result := 'Die Datei für den Schlüssel enthält keinen privaten Schlüssel im PEM-Format.';
    6: Result := 'Der Schlüssel ist mit einem Passwort geschützt. Layerholm braucht ihn ohne Passwort.';
    7: Result := 'Zertifikat und Schlüssel passen nicht zusammen.';
    8: Result := 'Das Zertifikat ist abgelaufen.';
    9: Result := 'Das Zertifikat gilt noch nicht. Prüfe das Datum dieses PCs.';
    10: Result := 'Das Zertifikat oder der Schlüssel ist zu schwach oder beschädigt.';
  else
    Result := 'Das Setup konnte Zertifikat und Schlüssel nicht prüfen.';
  end;
end;

// Checked with the Node.js that is installed afterwards. Nothing of the files appears in a message or in the log, only the number.
function HttpsPairProblem(): String;
var Code: Integer;
begin
  ExtractTemporaryFile('check-node.exe');
  ExtractTemporaryFile('tls-check.mjs');
  if not Exec(ExpandConstant('{tmp}\check-node.exe'), Quoted(ExpandConstant('{tmp}\tls-check.mjs')) + ' --check ' + Quoted(HttpsCert()) + ' ' +
    Quoted(HttpsKey()), '', SW_HIDE, ewWaitUntilTerminated, Code) then Code := -1;
  Log('HTTPS: Zertifikat und Schlüssel geprüft, Ergebnis ' + IntToStr(Code));
  Result := HttpsPairText(Code);
end;

// Empty = fine (or HTTPS off)
function HttpsProblem(): String;
begin
  Result := '';
  if not HttpsOn() then exit;
  Result := HttpsPortProblem();
  if Result = '' then Result := HttpsPortTaken();
  if (Result = '') and ((HttpsCert() = '') or (HttpsKey() = '')) then
    Result := 'Wähle die Datei für das Zertifikat und die Datei für den Schlüssel, oder nimm den Haken bei „HTTPS einschalten“ weg.';
  if Result = '' then Result := HttpsFileProblem(HttpsCert());
  if Result = '' then Result := HttpsFileProblem(HttpsKey());
  if Result = '' then Result := HttpsPairProblem();
end;

// "Weiter" on the page. A choice of the last installation whose certificate has since run out may stay: the app then runs over http.
function HttpsPageOk(): Boolean;
var Problem, Hint: String;
begin
  Problem := HttpsProblem();
  Result := Problem = '';
  if Result then begin
    Hint := HttpsKeyShared();
    if Hint <> '' then SuppressibleMsgBox('Hinweis: ' + Hint, mbInformation, MB_OK, IDOK);
    exit;
  end;
  if HttpsKept() then
    Result := SuppressibleMsgBox(Problem + #13#10#13#10 + 'Die Einstellung stammt von der letzten Installation. Trotzdem weiter? ' +
      'Layerholm läuft dann vielleicht nur über http.', mbConfirmation, MB_YESNO, IDYES) = IDYES
  else
    SuppressibleMsgBox(Problem, mbError, MB_OK, IDOK);
end;

// Before anything is changed (also the silent run): a new choice must be in order. A kept one never stops an update (update helper).
function HttpsInstallProblem(): String;
begin
  Result := HttpsProblem();
  if HttpsKeyShared() <> '' then Log('HTTPS-Hinweis: ' + HttpsKeyShared());
  if (Result <> '') and HttpsKept() then begin
    Log('HTTPS wie bisher, die Prüfung meldet: ' + Result);
    Result := '';
  end;
end;

// Lines of the service description
function HttpsEnv(): String;
begin
  Result := '';
  if HttpsOn() then
    Result := '  <env name="HTTPS_PORT" value="' + XmlEsc(GetHttpsPort('')) + '"/>' + #13#10 +
      '  <env name="TLS_CERT" value="' + XmlEsc(HttpsCert()) + '"/>' + #13#10 +
      '  <env name="TLS_KEY" value="' + XmlEsc(HttpsKey()) + '"/>' + #13#10;
end;

// Does the setup want the firewall rule for HTTPS?
function HttpsRule(): Boolean;
begin
  Result := HttpsOn() and (ScopePage.SelectedValueIndex = SCOPE_NETWORK);
end;

// True when the user chose HTTPS on purpose: a switch of a silent installation, or the page differs from the last installation. A plain update
// keeps the choice stored in the app. Asked before the new values are stored (PrepareToInstall).
function HttpsChosenOnPurpose(): Boolean;
begin
  Result := (ExpandConstant('{param:HTTPS|}') <> '') or (ExpandConstant('{param:HTTPSPORT|}') <> '') or
    (ExpandConstant('{param:TLSCERT|}') <> '') or (ExpandConstant('{param:TLSKEY|}') <> '');
  if Result then exit;
  if GetPreviousData('Https', '0') = '1' then Result := not HttpsKept() else Result := HttpsOn();
end;

// Check of the firewall lines in [Run]. The rule may be the one the user added with the command of the app (same name): it goes only when
// HTTPS was chosen on purpose here, or when the app is for this PC only.
function HttpsRuleStale(): Boolean;
begin
  Result := HttpsNewChoice or (ScopePage.SelectedValueIndex = SCOPE_LOCAL);
  if Result then HttpsRuleTouched := True;
end;

// netsh answers 1 when there is no rule of this name
function HttpsRuleMissing(): Boolean;
var Code: Integer;
begin
  Result := False;
  if not HttpsRule() then exit;
  Result := not Exec(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall show rule name="Layerholm (HTTPS Heimnetz)"', '', SW_HIDE,
    ewWaitUntilTerminated, Code) or (Code <> 0);
  if Result then HttpsRuleTouched := True;
end;

procedure RegisterHttpsData(Key: Integer);
begin
  if HttpsOn() then SetPreviousData(Key, 'Https', '1') else SetPreviousData(Key, 'Https', '0');
  SetPreviousData(Key, 'HttpsPort', GetHttpsPort(''));
  SetPreviousData(Key, 'TlsCert', HttpsCert());
  SetPreviousData(Key, 'TlsKey', HttpsKey());
end;

// Page "Bereit zur Installation"
function HttpsReady(NewLine: String): String;
begin
  Result := '';
  if HttpsOn() then Result := NewLine + 'HTTPS: Port ' + GetHttpsPort('')
  else if GetPreviousData('Https', '0') = '1' then Result := NewLine + 'HTTPS: aus';
end;
