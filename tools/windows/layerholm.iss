; Layerholm – installer for Windows (Inno Setup 6)
; The AppId stays so that the setup recognizes an existing installation as an update; the previous data folder (e.g. under C:\ProgramData)
; stays in use unchanged (preselected on the data page), nothing is moved.
; Built by tools/windows/build.ps1 – stage, version and output folder are passed there:
;   ISCC.exe /DStage=<folder> /DAppVersion=<version> /DOutDir=<folder> layerholm.iss
;
; What the setup does:
;  • copies Layerholm and its own Node.js runtime to C:\Program Files\Layerholm (folder changeable in the setup, an update keeps it; nothing to install separately)
;  • sets up the Windows service "Layerholm" (WinSW) – starts with the PC, even without a login
;  • guest gateway (task "Gast-Pforte einrichten", off by default): second service "LayerholmGateway" (until 16.12.2026 "LayerholmPforte"; the setup switches over) with a virtual account, its own folder
;    {commonappdata}\Layerholm-Gateway (before 16.12.2026: "Layerholm-Pforte"), port 3100 open only for the home network (an HTTPS proxy belongs behind it), no instant scan (no clamd on Windows)
;  • opens the Windows firewall only for the home network (private network, own subnet), unless "nur auf diesem PC" is chosen on the page "Erreichbar":
;    then the service gets LAYERHOLM_BIND_DEFAULT=local (the app listens only on 127.0.0.1 and ::1) and there is no firewall rule. The app can change this later.
;  • own HTTPS (page "HTTPS", off by default, https.iss): with the user's own certificate and key the app also listens on a second port
;  • puts "Layerholm" into the start menu (opens the app in the browser)
;  • update helper (task "Update-Helfer einrichten", off by default): a scheduled task without a trigger that runs update-helper\run.mjs as SYSTEM. The app
;    may start it, it then installs a newer release whose signature fits (update-helper\helper.mjs)
;  • Run again = update. Uninstalling leaves the data in place.

#ifndef Stage
  #define Stage "stage"
#endif
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
; version line of the program (layerholm\VERSION, with the number of the release on that day); the update helper reads it from the file properties of the setup
#ifndef VersionText
  #define VersionText AppVersion
#endif
#ifndef OutDir
  #define OutDir "."
#endif

#include "legacy\folder-names.iss"

