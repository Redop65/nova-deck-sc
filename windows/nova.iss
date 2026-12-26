#ifndef NovaVersion
  #error Missing NovaVersion
#endif
[Setup]
AppId=NOVA-Deck-SC-Redop65
AppName=NOVA DECK SC
AppVersion={#NovaVersion}
AppPublisher=Redop65
AppSupportURL=https://github.com/Redop65/nova-deck-sc/issues
AppUpdatesURL=https://github.com/Redop65/nova-deck-sc/releases
DefaultDirName={localappdata}\Programs\NOVA Deck SC
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
MinVersion=10.0
WizardStyle=modern
DisableProgramGroupPage=yes
DisableDirPage=yes
OutputDir=..\dist
Compression=lzma2/fast
SolidCompression=yes
InfoBeforeFile=info.txt
LicenseFile=..\NOVA_7A\RSI-LICENSE.txt
CloseApplications=yes
RestartApplications=no
UninstallDisplayName=NOVA DECK SC {#NovaVersion}
#ifdef Smoke
Uninstallable=no
CreateUninstallRegKey=no
UsePreviousAppDir=no
OutputBaseFilename=Smoke-NOVA
#else
OutputBaseFilename=NOVA-Deck-SC-{#NovaVersion}-win64
#endif

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: desktopicon; Description: "Crear acceso directo en el escritorio"

[Files]
Source: "..\.nova-build\runtime\*"; DestDir: "{app}\runtime"; Excludes: "\libs\bin\*,python312._pth,__pycache__\*,*.pyc"; Flags: recursesubdirs ignoreversion
Source: "python312._pth"; DestDir: "{app}\runtime"; Flags: ignoreversion
Source: "..\.nova-build\payload\*"; DestDir: "{app}"; Excludes: "\assets\icons\*"; Flags: recursesubdirs ignoreversion
Source: "..\.nova-build\payload\assets\icons\*"; DestDir: "{app}\assets\icons"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "..\.nova-build\templates\config\buttons.json"; DestDir: "{app}\config"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "..\.nova-build\templates\config\mfd.json"; DestDir: "{app}\config"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "..\.nova-build\templates\config\settings.example.json"; DestDir: "{app}\config"; DestName: "settings.json"; Flags: onlyifdoesntexist uninsneveruninstall

#ifndef Smoke
[Icons]
Name: "{userprograms}\NOVA DECK SC\NOVA DECK SC"; Filename: "{app}\start.bat"; Parameters: "--browser"; WorkingDir: "{app}"; Comment: "Menu NORMAL, LIVE, DEMO, TEST y actualizaciones"
Name: "{userprograms}\NOVA DECK SC\NOVA - LIVE solo lectura (red privada)"; Filename: "{app}\start.bat"; Parameters: "--live --test-mode"; WorkingDir: "{app}"
Name: "{userprograms}\NOVA DECK SC\NOVA - Probar cabina"; Filename: "{app}\probar-cabina.bat"; WorkingDir: "{app}"
Name: "{userprograms}\NOVA DECK SC\NOVA - Buscar actualizaciones"; Filename: "{app}\actualizar-nova.bat"; WorkingDir: "{app}"
Name: "{userprograms}\NOVA DECK SC\NOVA - Sin conexion a GitHub"; Filename: "{app}\start.bat"; Parameters: "--offline --browser"; WorkingDir: "{app}"
Name: "{userdesktop}\NOVA DECK SC"; Filename: "{app}\start.bat"; Parameters: "--browser"; WorkingDir: "{app}"; Tasks: desktopicon; Comment: "Menu NORMAL, LIVE, DEMO, TEST y actualizaciones"

[Run]
Filename: "{app}\start.bat"; Parameters: "--browser"; WorkingDir: "{app}"; Description: "Abrir NOVA DECK SC - Holographic Bridge"; Flags: postinstall nowait skipifsilent shellexec
#endif