[Setup]
AppId={{6E2B6C3A-9F7D-4C1E-B5A1-3D2F9C8E7A10}
AppName=Layerholm
AppVersion={#AppVersion}
AppVerName=Layerholm {#AppVersion}
AppPublisher=Layerholm
VersionInfoProductTextVersion={#VersionText}
DefaultDirName={autopf}\Layerholm
DefaultGroupName=Layerholm
DisableProgramGroupPage=yes
; Always show the folder page (also at updates); preselected with the folder chosen earlier (UsePreviousAppDir), otherwise Program Files
DisableDirPage=no
UsePreviousAppDir=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutDir}
OutputBaseFilename=Layerholm-Setup
SetupIconFile={#Stage}\layerholm.ico
UninstallDisplayIcon={app}\layerholm.ico
UninstallDisplayName=Layerholm
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ShowLanguageDialog=no
LicenseFile={#Stage}\app\LICENSE
CloseApplications=no

[Languages]
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

; Own texts addressing the user informally. They override the standard texts from German.isl (which use the formal "auf Ihrem Computer"); the language file itself stays unchanged.
; With a language prefix (de.), so that they certainly apply before the language file. Placeholders ([name], %1, %n) stay as in the original.
[Messages]
de.SetupLdrStartupMessage=%1 wird jetzt installiert. Möchtest du fortfahren?
de.SetupFileMissing=Die Datei %1 fehlt im Installationsordner. Behebe das Problem oder besorge dir eine neue Kopie des Programms.
de.SetupFileCorrupt=Die Setup-Dateien sind beschädigt. Besorge dir eine neue Kopie des Programms.
de.SetupFileCorruptOrWrongVer=Die Setup-Dateien sind beschädigt oder passen nicht zu dieser Setup-Version. Behebe das Problem oder besorge dir eine neue Kopie des Programms.
de.WindowsVersionNotSupported=Dieses Programm läuft nicht auf der Windows-Version deines Computers.
de.AdminPrivilegesRequired=Melde dich als Administrator an, um dieses Programm zu installieren.
de.PowerUserPrivilegesRequired=Melde dich als Administrator oder als Mitglied der Hauptbenutzer-Gruppe an, um dieses Programm zu installieren.
de.SetupAppRunningError=Das Setup hat erkannt, dass %1 gerade läuft.%n%nSchließe alle Fenster des Programms und klicke auf „OK“, um fortzufahren, oder auf „Abbrechen“, um zu beenden.
de.UninstallAppRunningError=Die Deinstallation hat erkannt, dass %1 gerade läuft.%n%nSchließe alle Fenster des Programms und klicke auf „OK“, um fortzufahren, oder auf „Abbrechen“, um zu beenden.
de.PrivilegesRequiredOverrideInstruction=Wähle den Installationsmodus
de.PrivilegesRequiredOverrideText1=%1 lässt sich für alle Benutzer (braucht Administratorrechte) oder nur für dich installieren.
de.PrivilegesRequiredOverrideText2=%1 lässt sich nur für dich oder für alle Benutzer (braucht Administratorrechte) installieren.
de.PrivilegesRequiredOverrideCurrentUser=Installation nur für &dich
de.PrivilegesRequiredOverrideCurrentUserRecommended=Installation nur für &dich (empfohlen)
de.ExitSetupMessage=Das Setup ist noch nicht abgeschlossen. Wenn du jetzt beendest, wird das Programm nicht installiert.%n%nDu kannst das Setup später erneut starten und die Installation abschließen.%n%nSetup beenden?
de.SelectLanguageLabel=Wähle die Sprache für die Installation:
de.BrowseDialogLabel=Wähle einen Ordner und klicke auf „OK“.
de.WelcomeLabel1=Willkommen beim Setup von [name]
de.WelcomeLabel2=Das Setup installiert jetzt [name/ver] auf deinem Computer.%n%nBeende vorher alle anderen Programme.
de.PasswordLabel3=Gib das Passwort ein und klicke auf „Weiter“. Achte auf Groß- und Kleinschreibung.
de.IncorrectPassword=Das Passwort stimmt nicht. Versuche es noch einmal.
de.LicenseLabel=Lies bitte diese wichtigen Informationen, bevor du fortfährst.
de.LicenseLabel3=Lies bitte die Lizenzvereinbarung. Mit der Bildlaufleiste oder der Taste „Bild ab“ blätterst du weiter. Du musst sie akzeptieren, um die Installation fortzusetzen.
de.InfoBeforeLabel=Lies bitte diese wichtigen Informationen, bevor du fortfährst.
de.InfoBeforeClickLabel=Klicke auf „Weiter“, wenn du bereit bist.
de.InfoAfterLabel=Lies bitte diese wichtigen Informationen, bevor du fortfährst.
de.InfoAfterClickLabel=Klicke auf „Weiter“, wenn du bereit bist.
de.UserInfoDesc=Trage bitte deine Daten ein.
de.UserInfoNameRequired=Trage einen Namen ein.
de.SelectDirLabel3=Das Setup installiert [name] in diesen Ordner.
de.SelectDirBrowseLabel=Klicke auf „Weiter“, um fortzufahren. Klicke auf „Durchsuchen“, wenn du einen anderen Ordner wählen willst.
de.CannotInstallToUNCPath=Das Setup kann nicht in einen UNC-Pfad installieren. Ordne dem Netzwerkpfad einen Laufwerksbuchstaben zu, wenn du auf ein Netzlaufwerk installieren willst.
de.InvalidPath=Gib einen vollständigen Pfad mit Laufwerksbuchstaben an, zum Beispiel:%n%nC:\Beispiel%n%noder einen UNC-Pfad in der Form:%n%n\\Server\Freigabe
de.InvalidDrive=Das Laufwerk oder der UNC-Pfad existiert nicht oder ist nicht erreichbar. Wähle einen anderen Ordner.
de.DiskSpaceWarning=Das Setup braucht mindestens %1 KB freien Speicherplatz, auf dem gewählten Laufwerk sind aber nur %2 KB frei.%n%nTrotzdem fortfahren?
de.DirExists=Der Ordner:%n%n%1%n%nexistiert bereits. Willst du trotzdem dorthin installieren?
de.SelectComponentsLabel2=Wähle die Komponenten, die du installieren willst, und klicke auf „Weiter“.
de.NoUninstallWarning=Das Setup hat gefunden, dass diese Komponenten schon auf deinem Computer installiert sind:%n%n%1%n%nDie abgewählten Komponenten werden nicht entfernt.%n%nTrotzdem fortfahren?
de.SelectTasksLabel2=Wähle die zusätzlichen Aufgaben, die das Setup bei der Installation von [name] ausführen soll, und klicke auf „Weiter“.
de.SelectStartMenuFolderBrowseLabel=Klicke auf „Weiter“, um fortzufahren. Klicke auf „Durchsuchen“, wenn du einen anderen Ordner wählen willst.
de.MustEnterGroupName=Gib einen Ordnernamen ein.
de.ReadyLabel1=Das Setup kann [name] jetzt auf deinem Computer installieren.
de.ReadyLabel2a=Klicke auf „Installieren“, um zu beginnen. Mit „Zurück“ prüfst oder änderst du deine Einstellungen.
de.ReadyLabel2b=Klicke auf „Installieren“, um zu beginnen.
de.StopDownload=Willst du den Download wirklich abbrechen?
de.StopExtraction=Willst du das Entpacken wirklich abbrechen?
de.PreviousInstallNotCompleted=Eine frühere Installation oder Deinstallation ist noch nicht abgeschlossen. Starte den Computer neu, um sie zu beenden.%n%nStarte das Setup danach erneut, um [name] zu installieren.
de.CannotContinue=Das Setup kann nicht fortfahren. Klicke auf „Abbrechen“, um es zu beenden.
de.PrepareToInstallNeedsRestart=Das Setup muss deinen Computer neu starten. Starte das Setup danach erneut, um die Installation von [name] abzuschließen.%n%nJetzt neu starten?
de.InstallingLabel=Bitte warte, während das Setup [name] auf deinem Computer installiert.
de.FinishedHeadingLabel=Setup von [name] abgeschlossen
de.FinishedLabelNoIcons=Das Setup hat [name] auf deinem Computer installiert.
de.FinishedLabel=Das Setup hat [name] auf deinem Computer installiert. Starte die Anwendung über die Verknüpfungen im Startmenü.
de.ClickFinish=Klicke auf „Fertigstellen“, um das Setup zu beenden.
de.FinishedRestartLabel=Für die Installation von [name] muss das Setup deinen Computer neu starten. Jetzt neu starten?
de.FinishedRestartMessage=Für die Installation von [name] muss das Setup deinen Computer neu starten.%n%nJetzt neu starten?
de.SelectDiskLabel2=Lege bitte den Datenträger %1 ein und klicke auf „OK“.%n%nLiegen die Dateien in einem anderen Ordner als dem angezeigten, gib den richtigen Pfad ein oder klicke auf „Durchsuchen“.
de.SelectDirectoryLabel=Gib bitte an, wo der nächste Datenträger liegt.
de.SetupAborted=Das Setup konnte nicht abgeschlossen werden.%n%nBehebe das Problem und starte das Setup erneut.
de.ErrorRestartingComputer=Das Setup konnte den Computer nicht neu starten. Starte ihn bitte selbst neu.
de.ConfirmUninstall=Willst du %1 und alle zugehörigen Komponenten wirklich entfernen?
de.UninstallStatusLabel=Bitte warte, während %1 von deinem Computer entfernt wird.
de.UninstalledAll=%1 wurde von deinem Computer entfernt.
de.UninstalledMost=%1 ist entfernt.%n%nEinige Teile ließen sich nicht entfernen. Du kannst sie von Hand löschen.
de.UninstalledAndNeedsRestart=Für die Deinstallation von %1 muss dein Computer neu starten.%n%nJetzt neu starten?
de.ConfirmDeleteSharedFile2=Das System meldet, dass kein Programm die folgende gemeinsame Datei mehr nutzt. Soll das Setup sie entfernen?%nNutzt doch noch ein Programm die Datei, läuft es nach dem Entfernen vielleicht nicht mehr richtig. Bist du unsicher, wähle „Nein“. Die Datei zu behalten schadet deinem System nicht.

[Tasks]
Name: "desktop"; Description: "Verknüpfung auf dem Desktop"; Flags: unchecked
Name: "pforte"; Description: "Gast-Zugang einrichten (Gäste schicken Druckwünsche und Dateien von außen; braucht danach einen HTTPS-Proxy und eine Freigabe im Router)"; Flags: unchecked
Name: "updatehelper"; Description: "Update-Helfer einrichten (schaltet in der App „Updates auf Klick einspielen“ ein; tippst du dort auf „Jetzt installieren“, spielt er die neue Version ein; läuft mit allen Rechten)"; Flags: unchecked

[Files]
; certificate check of the page "HTTPS", only used while the setup runs; first, so that unpacking them is quick
Source: "{#Stage}\runtime\node.exe"; DestName: "check-node.exe"; Flags: dontcopy
Source: "{#Stage}\app\lib\http\tls-check.mjs"; Flags: dontcopy
Source: "port-check.ps1"; Flags: dontcopy
Source: "{#Stage}\app\lib\core\legacy\pre-beta.js"; DestName: "pre-beta.mjs"; Flags: dontcopy
Source: "{#Stage}\app\*"; DestDir: "{app}\app"; Flags: recursesubdirs ignoreversion
Source: "{#Stage}\runtime\*"; DestDir: "{app}\runtime"; Flags: recursesubdirs ignoreversion
Source: "{#Stage}\layerholm-service.exe"; DestDir: "{app}"; Flags: ignoreversion; AfterInstall: WriteServiceXml
Source: "{#Stage}\layerholm.ico"; DestDir: "{app}"; Flags: ignoreversion
; Way back to the previous version (start menu and setup); lies next to app so that swapping app does not touch it
Source: "rollback-windows.ps1"; DestDir: "{app}"; Flags: ignoreversion
; start menu entry "Layerholm Einrichtungscode"
Source: "setup-code-windows.ps1"; DestDir: "{app}"; Flags: ignoreversion
; old name of the way-back script (forwards; valid until the version after next)
Source: "legacy\zurueck-windows.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\LICENSES-WINDOWS.txt"; DestDir: "{app}"; Flags: ignoreversion
; checks and rights of the program and data folder, only used while the setup runs (never installed)
Source: "folder-rights.ps1"; Flags: dontcopy
; second service shell for the guest gateway (only with the task "Gast-Pforte einrichten"); the gateway itself lies in app\gateway (before R32 E1a: app\pforte)
Source: "{#Stage}\layerholm-gateway-service.exe"; DestDir: "{app}"; Flags: ignoreversion; Tasks: pforte; AfterInstall: WriteGatewayXml

; Update helper (only with the task "Update-Helfer einrichten"). It has its own node.exe: during an update started by the helper the one in runtime is replaced.
; The setup then finds this one running too and renames it (HelperNodeAside); the helper removes the old one at its next start.
Source: "update-helper\*"; DestDir: "{app}\update-helper"; Flags: ignoreversion; Tasks: updatehelper
Source: "..\..\layerholm\helper\release-signers"; DestDir: "{app}\update-helper"; Flags: ignoreversion; Tasks: updatehelper
Source: "{#Stage}\runtime\node.exe"; DestDir: "{app}\update-helper"; Flags: ignoreversion; Tasks: updatehelper; BeforeInstall: HelperNodeAside

[INI]
; Start menu entry opens the app in the default browser
Filename: "{app}\Layerholm.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:{code:GetPort}/"

[Icons]
Name: "{autoprograms}\Layerholm"; Filename: "{app}\Layerholm.url"; IconFilename: "{app}\layerholm.ico"; Comment: "Layerholm im Browser öffnen"
; The data folder itself is open only to administrators and the service (customer data, passwords) – the shortcut
; therefore leads into the library, where every Windows user may put models
Name: "{autoprograms}\Layerholm Bibliothek (Modelle)"; Filename: "{code:GetDataDir}\library"
Name: "{autodesktop}\Layerholm"; Filename: "{app}\Layerholm.url"; IconFilename: "{app}\layerholm.ico"; Tasks: desktop
; Shows the set-up code and copies it (before the first account); asks for administrator rights itself
Name: "{autoprograms}\Layerholm Einrichtungscode"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\setup-code-windows.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\layerholm.ico"; Comment: "Den Code für das erste Konto anzeigen"
; Back to the previous version (app.old); the script asks for administrator rights and asks before every change
Name: "{autoprograms}\Layerholm Vorige Fassung wiederherstellen"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\rollback-windows.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\layerholm.ico"; Comment: "Die Fassung vor dem letzten Update wiederherstellen"

[Run]
Filename: "{app}\layerholm-service.exe"; Parameters: "install"; Flags: runhidden waituntilterminated; StatusMsg: "Dienst einrichten …"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm (Heimnetz)"""; Flags: runhidden
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm (Druckersuche)"""; Flags: runhidden
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm (HTTPS Heimnetz)"""; Flags: runhidden; Check: HttpsRuleStale
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Layerholm (Heimnetz)"" dir=in action=allow protocol=TCP localport={code:GetPort} profile=private remoteip=localsubnet"; Flags: runhidden; StatusMsg: "Firewall fürs Heimnetz öffnen …"; Check: ScopeNetwork
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Layerholm (Druckersuche)"" dir=in action=allow protocol=UDP localport=2021,1990 profile=private remoteip=localsubnet program=""{app}\runtime\node.exe"""; Flags: runhidden; Check: ScopeNetwork
; own HTTPS (page "HTTPS"), as narrow as the rule for the home network
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Layerholm (HTTPS Heimnetz)"" dir=in action=allow protocol=TCP localport={code:GetHttpsPort} profile=private remoteip=localsubnet"; Flags: runhidden; Check: HttpsRuleMissing
; Access to the data folder – as chosen on the setup page "Zugriff" (preselected at updates, a change works in
; both directions). By default all Windows users may read under C:\ProgramData – then every account on the PC
; (even a guest or child account) could copy the database with customers, invoices and stored passwords.
; Locked = only SYSTEM (S-1-5-18, the service) and administrators (S-1-5-32-544); SIDs instead of names, because the groups have
; different names depending on the Windows language. Owner = administrators: a folder created beforehand by someone else no longer belongs to them.
; Owner and rights of everything inside are set anew (like the gateway folder): whoever created files there beforehand (a planted database) or got
; an entry of their own keeps no access. Links are not entered (folder-rights.ps1 -Mode reset, never icacls /T). Not when the data folder is a drive or overlaps the program folder (DataRecursive).
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /setowner *S-1-5-32-544 /L"; Flags: runhidden waituntilterminated; StatusMsg: "Datenordner absichern …"
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /reset /L"; Flags: runhidden waituntilterminated; Check: DataRecursive
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F"; Flags: runhidden waituntilterminated; Check: AccessLocked
; "All users may read": exactly that, set here and not inherited. Outside C:\ProgramData (e.g. on D:) the inherited rights let every user CHANGE files,
; also the database. Then remove the library exception (if it was locked before).
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-32-545:(OI)(CI)RX"; Flags: runhidden waituntilterminated; StatusMsg: "Datenordner-Rechte zurücksetzen …"; Check: AccessOpen
; Everything inside only now: it inherits the rights set on the folder itself above. Before the library rules, which it would undo.
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""{tmp}\folder-rights.ps1"" -Mode reset -Path ""{code:GetDataDir}"""; Flags: runhidden waituntilterminated; Check: DataRecursive
; Library and print folder for everyone: models and sliced files are put there directly in Explorer – users (S-1-5-32-545) may read and write there
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\library"" /grant *S-1-5-32-545:(OI)(CI)M /L"; Flags: runhidden waituntilterminated; Check: AccessLibraryOpen
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\library"" /remove:g *S-1-5-32-545 /L"; Flags: runhidden waituntilterminated; Check: AccessLibraryClosed
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\library"" /remove:g *S-1-5-32-545 /L"; Flags: runhidden waituntilterminated; Check: AccessOpen
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\printfiles"" /grant *S-1-5-32-545:(OI)(CI)M /L"; Flags: runhidden waituntilterminated; Check: AccessLibraryOpen
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\printfiles"" /remove:g *S-1-5-32-545 /L"; Flags: runhidden waituntilterminated; Check: AccessLibraryClosed
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\printfiles"" /remove:g *S-1-5-32-545 /L"; Flags: runhidden waituntilterminated; Check: AccessOpen
; Service runs as the restricted account "LocalService" (S-1-5-19), not as LocalSystem (external review 29.11., EXT-5):
; only data and log folders are writable for it. Program files stay read-only.
; a1b-7 (check run 10): write right only for the service SID "NT SERVICE\Layerholm" instead of for all services under LocalService. The account
; stays LocalService, but through "sc sidtype … unrestricted" the service gets its own SID into the token. If that does not work
; (ServiceSidActive = False), the previous permission for S-1-5-19 stays – the app then runs in any case.
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /grant ""NT SERVICE\Layerholm:(OI)(CI)M"""; Flags: runhidden waituntilterminated; StatusMsg: "Rechte für den Dienst …"; Check: ServiceSidActive
Filename: "{sys}\icacls.exe"; Parameters: """{app}\logs"" /grant ""NT SERVICE\Layerholm:(OI)(CI)M"""; Flags: runhidden waituntilterminated; Check: ServiceSidActive
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /remove:g *S-1-5-19"; Flags: runhidden waituntilterminated; Check: ServiceSidActive
Filename: "{sys}\icacls.exe"; Parameters: """{app}\logs"" /remove:g *S-1-5-19"; Flags: runhidden waituntilterminated; Check: ServiceSidActive
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /grant *S-1-5-19:(OI)(CI)M"; Flags: runhidden waituntilterminated; StatusMsg: "Rechte für den Dienst …"; Check: not ServiceSidActive
Filename: "{sys}\icacls.exe"; Parameters: """{app}\logs"" /grant *S-1-5-19:(OI)(CI)M"; Flags: runhidden waituntilterminated; Check: not ServiceSidActive
; --- Guest gateway (M5): own service "LayerholmGateway" with the virtual service account "NT SERVICE\LayerholmGateway", only with the task "Gast-Pforte einrichten".
; No instant scan on Windows (no clamd, E5): the app checks guest files itself. If it failed (GatewayState = -1) the service is removed again
; and never started as LocalSystem. The gateway folder belongs to administrators and the service account; the app's data folder locks out the service account by a deny entry.
Filename: "{app}\layerholm-gateway-service.exe"; Parameters: "install"; Flags: runhidden waituntilterminated; StatusMsg: "Gast-Zugang einrichten …"; Tasks: pforte
; Order (N2, security review 10.12.): 1. the gateway folder itself (link/junction or foreign owner: remove and create anew), 2. set owner and rights of the folder,
; so that no non-administrator can put files into it any more, 3. only then check the files (link or foreign owner: discard), 4. set owner and rights anew in the whole folder
; (folder-rights.ps1 -Mode reset: links are not entered). So no time window remains between check and rights.
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""$d='{code:GetGatewayDir}'; if (Test-Path -LiteralPath $d) {{ $item=Get-Item -LiteralPath $d -Force; if ($item.LinkType) {{ [System.IO.Directory]::Delete($d) } else {{ $o=(Get-Acl -LiteralPath $d).GetOwner([System.Security.Principal.SecurityIdentifier]).Value; if ($o -notin 'S-1-5-32-544','S-1-5-18') {{ Rename-Item -LiteralPath $d -NewName ((Split-Path -Leaf $d) + '.fremd-' + (Get-Date -Format yyyyMMddHHmmss)) -Force } } }; if (-not (Test-Path -LiteralPath $d)) {{ New-Item -ItemType Directory -Path $d -Force | Out-Null }"""; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetGatewayDir}"" /setowner *S-1-5-32-544 /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetGatewayDir}"" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""$d='{code:GetGatewayDir}'; if (Test-Path -LiteralPath $d) {{ foreach ($n in 'sync-key.json','gateway.db','gateway.db-wal','gateway.db-shm','separation.json','sync-schluessel.json','pforte.db','pforte.db-wal','pforte.db-shm','trennung.json','pforte.env') {{ $p=Join-Path $d $n; if (Test-Path -LiteralPath $p) {{ $o=(Get-Acl -LiteralPath $p).GetOwner([System.Security.Principal.SecurityIdentifier]).Value; $item=Get-Item -LiteralPath $p -Force; if ($item.LinkType -or ($o -notin 'S-1-5-32-544','S-1-5-18' -and $o -notlike 'S-1-5-80-*')) {{ Remove-Item -LiteralPath $p -Force -Recurse } } } }"""; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""{tmp}\folder-rights.ps1"" -Mode reset -Path ""{code:GetGatewayDir}"""; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetGatewayDir}"" /reset /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetGatewayDir}"" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F ""NT SERVICE\LayerholmGateway:(OI)(CI)M"""; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{app}\logs-gateway"" /grant ""NT SERVICE\LayerholmGateway:(OI)(CI)M"""; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
; An existing deny entry is removed before it is set: otherwise every update adds another identical entry (mwin case 2)
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /remove:d ""NT SERVICE\LayerholmGateway"""; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}"" /deny ""NT SERVICE\LayerholmGateway:(OI)(CI)F"""; Flags: runhidden waituntilterminated; StatusMsg: "Datenordner für den Gast-Zugang sperren …"; Tasks: pforte; Check: GatewayReady
; A direct allow (here for users on "library" and "printfiles") beats an inherited deny, and the service account is a member of users: hence the same deny directly there.
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\library"" /remove:d ""NT SERVICE\LayerholmGateway"" /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\library"" /deny ""NT SERVICE\LayerholmGateway:(OI)(CI)F"" /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\printfiles"" /remove:d ""NT SERVICE\LayerholmGateway"" /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\printfiles"" /deny ""NT SERVICE\LayerholmGateway:(OI)(CI)F"" /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayReady
; Key for the app: creates the gateway key file (only if it is missing) and copies it into the app's data folder (side effect in the check)
Filename: "{sys}\cmd.exe"; Parameters: "/C exit 0"; Flags: runhidden; Tasks: pforte; Check: GatewayKeyReady
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\gateway-key.json"" /inheritance:r /grant:r *S-1-5-18:F *S-1-5-32-544:F ""NT SERVICE\Layerholm:R"" /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayKeyExists and ServiceSidActive
Filename: "{sys}\icacls.exe"; Parameters: """{code:GetDataDir}\gateway-key.json"" /inheritance:r /grant:r *S-1-5-18:F *S-1-5-32-544:F *S-1-5-19:R /L"; Flags: runhidden waituntilterminated; Tasks: pforte; Check: GatewayKeyExists and not ServiceSidActive
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm Gast-Pforte"""; Flags: runhidden; Tasks: pforte
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Layerholm Gast-Pforte"" dir=in action=allow protocol=TCP localport=3100 profile=private remoteip=localsubnet"; Flags: runhidden; StatusMsg: "Firewall für den Gast-Zugang öffnen …"; Tasks: pforte; Check: GatewayReady
Filename: "{app}\layerholm-gateway-service.exe"; Parameters: "start"; Flags: runhidden waituntilterminated; StatusMsg: "Gast-Zugang starten …"; Tasks: pforte; Check: GatewayReady
; Update helper: the task for it, or its removal when it is no longer chosen. After the service exists: the service gets the right to start the task.
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""{app}\update-helper\update-task.ps1"" -Mode install"; Flags: runhidden waituntilterminated; StatusMsg: "Update-Helfer einrichten …"; Tasks: updatehelper
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""{app}\update-helper\update-task.ps1"" -Mode remove"; Flags: runhidden waituntilterminated; Check: HelperNoLongerChosen
Filename: "{app}\layerholm-service.exe"; Parameters: "start"; Flags: runhidden waituntilterminated; StatusMsg: "Layerholm starten …"
; with the set-up code in the address while there is one (BrowserTarget); postinstall starts it as the normal user
Filename: "{code:BrowserTarget}"; Description: "Layerholm jetzt im Browser öffnen"; Flags: postinstall shellexec nowait skipifsilent; Check: BrowserCanOpen

[UninstallRun]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""{app}\update-helper\update-task.ps1"" -Mode remove"; Flags: runhidden waituntilterminated; RunOnceId: "UpdateHelferWeg"; Check: HelperThere
Filename: "{app}\layerholm-pforte-dienst.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "PforteAltStop"; Check: GatewayExeOldExists
Filename: "{app}\layerholm-pforte-dienst.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "PforteAltWeg"; Check: GatewayExeOldExists
Filename: "{app}\layerholm-gateway-service.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "PforteStop"; Check: GatewayExeExists
Filename: "{app}\layerholm-gateway-service.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "PforteWeg"; Check: GatewayExeExists
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm Gast-Pforte"""; Flags: runhidden; RunOnceId: "FwPforteWeg"
Filename: "{app}\layerholm-service.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "DienstStop"; Check: ServiceExeExists
Filename: "{app}\layerholm-service.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "DienstWeg"; Check: ServiceExeExists
; installation made before 22.12.2026 whose service shell still has the old name (the update removes it; this covers a half-finished update)
Filename: "{app}\layerholm-dienst.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "DienstAltStop"; Check: ServiceExeOldExists
Filename: "{app}\layerholm-dienst.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "DienstAltWeg"; Check: ServiceExeOldExists
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm (Heimnetz)"""; Flags: runhidden; RunOnceId: "FwWeg"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm (Druckersuche)"""; Flags: runhidden; RunOnceId: "FwWeg2"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Layerholm (HTTPS Heimnetz)"""; Flags: runhidden; RunOnceId: "FwHttpsWeg"

[InstallDelete]
; until 18.12.2026 the two start menu entries had a dash in their names; the update removes the old files so that no duplicates remain
Type: files; Name: "{autoprograms}\Layerholm – Bibliothek (Modelle).lnk"
Type: files; Name: "{autoprograms}\Layerholm – Vorige Fassung wiederherstellen.lnk"
; since 22.12.2026 the service shell is layerholm-service.exe and the licence file LICENSES-WINDOWS.txt. The service itself is removed
; in PrepareToInstall (with the old shell if that is what is there); here the old files go, so that no stale service shell stays behind
Type: files; Name: "{app}\layerholm-dienst.exe"
Type: files; Name: "{app}\layerholm-dienst.xml"
Type: files; Name: "{app}\layerholm-dienst.xml.before-rollback"
Type: files; Name: "{app}\layerholm-dienst.xml.vor-rueckweg"
Type: files; Name: "{app}\LIZENZEN-WINDOWS.txt"

[UninstallDelete]
Type: files; Name: "{app}\update-helper\node-old.exe"
Type: dirifempty; Name: "{app}\update-helper"
Type: filesandordirs; Name: "{app}\update-state"
Type: files; Name: "{app}\Layerholm.url"
Type: files; Name: "{app}\layerholm-service.xml"
Type: files; Name: "{app}\layerholm-service.xml.before-rollback"
Type: files; Name: "{app}\layerholm-dienst.xml"
Type: files; Name: "{app}\layerholm-gateway-service.xml"
Type: files; Name: "{app}\layerholm-pforte-dienst.xml"
Type: files; Name: "{app}\layerholm-pforte-dienst.exe"
Type: files; Name: "{app}\layerholm-dienst.xml.before-rollback"
Type: files; Name: "{app}\layerholm-dienst.xml.vor-rueckweg"
Type: files; Name: "{app}\layerholm-gateway-service.xml.before-rollback"
Type: files; Name: "{app}\layerholm-gateway-service.xml.vor-rueckweg"
Type: files; Name: "{app}\layerholm-pforte-dienst.xml.before-rollback"
Type: files; Name: "{app}\layerholm-pforte-dienst.xml.vor-rueckweg"
; only the service logs, never a whole folder: the installation may sit in a folder that holds other files (sec13b-1)
Type: files; Name: "{app}\logs-gateway\layerholm*"
Type: dirifempty; Name: "{app}\logs-gateway"
Type: files; Name: "{app}\logs-pforte\layerholm*"
Type: dirifempty; Name: "{app}\logs-pforte"
Type: files; Name: "{app}\logs\layerholm*"
Type: dirifempty; Name: "{app}\logs"
Type: filesandordirs; Name: "{app}\app.old"
; the version before app.old while a setup runs, and a folder a setup could not delete completely
Type: filesandordirs; Name: "{app}\app.older"
Type: filesandordirs; Name: "{app}\app.delete"
Type: filesandordirs; Name: "{app}\{#PreviousFolderBefore}"

[Code]
var
  DataPage: TInputDirWizardPage;
  PortPage: TInputQueryWizardPage;
  ScopePage: TInputOptionWizardPage;
  AccessPage: TInputOptionWizardPage;

// Access to the data folder (page "Zugriff"): 0 = locked, library and print folder for everyone (recommended), 1 = completely locked,
// 2 = Windows default (all users may read)
const
  ACCESS_LOCKED_LIBRARY_OPEN = 0;
  ACCESS_LOCKED = 1;
  ACCESS_OPEN = 2;

// Reachability (page "Erreichbar"): 0 = on this PC and in the home network (default, as before), 1 = only on this PC
const
  SCOPE_NETWORK = 0;
  SCOPE_LOCAL = 1;

// entry of the installation in Windows (Inno Setup creates it at every installation)
const
  UNINSTALL_KEY = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{6E2B6C3A-9F7D-4C1E-B5A1-3D2F9C8E7A10}_is1';

function FolderRights(Params: String): Integer;
var Code: Integer;
begin
  ExtractTemporaryFile('folder-rights.ps1');
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + ExpandConstant('{tmp}\folder-rights.ps1') + '" ' + Params,
    '', SW_HIDE, ewWaitUntilTerminated, Code) then Code := -1;
  Log('Ordner prüfen (' + Params + '): ' + IntToStr(Code));
  Result := Code;
end;

// A path for the command line of the script: without a backslash at the end (it would swallow the closing quote)
function Quoted(Path: String): String;
begin
  Result := Path;
  while (Length(Result) > 0) and (Result[Length(Result)] = '\') do Delete(Result, Length(Result), 1);
  Result := '"' + Result + '"';
end;

function XmlEsc(S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '&', '&amp;', True);
  StringChangeEx(Result, '<', '&lt;', True);
  StringChangeEx(Result, '>', '&gt;', True);
  StringChangeEx(Result, '"', '&quot;', True);
end;

#include "https.iss"

// data of the earlier Windows variant (start-windows.cmd) – it keeps being used
function OldDataDir(): String;
begin
  Result := ExpandConstant('{localappdata}\Layerholm');
  if not FileExists(Result + '\layerholm.db') then Result := '';
end;

procedure InitializeWizard();
var Def: String;
begin
  Def := GetPreviousData('Daten', '');
  if Def = '' then Def := OldDataDir();
  if Def = '' then Def := ExpandConstant('{commonappdata}\Layerholm');
  DataPage := CreateInputDirPage(wpSelectDir, 'Datenordner',
    'Wo soll Layerholm seine Daten ablegen?',
    'Hier liegen Datenbank, tägliche Sicherungen, Druckdateien, Fotos und die Modell-Bibliothek. ' +
    'Der Ordner bleibt beim Deinstallieren erhalten.' + #13#10#13#10 +
    'Tipp: Ein Netzlaufwerk (Z:\…) geht hier nicht, der Dienst sieht nur lokale Laufwerke. ' +
    'Für die Modell-Bibliothek auf dem NAS später in der App einen Pfad wie \\nas\freigabe eintragen.',
    False, 'Layerholm');
  DataPage.Add('Datenordner:');
  DataPage.Values[0] := Def;
  // silent installation: /DATA="D:\folder" chooses the data folder (otherwise the previous one or the default)
  if ExpandConstant('{param:DATA|}') <> '' then DataPage.Values[0] := ExpandConstant('{param:DATA|}');
  if OldDataDir() <> '' then
    DataPage.SubCaptionLabel.Caption := DataPage.SubCaptionLabel.Caption + #13#10#13#10 +
      'Gefunden: Daten der früheren Variante (start-windows.cmd), sie werden weiter benutzt.';

  PortPage := CreateInputQueryPage(DataPage.ID, 'Port',
    'Unter welcher Nummer soll Layerholm im Netz erreichbar sein?',
    'Normalerweise einfach 3000 lassen. Nur ändern, wenn auf diesem PC schon ein anderes Programm Port 3000 benutzt.' + #13#10 +
    'Die App ist danach unter http://localhost:<Port> erreichbar, vom Handy unter http://<Name dieses PCs>:<Port>.');
  PortPage.Add('Port:', False);
  PortPage.Values[0] := GetPreviousData('Port', '3000');

  ScopePage := CreateInputOptionPage(PortPage.ID, 'Erreichbar',
    'Wer darf Layerholm aufrufen?',
    'Du kannst das später in der App ändern: Einstellungen › Konto && Benutzer › Erreichbar. Danach musst du den Dienst neu starten.' + #13#10 +
    'Der Gast-Zugang (Port 3100) bleibt in beiden Fällen im Heimnetz erreichbar.', True, False);
  ScopePage.Add('Auf diesem PC und im Heimnetz. Handy, Tablet und andere Geräte im Heimnetz kommen an Layerholm heran. Das Setup öffnet dafür die Windows-Firewall.');
  ScopePage.Add('Nur auf diesem PC. Nur der Browser auf diesem Rechner kommt an Layerholm heran. Die Firewall bleibt zu.');
  ScopePage.SelectedValueIndex := StrToIntDef(GetPreviousData('Erreichbar', '0'), SCOPE_NETWORK);
  // silent installation: /LISTEN=local or /LISTEN=network fixes the choice (otherwise the previous one or the default applies)
  if ExpandConstant('{param:LISTEN|}') = 'local' then ScopePage.SelectedValueIndex := SCOPE_LOCAL
  else if ExpandConstant('{param:LISTEN|}') = 'network' then ScopePage.SelectedValueIndex := SCOPE_NETWORK;

  HttpsPageCreate(ScopePage.ID);

  AccessPage := CreateInputOptionPage(HttpsPage.ID, 'Zugriff auf den Datenordner',
    'Wer darf auf diesem PC in den Datenordner schauen?',
    'Im Datenordner liegen die Datenbank mit Kunden und Rechnungen sowie gespeicherte Passwörter (Mail, NAS). ' +
    'Die App selbst ist davon nicht betroffen: Du öffnest sie im Browser mit eigener Anmeldung.', True, False);
  AccessPage.Add('Nur Administratoren, Bibliothek (Modelle) und Druckordner dürfen alle Benutzer nutzen (empfohlen)');
  AccessPage.Add('Nur Administratoren, auch Bibliothek und Druckordner');
  AccessPage.Add('Alle Benutzer dieses PCs dürfen lesen (Windows-Standard, z. B. wenn nur du den PC benutzt)');
  AccessPage.SelectedValueIndex := StrToIntDef(GetPreviousData('Zugriff', '0'), ACCESS_LOCKED_LIBRARY_OPEN);
  // silent installation: /ACCESS=library, locked or open (otherwise the previous choice or the default)
  if ExpandConstant('{param:ACCESS|}') = 'library' then AccessPage.SelectedValueIndex := ACCESS_LOCKED_LIBRARY_OPEN
  else if ExpandConstant('{param:ACCESS|}') = 'locked' then AccessPage.SelectedValueIndex := ACCESS_LOCKED
  else if ExpandConstant('{param:ACCESS|}') = 'open' then AccessPage.SelectedValueIndex := ACCESS_OPEN;
  // Ready page: long paths wrap instead of being cut off at the right edge (no horizontal scroll bar); only a vertical one remains
  WizardForm.ReadyMemo.WordWrap := True;
  WizardForm.ReadyMemo.ScrollBars := ssVertical;
end;

// True when the user chose the scope on purpose: /LISTEN=... given, or the page value differs from the previous installation.
// A plain update without either keeps the choice stored in the app.
function ScopeChosenOnPurpose(): Boolean;
var Param, Prev: String;
begin
  Param := ExpandConstant('{param:LISTEN|}');
  Prev := GetPreviousData('Erreichbar', '');
  Result := (Param = 'local') or (Param = 'network') or ((Prev <> '') and (Prev <> IntToStr(ScopePage.SelectedValueIndex)));
end;

// Check for the firewall lines in [Run]: rules exist only with "on this PC and in the home network"
function ScopeNetwork(): Boolean;
begin
  Result := ScopePage.SelectedValueIndex = SCOPE_NETWORK;
end;

// Line for the service description: only with "only on this PC" (the app reads LAYERHOLM_BIND_DEFAULT and listens only on 127.0.0.1 and ::1)
function BindEnv(): String;
begin
  if ScopePage.SelectedValueIndex = SCOPE_LOCAL then Result := '  <env name="LAYERHOLM_BIND_DEFAULT" value="local"/>' + #13#10 else Result := '';
end;

// Checks for the icacls lines in [Run]
function AccessLocked(): Boolean;
begin
  Result := AccessPage.SelectedValueIndex <> ACCESS_OPEN;
end;

function AccessLibraryOpen(): Boolean;
begin
  Result := AccessPage.SelectedValueIndex = ACCESS_LOCKED_LIBRARY_OPEN;
end;

function AccessLibraryClosed(): Boolean;
begin
  Result := AccessPage.SelectedValueIndex = ACCESS_LOCKED;
end;

function AccessOpen(): Boolean;
begin
  Result := AccessPage.SelectedValueIndex = ACCESS_OPEN;
end;

var
  SidState: Integer; // 0 = not tried yet, 1 = service SID set up, -1 = failed

// Switch on the service SID (a1b-7): runs at the first call from [Run], after "layerholm-service.exe install" (the service must exist).
// Every installation sets the service up anew, so "sc sidtype" applies again at every update.
function ServiceSidActive(): Boolean;
var Code: Integer;
begin
  if SidState = 0 then begin
    if Exec(ExpandConstant('{sys}\sc.exe'), 'sidtype Layerholm unrestricted', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then SidState := 1
    else SidState := -1;
    Log('Dienst-SID (sc sidtype): ' + IntToStr(SidState) + ', Code ' + IntToStr(Code));
  end;
  Result := SidState = 1;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var P: Integer;
begin
  Result := True;
  // the silent run is checked in PrepareToInstall
  if (CurPageID = HttpsPage.ID) and not WizardSilent then Result := HttpsPageOk();
  if CurPageID = PortPage.ID then begin
    P := StrToIntDef(Trim(PortPage.Values[0]), 0);
    if (P < 1024) or (P > 65535) then begin
      MsgBox('Bitte eine Zahl zwischen 1024 und 65535 eingeben (normal: 3000).', mbError, MB_OK);
      Result := False;
    end;
  end;
  if CurPageID = DataPage.ID then begin
    if (Length(DataPage.Values[0]) >= 2) and (DataPage.Values[0][2] = ':') and (GetDriveType(Copy(DataPage.Values[0], 1, 3)) = 4) then begin
      MsgBox('Das ist ein Netzlaufwerk, das sieht der Layerholm-Dienst nicht. Bitte einen Ordner auf diesem PC wählen.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function GetPort(Param: String): String;
begin
  Result := Trim(PortPage.Values[0]);
  if Result = '' then Result := '3000';
end;

function GetDataDir(Param: String): String;
begin
  Result := RemoveBackslashUnlessRoot(DataPage.Values[0]);
end;

// Page "Bereit zur Installation": Inno itself shows target folder and tasks, here data folder, port, access and network are added.
// At an update the values of the previous installation are preselected in the pages; unchanged ones carry "(übernommen)".
function KeptMark(Value, Previous: String): String;
begin
  if (Previous <> '') and (Value = Previous) then Result := ' (übernommen)' else Result := '';
end;

function ScopeText(Index: Integer): String;
begin
  if Index = SCOPE_LOCAL then Result := 'Nur auf diesem PC (keine Firewall-Regel)' else Result := 'Auf diesem PC und im Heimnetz (Firewall nur im privaten Netz)';
end;

function AccessText(Index: Integer): String;
begin
  case Index of
    ACCESS_LOCKED_LIBRARY_OPEN: Result := 'Nur Administratoren, Bibliothek und Druckordner für alle';
    ACCESS_LOCKED: Result := 'Nur Administratoren, auch Bibliothek und Druckordner';
  else
    Result := 'Alle Benutzer dieses PCs dürfen lesen';
  end;
end;

// [InstallDelete]: empty the old program folder only when the data folder is not inside it
function DataNotInProgram(): Boolean;
var
  ProgDir, Data: String;
begin
  ProgDir := Lowercase(AddBackslash(ExpandConstant('{app}\app')));
  Data := Lowercase(AddBackslash(GetDataDir('')));
  Result := Pos(ProgDir, Data) <> 1;
end;

var
  AppBackedUp: Boolean; // the previous version is ready as {app}\app.old (way back, check run 10, BT10-02)

// An older setup or way back script left the previous version under its old name. This setup never writes that name, so it is the newer one
// and takes the place of Old. Return: empty = fine, otherwise error text.
function AdoptPreviousFolder(Old: String): String;
var Before: String;
begin
  Result := '';
  Before := ExpandConstant('{app}\{#PreviousFolderBefore}');
  if not DirExists(Before) then exit;
  if DirExists(Old) then DelTree(Old, True, True, True);
  if not RenameFile(Before, Old) then
    Result := 'Der Ordner ' + Before + ' (die vorige Fassung) lässt sich nicht in ' + Old + ' umbenennen. Bitte schließe Programme, die darin offen sind, ' +
      'und starte das Setup erneut.';
end;

// Do both program folders hold the same version? A missing or empty VERSION never counts as the same.
function SameVersion(One, Other: String): Boolean;
var A, B: AnsiString;
begin
  Result := LoadStringFromFile(One + '\VERSION', A) and LoadStringFromFile(Other + '\VERSION', B);
  if Result then Result := (Trim(String(A)) <> '') and (Trim(String(A)) = Trim(String(B)));
end;

// Delete a program folder: renamed first, so that a file held open never leaves a half deleted folder under the name of a version.
// Return: is the name free?
function DropFolder(Folder: String): Boolean;
var Away: String;
begin
  Away := ExpandConstant('{app}\app.delete');
  if DirExists(Away) then DelTree(Away, True, True, True);
  if DirExists(Folder) and RenameFile(Folder, Away) and not DelTree(Away, True, True, True) then Log('Rest bleibt liegen: ' + Away);
  Result := not DirExists(Folder);
end;

// The version before app.old comes back under the name app.old, if that name is free
procedure OlderBack();
var Older, Old: String;
begin
  Older := ExpandConstant('{app}\app.older'); Old := ExpandConstant('{app}\app.old');
  if not DirExists(Older) or DirExists(Old) then exit;
  if RenameFile(Older, Old) then Log('Fassung davor liegt wieder als app.old bereit') else Log('app.older lässt sich nicht umbenennen: ' + Older);
end;

// The new version runs: one previous version stays as app.old. If the setup installed the version that was already there (a repair),
// app.old is that same version and the one before it (app.older) is the real way back.
procedure TidyPreviousVersions();
var Older, Old: String;
begin
  Older := ExpandConstant('{app}\app.older'); Old := ExpandConstant('{app}\app.old');
  if not DirExists(Older) then exit;
  if DirExists(Old) and SameVersion(ExpandConstant('{app}\app'), Old) then begin
    Log('Gleiche Fassung wie bisher, die vorige Fassung bleibt erhalten');
    if not DropFolder(Old) then Log('app.old lässt sich nicht löschen, das nächste Setup räumt auf: ' + Old);
  end else if DirExists(Old) and not DropFolder(Older) then
    Log('app.older lässt sich nicht löschen, das nächste Setup räumt auf: ' + Older);
  OlderBack();
end;

// Move the program files of the previous version aside (after stopping the service, before copying) – otherwise deleted
// modules and old folders (e.g. tools\) stayed and kept running along. The folder used to be deleted here: if the new version
// did not run afterwards, there was no way back (BT10-02). Now it is renamed to app.old and only fetched back when the new version does not
// start. What was app.old before waits as app.older until the new version runs (TidyPreviousVersions). An interrupted setup may leave
// app.older behind; the first lines here sort that out. The data lies separately (GetDataDir); if the data folder is exceptionally inside
// the program folder, nothing is moved.
// Return: empty = fine, otherwise error text (the setup then aborts, the previous version stays unchanged).
function BackupOldProgramFiles(): String;
var Folder, Old, Older: String;
begin
  Result := '';
  AppBackedUp := False;
  Folder := ExpandConstant('{app}\app');
  Old := ExpandConstant('{app}\app.old');
  Older := ExpandConstant('{app}\app.older');
  Log('Alte Programmdateien sichern: ' + Folder + ' -> ' + Old);
  OlderBack();
  if not DirExists(Folder) then begin
    // an aborted setup had already renamed the folder: app.old is the version to go back to
    AppBackedUp := FileExists(Old + '\server.js');
    exit;
  end;
  if not DataNotInProgram() then begin
    Log('Alte Programmdateien bleiben (Datenordner liegt darin): ' + Folder);
    exit;
  end;
  Result := AdoptPreviousFolder(Old);
  if Result <> '' then exit;
  // Completion mark (D2, bt2d2-03): a setup aborted earlier left "app" half copied behind (mark .setup-running still lies
  // in it, or server.js is missing). Then "app.old" is the good version and is kept; the half "app" is deleted.
  // Run for real by setup-check.ps1 ('aborted setup: ...').
  if DirExists(Old) and (FileExists(Folder + '\.setup-running') or FileExists(Folder + '\{#SetupMarkerBefore}') or not FileExists(Folder + '\server.js')) then begin
    Log('Programmordner ist unvollständig (abgebrochenes Setup), app.old bleibt die bisherige Fassung: ' + Folder);
    if not DelTree(Folder, True, True, True) then begin
      Result := 'Der unvollständige Programmordner ' + Folder + ' (Rest eines abgebrochenen Setups) lässt sich nicht löschen. ' +
        'Bitte schließe Programme, die darin offen sind, und starte das Setup erneut. Die letzte gute Fassung liegt unverändert in ' + Old + '.';
      exit;
    end;
    AppBackedUp := True;
    exit;
  end;
  // both there: the last setup ended before its tidying. Of three versions the superfluous one goes
  if DirExists(Older) then begin
    if SameVersion(Folder, Old) then DropFolder(Old) else DropFolder(Older);
  end;
  if DirExists(Old) and not RenameFile(Old, Older) then begin
    Result := 'Der Ordner ' + Old + ' (die vorvorige Fassung) lässt sich nicht umbenennen. Bitte schließe Programme, die darin offen sind, ' +
      'oder lösche den Ordner von Hand, und starte das Setup erneut. Die bisherige Fassung ist unverändert.';
    exit;
  end;
  if RenameFile(Folder, Old) then begin
    AppBackedUp := True;
    Log('Bisherige Fassung gesichert: ' + Old);
  end else begin
    OlderBack();
    Result := 'Die bisherige Fassung (' + Folder + ') lässt sich nicht sichern, vermutlich hält ein Programm sie offen. ' +
      'Bitte schließe Fenster, die den Ordner zeigen, und starte das Setup erneut. Die bisherige Fassung ist unverändert.';
  end;
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'Daten', GetDataDir(''));
  SetPreviousData(PreviousDataKey, 'Port', GetPort(''));
  SetPreviousData(PreviousDataKey, 'Erreichbar', IntToStr(ScopePage.SelectedValueIndex));
  SetPreviousData(PreviousDataKey, 'Zugriff', IntToStr(AccessPage.SelectedValueIndex));
  RegisterHttpsData(PreviousDataKey);
end;

// ---- Guest gateway (M5) ----
var
  GatewayState: Integer; // 0 = not tried yet, 1 = virtual service account set up, -1 = failed (service removed again)

// Data folder of the gateway: separate from the app's data folder, only for administrators and the gateway's service account
function GetGatewayDir(Param: String): String;
begin
  Result := ExpandConstant('{commonappdata}\Layerholm-Gateway');
  // Update from before 16.12.2026 (E2-Rest): the folder was called "Layerholm-Pforte". GatewayDirMove renames it once the services are removed;
  // as long as that did not happen (folder held open), the old folder stays in use and nothing is lost.
  if (not DirExists(Result)) and DirExists(ExpandConstant('{commonappdata}\Layerholm-Pforte')) then Result := ExpandConstant('{commonappdata}\Layerholm-Pforte');
end;

// Update: "Layerholm-Pforte" becomes Layerholm-Gateway (one rename, owner and rights stay; the service XML written afterwards names the new folder).
// Both folders there: nothing is mixed, the new one counts. Failure: the old folder stays in use (GetGatewayDir).
procedure GatewayDirMove();
var OldDir, NewDir: String;
begin
  OldDir := ExpandConstant('{commonappdata}\Layerholm-Pforte'); NewDir := ExpandConstant('{commonappdata}\Layerholm-Gateway');
  if not DirExists(OldDir) then exit;
  if DirExists(NewDir) then begin Log('Gast-Zugang: Layerholm-Pforte und Layerholm-Gateway liegen beide da; es gilt Layerholm-Gateway, Layerholm-Pforte bleibt unberührt'); exit; end;
  if RenameFile(OldDir, NewDir) then Log('Gast-Zugang: Datenordner heißt jetzt ' + NewDir)
  else Log('Gast-Zugang: Datenordner ' + OldDir + ' lässt sich nicht umbenennen; er bleibt in Gebrauch');
end;

function GatewayChosen(): Boolean;
begin
  Result := WizardIsTaskSelected('pforte');
end;

function GatewayExeExists(): Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\layerholm-gateway-service.exe'));
end;

// Service shell from before the restructuring (layerholm-pforte-dienst.exe, service "LayerholmPforte"). The setup leaves it so that the way back
// to a version with "pforte\" can set up the old service again; uninstall and update clear away the old service.
function GatewayExeOldExists(): Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\layerholm-pforte-dienst.exe'));
end;

// Runs after "layerholm-gateway-service.exe install" from [Run]: put the service on the virtual account "NT SERVICE\LayerholmGateway"
// (without password). If that does not work, the service is removed again – it must never run as LocalSystem.
function GatewayReady(): Boolean;
var Code: Integer; Service: String;
begin
  if (GatewayState = 0) and GatewayChosen() then begin
    Service := ExpandConstant('{app}\layerholm-gateway-service.exe');
    Exec(ExpandConstant('{sys}\sc.exe'), 'sidtype LayerholmGateway unrestricted', '', SW_HIDE, ewWaitUntilTerminated, Code);
    if Exec(ExpandConstant('{sys}\sc.exe'), 'config LayerholmGateway obj= "NT SERVICE\LayerholmGateway"', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
      GatewayState := 1
    else begin
      GatewayState := -1;
      // sc delete as a fallback: a service that the shell does not remove would otherwise stay as LocalSystem with autostart
      if not Exec(Service, 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
        Exec(ExpandConstant('{sys}\sc.exe'), 'delete LayerholmGateway', '', SW_HIDE, ewWaitUntilTerminated, Code);
    end;
    Log('Gast-Zugang: virtuelles Dienstkonto, Stand ' + IntToStr(GatewayState) + ', Code ' + IntToStr(Code));
  end;
  Result := GatewayState = 1;
end;

function GatewayKeyExists(): Boolean;
begin
  Result := (GatewayState = 1) and FileExists(GetDataDir('') + '\gateway-key.json');
end;

// Create the gateway key (only if missing, never generate anew) and put a copy for the app into its data folder.
// Runs as administrator in the setup, afterwards both files belong to administrators; [Run] sets the rights (icacls).
function GatewayKeyReady(): Boolean;
var Command, Source: String; Code: Integer;
begin
  Result := GatewayState = 1;
  if not Result then exit;
  // since R32 E1b the key is called sync-key.json; a folder from before has sync-schluessel.json (the gateway renames it at the first start)
  Source := GetGatewayDir('') + '\sync-key.json';
  if (not FileExists(Source)) and FileExists(GetGatewayDir('') + '\sync-schluessel.json') then Source := GetGatewayDir('') + '\sync-schluessel.json';
  if not FileExists(Source) then begin
    // on the command line, not in a batch file: a file is written in the ANSI code page and cmd.exe reads it in the OEM code page,
    // so a program folder with an umlaut was not found and the gateway never got its key
    Command := '/S /C "set "GATEWAY_DATA_DIR=' + GetGatewayDir('') + '" && "' + ExpandConstant('{app}\runtime\node.exe') + '" "' +
      ExpandConstant('{app}\app\gateway\server.js') + '" --create-key"';
    Exec(ExpandConstant('{sys}\cmd.exe'), Command, '', SW_HIDE, ewWaitUntilTerminated, Code);
    Log('Gast-Zugang: Schlüssel anlegen, Code ' + IntToStr(Code));
  end;
  if FileExists(Source) then begin
    FileCopy(Source, GetDataDir('') + '\gateway-key.json', False);
    FileCopy(Source, GetDataDir('') + '\pforte-schluessel.json', False); // old name, so that the way back to the previous version finds the copy
  end
  else Log('Gast-Zugang: Schlüsseldatei fehlt: ' + Source);
end;

// Service description of the gateway (like WriteServiceXml, with node --permission: the gateway may only read/write its program and its folder)
// Start type "Automatic", deliberately not "Automatic (delayed)": delayed, Windows starts only about two minutes after booting
// (measured 18.12.2026 on the Windows test machine: app 143 s after the restart instead of a few seconds). The app needs no network and no other services to start.
procedure WriteGatewayXml();
var X, P: String; L: TArrayOfString;
begin
  P := GetGatewayDir('');
  ForceDirectories(P);
  ForceDirectories(ExpandConstant('{app}\logs-gateway'));
  X :=
    '<?xml version="1.0" encoding="utf-8"?>' + #13#10 +
    '<service>' + #13#10 +
    '  <id>LayerholmGateway</id>' + #13#10 +
    '  <name>Layerholm Gast-Pforte</name>' + #13#10 +
    '  <description>Layerholm Gast-Zugang: nimmt Druckwünsche von Gästen entgegen (Gäste-Port 3100, intern 3101 nur lokal)</description>' + #13#10 +
    '  <executable>%BASE%\runtime\node.exe</executable>' + #13#10 +
    '  <arguments>--disable-warning=ExperimentalWarning --permission "--allow-fs-read=%BASE%\app\gateway" "--allow-fs-read=' + XmlEsc(P) +
      '" "--allow-fs-write=' + XmlEsc(P) + '" "%BASE%\app\gateway\server.js"</arguments>' + #13#10 +
    '  <workingdirectory>%BASE%\app\gateway</workingdirectory>' + #13#10 +
    '  <env name="GATEWAY_ENABLED" value="1"/>' + #13#10 +
    '  <env name="GATEWAY_DATA_DIR" value="' + XmlEsc(P) + '"/>' + #13#10 +
    '  <env name="GATEWAY_APP_DATA" value="' + XmlEsc(GetDataDir('')) + '"/>' + #13#10 +
    '  <startmode>Automatic</startmode>' + #13#10 +
    '  <onfailure action="restart" delay="10 sec"/>' + #13#10 +
    '  <onfailure action="restart" delay="60 sec"/>' + #13#10 +
    '  <onfailure action="restart" delay="5 min"/>' + #13#10 +
    '  <resetfailure>1 hour</resetfailure>' + #13#10 +
    '  <stoptimeout>20 sec</stoptimeout>' + #13#10 +
    '  <logpath>%BASE%\logs-gateway</logpath>' + #13#10 +
    '  <log mode="roll-by-size"><sizeThreshold>2048</sizeThreshold><keepFiles>5</keepFiles></log>' + #13#10 +
    '</service>';
  SetArrayLength(L, 1);
  L[0] := X;
  SaveStringsToUTF8File(ExpandConstant('{app}\layerholm-gateway-service.xml'), L, False);
end;

// App side of the connection: address of the gateway (local only, http allowed) and key file for the service "Layerholm"
function GatewayAppEnv(): String;
begin
  Result := '';
  if GatewayChosen() then
    Result := '  <env name="GATEWAY_URL" value="http://127.0.0.1:3101"/>' + #13#10 +
      '  <env name="GATEWAY_KEY_FILE" value="' + XmlEsc(GetDataDir('') + '\gateway-key.json') + '"/>' + #13#10;
end;

// Stop a service shell and remove the service. If the shell is missing, sc.exe clears the service (a rest would otherwise stay with autostart).
procedure GatewayShellRemove(Exe, Id: String);
var Code: Integer;
begin
  if FileExists(Exe) then begin
    Log('Gast-Zugang anhalten und entfernen: ' + Exe);
    Exec(Exe, 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(Exe, 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end else begin
    Exec(ExpandConstant('{sys}\sc.exe'), 'stop ' + Id, '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{sys}\sc.exe'), 'delete ' + Id, '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
end;

// Stop and remove the gateway service (update, rollback); the gateway files lie under app\gateway and would otherwise be locked.
// R32 E1a: both names are cleared, the new one (LayerholmGateway) and the old one (LayerholmPforte). The old shell and its XML file stay.
procedure GatewayServiceRemove(Folder: String);
begin
  GatewayShellRemove(Folder + '\layerholm-gateway-service.exe', 'LayerholmGateway');
  GatewayShellRemove(Folder + '\layerholm-pforte-dienst.exe', 'LayerholmPforte');
end;

// Set up the gateway service of the previous version again (rollback): only when its files and the service shell are there.
// If the previous version has gateway\, the service LayerholmGateway comes back, if it has "pforte\", the old service "LayerholmPforte"
// (with the rights for its account: the new setup has reset the rights of the old account).
procedure GatewayServiceReinstall(Folder: String);
var Code: Integer; Root, Service, Id, P: String;
begin
  Root := ExtractFileDir(Folder); // the program folder that holds this app folder and its service shells
  if FileExists(Folder + '\gateway\server.js') then begin
    Service := Root + '\layerholm-gateway-service.exe'; Id := 'LayerholmGateway';
  end else if FileExists(Folder + '\pforte\server.js') then begin
    Service := Root + '\layerholm-pforte-dienst.exe'; Id := 'LayerholmPforte';
  end else exit;
  if not (FileExists(Service) and FileExists(ChangeFileExt(Service, '.xml'))) then exit;
  P := GetGatewayDir('');
  Exec(Service, 'install', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\sc.exe'), 'sidtype ' + Id + ' unrestricted', '', SW_HIDE, ewWaitUntilTerminated, Code);
  if Exec(ExpandConstant('{sys}\sc.exe'), 'config ' + Id + ' obj= "NT SERVICE\' + Id + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then begin
    if DirExists(P) then Exec(ExpandConstant('{sys}\icacls.exe'), '"' + P + '" /grant "NT SERVICE\' + Id + ':(OI)(CI)M"', '', SW_HIDE, ewWaitUntilTerminated, Code);
    ForceDirectories(Root + '\logs-pforte');
    ForceDirectories(Root + '\logs-gateway');
    Exec(ExpandConstant('{sys}\icacls.exe'), '"' + Root + '\logs-pforte" /grant "NT SERVICE\' + Id + ':(OI)(CI)M"', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{sys}\icacls.exe'), '"' + Root + '\logs-gateway" /grant "NT SERVICE\' + Id + ':(OI)(CI)M"', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(Service, 'start', '', SW_HIDE, ewWaitUntilTerminated, Code)
  end else
    Exec(Service, 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Log('Gast-Zugang der bisherigen Fassung wieder eingerichtet (' + Id + ', Rückgabe ' + IntToStr(Code) + ')');
end;
// ---- End of guest gateway ----

// Short lines: a path gets its own indented line (the memo wraps it), a short value stays behind its label
function ReadySettings(Space, NewLine: String): String;
var Data, Port, Acc: String;
begin
  Data := GetDataDir('');
  Port := GetPort('');
  Acc := IntToStr(AccessPage.SelectedValueIndex);
  Result :=
    'Datenordner:' + NewLine + Space + Data + KeptMark(Data, GetPreviousData('Daten', '')) + NewLine + NewLine +
    'Port: ' + Port + KeptMark(Port, GetPreviousData('Port', '')) + NewLine +
    'Zugriff: ' + AccessText(AccessPage.SelectedValueIndex) + KeptMark(Acc, GetPreviousData('Zugriff', '')) + NewLine +
    'Erreichbar: ' + ScopeText(ScopePage.SelectedValueIndex) + KeptMark(IntToStr(ScopePage.SelectedValueIndex), GetPreviousData('Erreichbar', '')) +
    HttpsReady(NewLine);
  if GatewayChosen() then
    Result := Result + NewLine + NewLine + 'Gast-Zugang (Port 3100), Datenordner:' + NewLine + Space + GetGatewayDir('');
  if WizardIsTaskSelected('desktop') then Result := Result + NewLine + NewLine + 'Verknüpfung auf dem Desktop: ja';
  if WizardIsTaskSelected('updatehelper') then Result := Result + NewLine + NewLine + 'Update-Helfer (Updates auf Klick in der App): ja';
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  Result := MemoDirInfo + NewLine + NewLine + ReadySettings(Space, NewLine);
end;

// Program folder of the previous installation (entry that Inno Setup creates at every installation); empty = first installation
function PreviousProgramFolder(): String;
begin
  if not RegQueryStringValue(HKLM, UNINSTALL_KEY, 'Inno Setup: App Path', Result) then Result := '';
  Result := RemoveBackslashUnlessRoot(Result);
end;

// Service shell (WinSW) of an installation: layerholm-service.exe, or the old name layerholm-dienst.exe in an installation made before
// 22.12.2026. The service is registered with the path of whichever shell installed it, so only that one can remove it. Empty if there is none.
function ServiceShell(Folder: String): String;
begin
  Result := '';
  if FileExists(Folder + '\layerholm-service.exe') then Result := Folder + '\layerholm-service.exe'
  else if FileExists(Folder + '\layerholm-dienst.exe') then Result := Folder + '\layerholm-dienst.exe';
end;

// Checks for [UninstallRun]
function ServiceExeExists(): Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\layerholm-service.exe'));
end;

function ServiceExeOldExists(): Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\layerholm-dienst.exe'));
end;

// Stop and remove the service of an installation (update, otherwise node.exe and the files are locked)
procedure ServiceRemove(Folder: String);
var Code: Integer; Shell: String;
begin
  GatewayServiceRemove(Folder);
  Shell := ServiceShell(Folder);
  if Shell <> '' then begin
    Log('Dienst anhalten und entfernen: ' + Shell);
    Exec(Shell, 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(Shell, 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
end;

#include "folder-change.iss"

// ---- Folders: checks before the installation, rights of the program folder (folder-rights.ps1) ----
var
  MovedAside: String; // a folder found before the first installation that no administrator owns; where it lies now, empty = none

// Set owner and rights of everything inside the data folder? Not for a whole drive and not when data and program folder lie in each other.
function DataRecursive(): Boolean;
var Data, Prog: String;
begin
  Data := Lowercase(AddBackslash(GetDataDir('')));
  Prog := Lowercase(AddBackslash(ExpandConstant('{app}')));
  Result := (Length(Data) > 3) and (Pos(Prog, Data) <> 1) and (Pos(Data, Prog) <> 1);
end;

// A program folder that this setup did not install into: refuse it when others may change what lies there (they could put a file next to node.exe).
function CheckProgramFolder(Old: String): String;
var Folder: String; Code: Integer;
begin
  Result := '';
  Folder := RemoveBackslashUnlessRoot(ExpandConstant('{app}'));
  if (Old <> '') and (CompareText(Old, Folder) = 0) then exit;
  Code := FolderRights('-Mode program -Path ' + Quoted(Folder));
  if Code = 3 then
    Result := 'Im Ordner ' + Folder + ' liegen schon Dateien, die andere Benutzer dieses PCs ändern dürfen. Dorthin installiert das Setup nicht. ' +
      'Wähle einen leeren oder neuen Ordner.'
  else if Code <> 0 then
    Result := 'Das Setup kann den Ordner ' + Folder + ' gerade nicht prüfen. Warte einen Moment und starte das Setup noch einmal, oder wähle einen anderen Ordner.';
end;

// The helper starts a program from the program folder as SYSTEM. Whoever may rename a folder above could put another program there.
function CheckHelperFolder(): String;
var Code: Integer;
begin
  Result := '';
  if not WizardIsTaskSelected('updatehelper') then exit;
  Code := FolderRights('-Mode parents -Path ' + Quoted(ExpandConstant('{app}')));
  if Code = 4 then
    Result := 'Der Ordner ' + ExpandConstant('{app}') + ' liegt hinter einer Verknüpfung. Dort kann das Setup nicht prüfen, wer ihn austauschen darf, ' +
      'und richtet den Update-Helfer nicht ein. Wähle den echten Ordner oder nimm den Haken bei „Update-Helfer einrichten“ weg.'
  else if (Code <> 0) and (Code <> 3) then
    Result := 'Das Setup kann die Ordner über ' + ExpandConstant('{app}') + ' nicht prüfen. Ohne diese Prüfung richtet es den Update-Helfer nicht ein. ' +
      'Wähle einen anderen Ordner oder nimm den Haken bei „Update-Helfer einrichten“ weg.';
  if Code = 3 then
    Result := 'Der Update-Helfer läuft mit allen Rechten. Den Ordner ' + ExpandConstant('{app}') + ' können aber auch andere Benutzer dieses PCs austauschen. ' +
      'Wähle einen Ordner unter ' + ExpandConstant('{commonpf}') + ' oder nimm den Haken bei „Update-Helfer einrichten“ weg.';
end;

// A data folder the setup has not used before. The data folder of the existing installation is never checked, moved or refused.
// Before the first installation a folder that no administrator owns is renamed aside (someone could have put a database with an account into it).
function CheckDataFolder(Old: String): String;
var Params, Data, Note: String; Code: Integer; Content: AnsiString; Existing: Boolean;
begin
  Result := '';
  Data := GetDataDir('');
  if (GetPreviousData('Daten', '') <> '') and (CompareText(GetPreviousData('Daten', ''), Data) = 0) then exit;
  Existing := (Old <> '') or (GetPreviousData('Daten', '') <> '') or RegKeyExists(HKLM, 'SYSTEM\CurrentControlSet\Services\Layerholm');
  Note := ExpandConstant('{tmp}\aside.txt');
  Params := '-Mode data -Path ' + Quoted(Data) + ' -Default ' + Quoted(ExpandConstant('{commonappdata}\Layerholm')) +
    ' -ProfileDir ' + Quoted(ExpandConstant('{%USERPROFILE}')) + ' -Out "' + Note + '"';
  if Existing then Params := Params + ' -Existing';
  Code := FolderRights(Params);
  if Code = 0 then exit;
  if (Code = 10) and LoadStringFromFile(Note, Content) then begin
    MovedAside := Trim(String(Content));
    // the note file is in the ANSI code page; the name is the chosen folder plus a mark, so take the folder from here
    MovedAside := Data + Copy(MovedAside, Pos('.fremd-', MovedAside), 100);
    Log('Fremder Datenordner beiseitegelegt: ' + MovedAside);
    exit;
  end;
  if Code = 1 then
    Result := 'Der Ordner ' + Data + ' gehört keinem Administrator und lässt sich nicht umbenennen, weil ein Programm ihn offen hält. ' +
      'Schließe das Programm oder wähle einen anderen Datenordner.'
  else
    Result := 'Der Ordner ' + Data + ' eignet sich nicht als Datenordner: Er ist ein ganzes Laufwerk oder enthält andere Dateien. ' +
      'Wähle einen leeren oder neuen Ordner.';
end;

// Before copying: only SYSTEM and administrators may change the program folder; also outside "C:\Program Files" (S13B-2).
// Links of normal users inside the data folder go (the setup sets rights and copies files there as administrator).
procedure SecureFolders();
var Code: Integer;
begin
  ForceDirectories(ExpandConstant('{app}'));
  Code := FolderRights('-Mode lock -Path ' + Quoted(ExpandConstant('{app}')) + ' -Keep ' + Quoted(GetDataDir('')));
  if Code <> 0 then Log('Rechte am Programmordner NICHT vollständig gesetzt: ' + IntToStr(Code));
  FolderRights('-Mode links -Path ' + Quoted(GetDataDir('')));
end;

// On the finish page only the place: the message box before the installation has said the rest, and a long text pushes the box
// "open in the browser" off the page
function AsidePlace(): String;
begin
  Result := 'Den alten Datenordner findest du hier: ' + MovedAside;
end;

function AsideText(): String;
begin
  Result := 'Im Datenordner lag schon etwas, das keinem Administrator gehört. Das Setup hat den Ordner umbenannt und nichts gelöscht: ' + MovedAside + #13#10 +
    'Layerholm beginnt mit einem leeren Datenordner. Waren das deine Daten? Dann beende den Dienst „Layerholm“, tausche die beiden Ordner ' +
    'und starte das Setup noch einmal.';
end;

// Set up and start the service of an installation again that stayed on the disk (the gateway too)
procedure ServiceRestore(Root: String);
var Service: String; Code: Integer;
begin
  Service := ServiceShell(Root);
  if (Service = '') or not FileExists(ChangeFileExt(Service, '.xml')) then exit;
  Exec(Service, 'install', '', SW_HIDE, ewWaitUntilTerminated, Code);
  // a newly set up service has no SID of its own: without it the restored app may not write the data folder (a1b-7), it would not start
  Exec(ExpandConstant('{sys}\sc.exe'), 'sidtype Layerholm unrestricted', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(Service, 'start', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Log('Dienst der bisherigen Installation wieder eingerichtet: ' + Root + ' (Rückgabe ' + IntToStr(Code) + ')');
  GatewayServiceReinstall(Root + '\app');
end;

// Before copying: stop the running service (update). If someone chooses another program folder at the update, the service still runs
// in the old one – remove that too (otherwise the service "Layerholm" would stay registered on the old folder and setting up
// in the new one would fail). The old files stay and can be deleted by hand; the data lies separately.
// Data from before the beta (lib/core/legacy/pre-beta.js, exit code 4): refuse before anything is stopped, removed or renamed.
function CheckDataAge(): String;
var Code: Integer;
begin
  Result := '';
  ExtractTemporaryFile('check-node.exe');
  ExtractTemporaryFile('pre-beta.mjs');
  if Exec(ExpandConstant('{tmp}\check-node.exe'), '--disable-warning=ExperimentalWarning "' + ExpandConstant('{tmp}\pre-beta.mjs') + '" "' +
      GetDataDir('') + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 4) then
    Result := 'Diese Daten stammen aus einer Version vor dem 26.12.2026. Spiele sie zuerst in v2026.12.29 ein und aktualisiere dann. ' +
      'An Programm und Daten wurde nichts verändert.';
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var Old: String;
begin
  Result := '';
  ChangedFrom := '';
  PreviousPort := GetPreviousData('Port', GetPort(''));
  Old := RunningFolder();
  if Old = '' then Old := PreviousProgramFolder();
  StateRemember();
  // before anything is stopped or removed: a refused folder leaves the installation as it is
  MovedAside := '';
  HttpsNewChoice := HttpsChosenOnPurpose();
  Result := CheckDataAge();
  if Result = '' then Result := CheckProgramFolder(Old);
  if Result = '' then Result := CheckHelperFolder();
  if Result = '' then Result := HttpsInstallProblem();
  if Result = '' then Result := CheckDataFolder(Old);
  if Result <> '' then exit;
  if MovedAside <> '' then SuppressibleMsgBox(AsideText(), mbInformation, MB_OK, IDOK);
  if (Old <> '') and not SameFolder(Old, RemoveBackslashUnlessRoot(ExpandConstant('{app}'))) then begin
    Log('Programmordner wechselt: ' + Old + ' -> ' + ExpandConstant('{app}'));
    ChangedFrom := Old;
    ServiceRemove(Old);
  end;
  ServiceRemove(RemoveBackslashUnlessRoot(ExpandConstant('{app}')));
  Result := BackupOldProgramFiles();
  if Result <> '' then begin
    // the service is already removed: set up and start the previous installation again so that the app is not down
    if ChangedFrom <> '' then ServiceRestore(ChangedFrom) else ServiceRestore(RemoveBackslashUnlessRoot(ExpandConstant('{app}')));
  end else GatewayDirMove(); // services removed, program files safe: only now does the old gateway folder get its new name
end;

// Start type "Automatic", deliberately not "Automatic (delayed)": delayed, Windows starts only about two minutes after booting
// (measured 18.12.2026 on the Windows test machine: app 143 s after the restart instead of a few seconds). The app needs no network and no other services to start.
// Directly after copying layerholm-service.exe (so before [Run] "install"): write the service description for WinSW.
// As UTF-8 with BOM: WinSW reads XML as UTF-8 – umlauts in the data folder or "–" would otherwise prevent the service.
procedure WriteServiceXml();
var X, D: String; L: TArrayOfString;
begin
  begin
    D := GetDataDir('');
    ForceDirectories(D);
    // Update of an older version: the folder was called "bibliothek" and so keeps its rights and files (the app would do it at start too, but without the rights)
    if DirExists(D + '\bibliothek') and not DirExists(D + '\library') then RenameFile(D + '\bibliothek', D + '\library');
    if DirExists(D + '\druckdateien') and not DirExists(D + '\printfiles') then RenameFile(D + '\druckdateien', D + '\printfiles');
    ForceDirectories(D + '\library'); // both folders must already exist for the rights exception in [Run]
    ForceDirectories(D + '\printfiles');
    ForceDirectories(ExpandConstant('{app}\logs')); // log of the service – LocalService gets write rights there ([Run])
    X :=
      '<?xml version="1.0" encoding="utf-8"?>' + #13#10 +
      '<service>' + #13#10 +
      '  <id>Layerholm</id>' + #13#10 +
      '  <name>Layerholm</name>' + #13#10 +
      '  <description>Layerholm: Filamentlager und 3D-Drucker im Heimnetz (http://localhost:' + GetPort('') + ')</description>' + #13#10 +
      '  <executable>%BASE%\runtime\node.exe</executable>' + #13#10 +
      '  <arguments>--disable-warning=ExperimentalWarning "%BASE%\app\server.js"</arguments>' + #13#10 +
      '  <workingdirectory>%BASE%\app</workingdirectory>' + #13#10 +
      '  <env name="PORT" value="' + GetPort('') + '"/>' + #13#10 +
      BindEnv() +
      HttpsEnv() +
      '  <env name="DATA_DIR" value="' + XmlEsc(D) + '"/>' + #13#10 +
      GatewayAppEnv() +
      '  <env name="PYTHONDONTWRITEBYTECODE" value="1"/>' + #13#10 +
      '  <serviceaccount><domain>NT AUTHORITY</domain><user>LocalService</user></serviceaccount>' + #13#10 +
      '  <startmode>Automatic</startmode>' + #13#10 +
      '  <onfailure action="restart" delay="10 sec"/>' + #13#10 +
      '  <onfailure action="restart" delay="60 sec"/>' + #13#10 +
      // third stage (BT10-02): a dead app no longer loops every 60 s, only every 5 minutes (and keeps healing itself)
      '  <onfailure action="restart" delay="5 min"/>' + #13#10 +
      '  <resetfailure>1 hour</resetfailure>' + #13#10 +
      '  <stoptimeout>20 sec</stoptimeout>' + #13#10 +
      '  <logpath>%BASE%\logs</logpath>' + #13#10 +
      '  <log mode="roll-by-size"><sizeThreshold>2048</sizeThreshold><keepFiles>5</keepFiles></log>' + #13#10 +
      '</service>';
    SetArrayLength(L, 1);
    L[0] := X;
    SaveStringsToUTF8File(ExpandConstant('{app}\layerholm-service.xml'), L, False);
  end;
end;

// Update helper: are its files there? (Check for [UninstallRun])
function HelperThere(): Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\update-helper\update-task.ps1'));
end;

// Set up earlier, not chosen any more: the task and what it wrote go. Its program files go in CurStepChanged.
function HelperNoLongerChosen(): Boolean;
begin
  Result := HelperThere() and not WizardIsTaskSelected('updatehelper');
end;

// Not chosen, but a task is there (from another program folder)?
function HelperTaskLeft(): Boolean;
begin
  Result := not WizardIsTaskSelected('updatehelper') and FileExists(ExpandConstant('{sys}\Tasks\Layerholm-Update'));
end;

// Before node.exe of the helper is copied: this setup may have been started by exactly that program. A running program cannot be replaced, but renamed.
procedure HelperNodeAside();
var Node, Aside: String;
begin
  Node := ExpandConstant('{app}\update-helper\node.exe'); Aside := ExpandConstant('{app}\update-helper\node-old.exe');
  if not FileExists(Node) or DeleteFile(Node) then exit;
  DeleteFile(Aside);
  if not RenameFile(Node, Aside) then Log('node.exe des Update-Helfers lässt sich nicht umbenennen: ' + Node);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var ResultCode: Integer;
begin
  // SuppressibleMsgBox: with /SUPPRESSMSGBOXES or silent uninstall no message that waits for a click
  // the folder app is created in code (ForceDirectories), Inno does not know it: leaving it empty would be a leftover; RemoveDir deletes only empty folders
  if CurUninstallStep = usPostUninstall then RemoveDir(ExpandConstant('{app}\app'));
  // The program folder itself still holds unins000.exe/.dat while the uninstaller runs, so Inno leaves it behind empty (Windows test machine, 18.12.2026).
  // A detached "rd" a few seconds later removes it once the uninstaller is gone; rd deletes only an empty folder, nothing else is touched.
  if CurUninstallStep = usPostUninstall then
    Exec(ExpandConstant('{sys}\cmd.exe'), '/C ping -n 6 127.0.0.1 >nul & rd "' + ExpandConstant('{app}') + '"', '', SW_HIDE, ewNoWait, ResultCode);
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then
    SuppressibleMsgBox('Layerholm ist entfernt. Deine Daten (Datenbank, Sicherungen, Modelle) liegen weiterhin im Datenordner ' +
      'und werden bei einer neuen Installation wieder benutzt. Hattest du den Gast-Zugang eingerichtet, liegen die Daten deiner Gäste ' +
      'in C:\ProgramData\Layerholm-Gateway. Wenn du die Daten nicht mehr brauchst, lösche die Ordner von Hand. ' +
      'Für Layerholm-Gateway brauchst du Administratorrechte.',
      mbInformation, MB_OK, IDOK);
end;

// Is a network in Windows set to "Öffentlich"? The firewall rule from [Run] applies only to "Privat" – then the phone
// cannot reach Layerholm (VM test 30.11.2026: new network = "Öffentlich"). Decision of the owner: only a hint, do not change Windows.
function NetworkPublic(): Boolean;
var Code: Integer; FileName: String; Content: AnsiString;
begin
  Result := False;
  FileName := ExpandConstant('{tmp}\netzprofil.txt');
  if Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -Command "(Get-NetConnectionProfile | Where-Object NetworkCategory -eq ''Public'' | Measure-Object).Count | Out-File -Encoding ascii ''' + FileName + '''"',
    '', SW_HIDE, ewWaitUntilTerminated, Code) and LoadStringFromFile(FileName, Content) then
    Result := StrToIntDef(Trim(String(Content)), 0) > 0;
end;

// Does the new version run? Waits up to 40 s for http://127.0.0.1:<Port>/health to answer 200 twice in a row
// (twice, so that the short "running" phase between two crashes does not count). Check run 10, BT10-02.
function HealthCheckOn(Url: String): Boolean;
var Script: TArrayOfString; FileName: String; Code: Integer;
begin
  FileName := ExpandConstant('{tmp}\layerholm-gesund.ps1');
  SetArrayLength(Script, 8);
  Script[0] := '$u = ''' + Url + '''';
  Script[1] := '$treffer = 0';
  Script[2] := 'for ($i = 0; $i -lt 40; $i++) {';
  Script[3] := '  try { if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri $u).StatusCode -eq 200) { $treffer++; if ($treffer -ge 2) { exit 0 }; Start-Sleep -Seconds 3; continue } } catch { }';
  Script[4] := '  $treffer = 0';
  Script[5] := '  Start-Sleep -Seconds 1';
  Script[6] := '}';
  Script[7] := 'exit 1';
  if not SaveStringsToFile(FileName, Script, False) then begin Log('Gesundheitsprüfung: Skript nicht schreibbar'); Result := True; exit; end;
  Result := Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + FileName + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
  Log('Gesundheitsprüfung: ' + IntToStr(Code));
end;

function ServiceHealthy(): Boolean;
begin
  Result := HealthCheckOn('http://127.0.0.1:' + GetPort('') + '/health');
end;

var
  ServiceState: Integer; // 0 = not checked yet, 1 = the app answers, 2 = it does not (checked once, before the finish page)

// One health check for the browser checkbox (finish page) and for ssDone, so a dead app costs the wait only once (bt12d3-5).
function ServiceHealthyCached(): Boolean;
begin
  if ServiceState = 0 then begin
    if ServiceHealthy() then ServiceState := 1 else ServiceState := 2;
  end;
  Result := ServiceState = 1;
end;

// Check of the "open in browser" entry: no checkbox (and no dead page in Edge) while the new version does not answer.
// The silent run skips the entry anyway (skipifsilent) and must not wait here.
function BrowserCanOpen(): Boolean;
begin
  if WizardSilent then Result := True else Result := ServiceHealthyCached();
end;

var
  DataRestored: Boolean; // the data from before the update was restored at the rollback (switch to the English names)
  NamesBackCode: Integer;       // Return of rollback-windows.ps1 -Auto when restoring failed (4 copy missing, 5 password missing, otherwise 1)

// If the previous version (app.old) does not know the English names (no lib\db\names-migration.js), rollback-windows.ps1 -Auto restores the
// data from before the update (counterpart of "names_rueckweg_auto" in install.sh). The service must be stopped. With a window, so that
// the password prompt for an encrypted copy appears there (the window and the prompt are NOT TESTED ON REAL
// WINDOWS); in the silent run (-NoPrompt, never ask) only via LAYERHOLM_BACKUP_PASSWORD, otherwise return 5.
// Return: 0 = fine (nothing to do or restored), otherwise the return of the script.
function NamesBack(): Integer;
var Script, Question: String; Code, Shown: Integer;
begin
  Result := 0;
  DataRestored := False;
  Script := ExpandConstant('{app}\rollback-windows.ps1');
  if not FileExists(Script) then begin Log('rollback-windows.ps1 fehlt, Datenstand wird nicht geprüft'); exit; end;
  if WizardSilent then begin Shown := SW_HIDE; Question := ' -NoPrompt'; end else begin Shown := SW_SHOWNORMAL; Question := ''; end;
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -ExecutionPolicy Bypass -File "' + Script + '" -Auto' + Question + ' -Data "' + GetDataDir('') + '"', '', Shown, ewWaitUntilTerminated, Code) then Code := 1;
  Log('Rückweg der Daten (rollback-windows.ps1 -Auto): ' + IntToStr(Code));
  if Code = 20 then begin DataRestored := True; Code := 0; end;
  Result := Code;
end;

// The port that answers after a rollback: with the previous settings the previous one, otherwise the one this setup has written
function PreviousOrNewPort(): String;
begin
  if (ChangedFrom <> '') or RolledToBefore then Result := PreviousPort else Result := GetPort('');
end;

// The new version does not start: stop the service, rename the previous version (app.old) back, start the service.
// If the previous version does not know the new names, the data from before the update goes back first (NamesBack); if that fails,
// nothing is swapped, the new version is started again and stays installed.
// Return: 0 = no previous version there (first installation), 1 = rolled back and running, 2 = rolled back, but does not run either,
// 3 = not rolled back because the old data could not be restored
function VersionRollBack(): Integer;
var Folder, Old, Service: String; Code: Integer; Restored: Boolean;
begin
  Result := 0;
  // the update moved the program folder: the previous version is untouched in its old folder, its service only has to come back.
  // A version that does not know the English names would need the data restored first; that case is left as it is.
  if (ChangedFrom <> '') and (ServiceShell(ChangedFrom) <> '') and FileExists(ChangedFrom + '\app\lib\db\names-migration.js') then begin
    Log('Neue Fassung läuft nicht, Dienst zurück in den bisherigen Ordner ' + ChangedFrom);
    GatewayServiceRemove(ExpandConstant('{app}'));
    Exec(ExpandConstant('{app}\layerholm-service.exe'), 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{app}\layerholm-service.exe'), 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
    ServiceRestore(ChangedFrom);
    SettingsBack(ChangedFrom);
    if HealthCheckOn('http://127.0.0.1:' + PreviousPort + '/health') then Result := 1 else Result := 2;
    Log('Rückroll abgeschlossen, Ergebnis ' + IntToStr(Result));
    exit;
  end;
  if not AppBackedUp then exit;
  Folder := ExpandConstant('{app}\app'); Old := ExpandConstant('{app}\app.old');
  Service := ExpandConstant('{app}\layerholm-service.exe');
  Log('Neue Fassung läuft nicht, Rückroll auf ' + Old);
  Exec(Service, 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
  NamesBackCode := NamesBack();
  if NamesBackCode <> 0 then begin
    Log('Rückroll abgebrochen: der alte Datenstand ließ sich nicht zurückspielen (' + IntToStr(NamesBackCode) + ')');
    Exec(Service, 'start', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Result := 3;
    exit;
  end;
  GatewayServiceRemove(ExpandConstant('{app}'));
  if not DelTree(Folder, True, True, True) then Log('Neue Programmdateien NICHT vollständig entfernt: ' + Folder);
  if not RenameFile(Old, Folder) then begin Log('Rückroll gescheitert: ' + Old + ' lässt sich nicht umbenennen'); Result := 2; exit; end;
  AppBackedUp := False;
  OlderBack();
  Restored := ServiceXmlBack();
  Exec(Service, 'start', '', SW_HIDE, ewWaitUntilTerminated, Code);
  // a gateway that was only set up in this run does not come with the previous settings
  if Restored and not BeforeGateway then FirewallRun('delete rule name="Layerholm Gast-Pforte"')
  else GatewayServiceReinstall(Folder);
  if Restored then SettingsBack(ExpandConstant('{app}'));
  if HealthCheckOn('http://127.0.0.1:' + PreviousOrNewPort() + '/health') then Result := 1 else Result := 2;
  Log('Rückroll abgeschlossen, Ergebnis ' + IntToStr(Result));
end;

// Addition to the message after a rollback: the data went back too
function DataHint(): String;
begin
  Result := '';
  if DataRestored then
    Result := ' Weil die bisherige Fassung die neuen Namen nicht kennt, ist auch der Datenstand von vor dem Update zurückgespielt; ' +
      'was seit dem Update eingetragen wurde, liegt als Sicherung „vorher-rueckweg-….db“ im Ordner backups. ' +
      'Rechnungen, Zahlungen und Rechnungsnummern bleiben erhalten. Lösche „vorher-rueckweg-….db“ und „vorher-update-….db“ nach 90 Tagen von Hand.';
end;

// Addition to the message after a rollback: where the previous version runs, if the update had moved the program folder
function FolderHint(): String;
begin
  Result := '';
  if ChangedFrom <> '' then Result := ' Sie liegt weiterhin im Ordner ' + ChangedFrom + '.';
end;

// Reason why the data could not be restored (return of rollback-windows.ps1)
function NamesBackText(): String;
begin
  if NamesBackCode = 5 then Result := 'Die Sicherung vor dem Update ist verschlüsselt, und das Passwort der Sicherungen fehlt (im stillen Setup: Umgebungsvariable LAYERHOLM_BACKUP_PASSWORD).'
  else if NamesBackCode = 4 then Result := 'Die Datenbank von vor dem Update liegt nicht mehr vor.'
  else Result := 'Der alte Datenstand ließ sich nicht zurückspielen.';
end;

// Ends the setup at once with a return value (D2, bt2d2-07): Inno Setup has no call of its own for this after copying.
procedure ExitProcess(uExitCode: Integer);
external 'ExitProcess@kernel32.dll stdcall';

// Set-up code (s12d3-3, n12d3b-1): the app writes setup-code.txt into the data folder (readable only by administrators, SYSTEM and the service) while
// no account exists, a few seconds after the service start ([Run] "start"). CurPageChanged(wpFinished) waits for it (WaitForSetupCode), shows the code
// and always names the file path, also when the code came too late. With an account (update) the file is missing: only the short hint.
// The silent run shows no page and does not wait.
var
  SetupCodeCached: String;   // content of setup-code.txt as soon as it was there
  DatabaseExists: Boolean; // layerholm.db existed before copying (update); otherwise first installation and a longer wait

function SetupCodeText(): String;
var Content: AnsiString;
begin
  Result := '';
  if LoadStringFromFile(GetDataDir('') + '\setup-code.txt', Content) then Result := Trim(String(Content));
end;

// Inno Setup has no Application.ProcessMessages (ISCC: "Unknown identifier"); its Sleep does not pump messages, so the window would
// show "Keine Rückmeldung". Own message loop over user32 (n12d3c-1/-2, tried on the Windows test machine: window answers within ~150 ms).
type
  TMsg = record
    hwnd: Longint; message: Longword; wParam: Longint; lParam: Longint; time: Longword; ptX: Longint; ptY: Longint;
  end;
function PeekMessage(var lpMsg: TMsg; hWnd: Longint; wMin, wMax, wRemove: Longword): Boolean; external 'PeekMessageW@user32.dll stdcall';
function TranslateMessage(var lpMsg: TMsg): Boolean; external 'TranslateMessage@user32.dll stdcall';
function DispatchMessage(var lpMsg: TMsg): Longint; external 'DispatchMessageW@user32.dll stdcall';

procedure PumpMessages();
var M: TMsg;
begin
  while PeekMessage(M, 0, 0, 0, 1) do begin TranslateMessage(M); DispatchMessage(M); end;
end;

// Waits up to MaxMs for setup-code.txt; the window stays usable (ProcessMessages in every pass).
procedure WaitForSetupCode(MaxMs: Integer);
var Waited: Integer;
begin
  SetupCodeCached := SetupCodeText();
  Waited := 0;
  // "Fertigstellen" stays off while waiting, otherwise a click would end the setup before the code is shown
  WizardForm.NextButton.Enabled := False;
  while (SetupCodeCached = '') and (Waited < MaxMs) do begin
    PumpMessages;
    Sleep(100);
    Waited := Waited + 100;
    SetupCodeCached := SetupCodeText();
  end;
  WizardForm.NextButton.Enabled := True;
  Log('Einrichtungscode: ' + IntToStr(Waited) + ' ms gewartet, ' + IntToStr(Length(SetupCodeCached)) + ' Zeichen');
end;

// Has the app that just started an account already? Asks /api/auth/state of the running app (up to about 10 s, it may still be starting).
// Result: 10 = an account exists, 11 = no account and a set-up code is required, 12 = no account and no code required, 0 = no answer.
// The code file alone is no proof: the setup reads it right after the service start, and a file of an earlier run could still lie there.
function AppAccountState(): Integer;
var Script: TArrayOfString; FileName: String; Code: Integer;
begin
  Result := 0;
  FileName := ExpandConstant('{tmp}\layerholm-konto.ps1');
  SetArrayLength(Script, 10);
  Script[0] := '$u = ''http://127.0.0.1:' + GetPort('') + '/api/auth/state''';
  Script[1] := 'for ($i = 0; $i -lt 10; $i++) {';
  Script[2] := '  try {';
  Script[3] := '    $j = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri $u).Content | ConvertFrom-Json';
  Script[4] := '    if (-not $j.setup) { exit 10 }';
  Script[5] := '    if ($j.setup_code) { exit 11 } else { exit 12 }';
  Script[6] := '  } catch { Start-Sleep -Seconds 1 }';
  Script[7] := '}';
  Script[8] := 'exit 0';
  Script[9] := '';
  if not SaveStringsToFile(FileName, Script, False) then exit;
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + FileName + '"', '', SW_HIDE, ewWaitUntilTerminated, Code) then Code := 0;
  if (Code >= 10) and (Code <= 12) then Result := Code;
  Log('Konto-Stand der App: ' + IntToStr(Result));
end;

// Adds a paragraph to the text of the finish page
procedure AddFinishedText(Text: String);
begin
  WizardForm.FinishedLabel.Caption := WizardForm.FinishedLabel.Caption + #13#10#13#10 + Text;
  WizardForm.FinishedLabel.AdjustHeight();
end;

// Data folders on the finish page: the one of the app and, with the gateway, the one of the gateway
procedure AddFinishedFolders();
var Text: String;
begin
  Text := 'Datenordner: ' + GetDataDir('');
  if GatewayChosen() then Text := Text + #13#10 + 'Datenordner des Gast-Zugangs: ' + GetGatewayDir('');
  AddFinishedText(Text);
end;

// The field with the code below the text. Result: its lower edge.
function AddCodeField(): Integer;
var Field: TNewEdit;
begin
  Field := TNewEdit.Create(WizardForm);
  Field.Parent := WizardForm.FinishedPage;
  Field.Left := WizardForm.FinishedLabel.Left;
  Field.Width := ScaleX(190);
  Field.Top := WizardForm.FinishedLabel.Top + WizardForm.FinishedLabel.Height + ScaleY(8);
  Field.ReadOnly := True;
  Field.Font.Size := 12;
  Field.Font.Style := [fsBold];
  Field.Text := SetupCodeCached;
  Result := Field.Top + Field.Height;
end;

// Text of the code on the finish page. The code only matters while the app has no account: an update with accounts (or the switch
// LAYERHOLM_SETUP_CODE=0) shows nothing about it. Result: lower edge of the field with the code, 0 = no field.
function AddCodeText(): Integer;
var State: Integer;
begin
  Result := 0;
  State := AppAccountState();
  if (State = 10) or (State = 12) then exit;
  // The last page appears right after [Run] started the service; the app writes the file a few seconds later. ssDone only runs after
  // "Fertigstellen", so the wait has to happen here (first install long, update short; the silent run shows no page).
  if DatabaseExists then WaitForSetupCode(4000) else WaitForSetupCode(20000);
  if SetupCodeCached = '' then begin
    // no code yet: the app was not as far as that. The hint names the file.
    AddFinishedText('Falls Layerholm nach einem Einrichtungscode fragt: Im Startmenü zeigt ihn „Layerholm Einrichtungscode“.');
    exit;
  end;
  AddFinishedText('Einrichtungscode für das erste Konto. Öffnest du Layerholm von hier, trägt Layerholm ihn selbst ein. ' +
    'Später zeigt ihn „Layerholm Einrichtungscode“ im Startmenü.');
  Result := AddCodeField();
end;

// What "open Layerholm in the browser" on the finish page starts: with a set-up code the address that carries it behind "#" (the app
// reads it there and removes it), otherwise the shortcut file. Layerholm.url and the start menu entries never get the code.
function BrowserTarget(Param: String): String;
begin
  if Length(SetupCodeCached) = 14 then Result := 'http://localhost:' + GetPort('') + '/#setup-code=' + SetupCodeCached
  else Result := ExpandConstant('{app}\Layerholm.url');
end;

// The list "open Layerholm" moves below the added text (and shrinks by the same amount), so that the text never covers it
procedure PlaceRunList(FieldBottom: Integer);
var Bottom, Height: Integer;
begin
  Bottom := WizardForm.FinishedLabel.Top + WizardForm.FinishedLabel.Height;
  if FieldBottom > Bottom then Bottom := FieldBottom;
  Height := Bottom + ScaleY(12) - WizardForm.RunList.Top;
  if Height > 0 then begin
    WizardForm.RunList.Top := WizardForm.RunList.Top + Height;
    WizardForm.RunList.Height := WizardForm.RunList.Height - Height;
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
var FieldBottom: Integer;
begin
  if CurPageID <> wpFinished then exit;
  // Inno calls CurPageChanged(wpFinished) in the silent run too; it shows no page there, so no waiting (n12d3c-3)
  if WizardSilent then exit;
  AddFinishedFolders();
  if MovedAside <> '' then AddFinishedText(AsidePlace());
  FieldBottom := AddCodeText();
  PlaceRunList(FieldBottom);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var Back: Integer;
begin
  // Completion mark (bt2d2-03): set before copying, remove after copying. If it stays, the setup was incomplete.
  if CurStep = ssInstall then begin
    SecureFolders();
    DatabaseExists := FileExists(GetDataDir('') + '\layerholm.db');
    // service is stopped here: the app reads this flag at start and drops its stored scope (bindResetApply)
    if ScopeChosenOnPurpose() then begin
      ForceDirectories(GetDataDir(''));
      SaveStringToFile(GetDataDir('') + '\listen-reset.flag', 'Setup chose the scope on purpose.', False);
      Log('Erreichbar bewusst gewählt: App-Einstellung wird beim Start zurückgesetzt');
    end;
    // likewise HTTPS (httpsResetApply)
    if HttpsNewChoice then begin
      ForceDirectories(GetDataDir(''));
      SaveStringToFile(GetDataDir('') + '\https-reset.flag', 'Setup chose HTTPS on purpose.', False);
      Log('HTTPS bewusst gewählt: App-Einstellung wird beim Start zurückgesetzt');
    end;
    ForceDirectories(ExpandConstant('{app}\app'));
    SaveStringToFile(ExpandConstant('{app}\app\.setup-running'), 'Setup kopiert gerade. Bleibt diese Datei, wurde das Setup abgebrochen.', False);
  end;
  if CurStep = ssPostInstall then DeleteFile(ExpandConstant('{app}\app\.setup-running'));
  if CurStep = ssDone then begin
    // check only after the service start from [Run] (BT10-02): otherwise the setup reports "Fertig" with a dead app
    if not ServiceHealthyCached() then begin
      Back := VersionRollBack();
      if Back = 1 then
        SuppressibleMsgBox('Die neue Fassung von Layerholm startet nicht. Das Setup hat deshalb die bisherige Fassung wiederhergestellt. ' +
          'Sie läuft wieder (http://localhost:' + PreviousOrNewPort() + ').' + FolderHint() + #13#10#13#10 +
          'Das Update ist nicht eingespielt.' + DataHint() + ' Schick bitte die Dateien im Ordner ' + ExpandConstant('{app}\logs') + ' an den Entwickler.',
          mbError, MB_OK, IDOK)
      else if Back = 3 then
        SuppressibleMsgBox('Die neue Fassung von Layerholm startet nicht. Die bisherige Fassung kann nicht zurückgeholt werden: ' + NamesBackText() + #13#10#13#10 +
          'Das Setup hat deshalb nichts getauscht, die neue Fassung bleibt installiert und die Daten sind unverändert. ' +
          'Die Meldungen des Dienstes stehen in ' + ExpandConstant('{app}\logs') + '. Mit dem Startmenü-Eintrag „Layerholm Vorige Fassung wiederherstellen“ ' +
          'kannst du es später noch einmal versuchen (mit dem Passwort der Sicherungen).', mbError, MB_OK, IDOK)
      else if Back = 2 then
        SuppressibleMsgBox('Layerholm startet nicht, auch nicht nach dem Zurückholen der bisherigen Fassung. Die Daten sind unberührt ' +
          '(Datenordner: ' + GetDataDir('') + '). Die Meldungen des Dienstes stehen in ' + ExpandConstant('{app}\logs') + '. ' +
          'Einstellungen › Datensicherung & Export › „Stand vorher“ in der App hilft nur, wenn die App wieder läuft.', mbError, MB_OK, IDOK)
      else
        SuppressibleMsgBox('Layerholm startet nicht. Das war die Erstinstallation, es gibt keine bisherige Fassung zum Zurückholen. ' +
          'Die Meldungen des Dienstes stehen in ' + ExpandConstant('{app}\logs') + '.', mbError, MB_OK, IDOK);
      // Return value for silent runs (/VERYSILENT, automatic updates): 10 = rolled back and running, 11 = rolled back, does not
      // run, 12 = first installation does not run, 13 = not rolled back (old data could not be restored, new version stays). The message boxes are missing there; the result is in the setup log (/LOG).
      Log('Update NICHT erfolgreich, Rückroll-Ergebnis ' + IntToStr(Back));
      if WizardSilent then begin
        if Back = 1 then ExitProcess(10)
        else if Back = 2 then ExitProcess(11)
        else if Back = 3 then ExitProcess(13)
        else ExitProcess(12);
      end;
      exit;
    end;
    TidyPreviousVersions();
    if HelperNoLongerChosen() then DelTree(ExpandConstant('{app}\update-helper'), True, True, True);
    // chosen earlier in another program folder: its task would go on starting the program there. Only now, after a rollback the old folder needs it
    if HelperTaskLeft() then begin
      if not Exec(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "Layerholm-Update" /F', '', SW_HIDE, ewWaitUntilTerminated, Back) then Back := -1;
      Log('Aufgabe des Update-Helfers aus dem früheren Ordner entfernt, Rückgabe ' + IntToStr(Back));
    end;
  end;
  // Guest gateway: does it run? An error does not roll back the app (it works without the gateway too), it is only reported.
  if (CurStep = ssDone) and GatewayChosen() then begin
    if GatewayState <> 1 then
      SuppressibleMsgBox('Der Gast-Zugang konnte nicht eingerichtet werden (das virtuelle Dienstkonto ließ sich nicht setzen). Layerholm läuft ohne ihn. ' +
        'Das Setup-Protokoll (/LOG) nennt den Grund.', mbError, MB_OK, IDOK)
    else if not HealthCheckOn('http://127.0.0.1:3100/health') then
      SuppressibleMsgBox('Der Gast-Zugang startet nicht. Layerholm läuft ohne ihn. Die Meldungen des Dienstes stehen in ' +
        ExpandConstant('{app}\logs-gateway') + '.', mbError, MB_OK, IDOK);
  end;
  if (CurStep = ssDone) and not WizardSilent and ScopeNetwork() and NetworkPublic() then
    SuppressibleMsgBox('Hinweis: Windows führt dein Netzwerk als „Öffentlich“. Dann lässt die Firewall das Handy nicht an Layerholm heran. ' +
      'Am PC selbst (http://localhost:' + GetPort('') + ') geht es trotzdem.' + #13#10#13#10 +
      'Abhilfe, nur im eigenen Heimnetz: Windows-Einstellungen › Netzwerk und Internet › Ethernet bzw. WLAN › dein Netzwerk › ' +
      'Netzwerkprofiltyp „Privates Netzwerk“. In fremden WLANs (Café, Hotel) besser „Öffentlich“ lassen.',
      mbInformation, MB_OK, IDOK);
end;
