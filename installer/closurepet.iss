; ============================================================
;  可露希尔桌宠 · 用户级安装器（Inno Setup）
;  装到 %LOCALAPPDATA%\Programs\ClosurePetWeb，免管理员、免 UAC
;  注册表只写 HKCU：InstallPath / Version / InstallKind
;  卸载项由 Inno 自动写入 HKCU\...\Uninstall，出现在「设置 → 应用」
; ============================================================

#define MyAppName "可露希尔桌宠"
#define MyAppVersion "4.6.0"
#define MyAppPublisher "听-枫语"
#define MyAppExeName "可露希尔桌宠.exe"
#define MyAppId "{{E0C3B1A4-7F2D-4C58-9B61-2A8D5F3E7C90}"
#define MySite "https://ting-feng16.github.io/closure-pet-web/"
#define MyRepo "https://github.com/Ting-feng16/closure-pet-web"

[Setup]
AppId={#MyAppId}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MySite}
AppSupportURL={#MyRepo}/issues
AppUpdatesURL={#MyRepo}/releases
VersionInfoVersion=4.6.0.0
VersionInfoDescription={#MyAppName} 安装程序
VersionInfoCompany={#MyAppPublisher}
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}

; ---- 用户级：不弹 UAC ----
PrivilegesRequired=lowest

; ---- 安装位置：用户目录，更新器写入不需要提权 ----
DefaultDirName={localappdata}\Programs\ClosurePetWeb
DisableDirPage=no
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
AllowNoIcons=yes

; ---- 平台 ----
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

; ---- 输出 ----
OutputDir=..\build
OutputBaseFilename=ClosurePetWeb-{#MyAppVersion}-setup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
Compression=lzma2/normal
SolidCompression=yes
LZMAUseSeparateProcess=yes
WizardStyle=modern
ShowLanguageDialog=no
CloseApplications=yes
RestartApplications=no
DisableWelcomePage=no
DisableFinishedPage=no
SetupLogging=yes
UsePreviousAppDir=yes
UsePreviousTasks=yes

[Languages]
Name: "chs"; MessagesFile: "ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加任务："; Flags: checkedonce
Name: "startup"; Description: "开机自动启动（登录后自动跑起来）"; GroupDescription: "附加任务："; Flags: unchecked

[Files]
Source: "..\dist\可露希尔桌宠Web\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Comment: "右键她打开方舟主界面"; AppUserModelID: "ClosurePetWeb.DesktopPet"
Name: "{group}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; AppUserModelID: "ClosurePetWeb.DesktopPet"; Tasks: desktopicon
Name: "{userstartup}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; AppUserModelID: "ClosurePetWeb.DesktopPet"; Tasks: startup

[Registry]
Root: HKCU; Subkey: "Software\ClosurePetWeb"; ValueType: string; ValueName: "InstallPath"; ValueData: "{app}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\ClosurePetWeb"; ValueType: string; ValueName: "Version"; ValueData: "{#MyAppVersion}"
Root: HKCU; Subkey: "Software\ClosurePetWeb"; ValueType: string; ValueName: "InstallKind"; ValueData: "user"
Root: HKCU; Subkey: "Software\ClosurePetWeb"; ValueType: string; ValueName: "AppUserModelId"; ValueData: "ClosurePetWeb.DesktopPet"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "立即启动 {#MyAppName}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Messages]
WelcomeLabel2=这会把《明日方舟》可露希尔桌宠装进你当前用户目录：%n%n%1%n%n不需要管理员权限，不往 Program Files 和系统盘根目录写任何东西。装完会在「设置 → 应用」里出现卸载入口，随时能干净删掉，配置和头像都保留。
FinishedHeadingLabel=可露希尔已经住进桌面了
FinishedLabel=右键点桌面上的她，就会弹出方舟主界面。%n%n配置、头像和 API Key 存在 %n%APPDATA%\ClosurePetWeb%n重装或换版本都不会丢。
ConfirmUninstall=确定要卸载 %1 吗？%n%n程序会从 %2 删掉，配置目录会单独问你一次。
UninstalledAll=%1 已卸载干净。

[Code]
var
  KillDone: Boolean;

procedure KillPets();
var
  R: Integer;
begin
  if KillDone then Exit;
  KillDone := True;
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM "' + ExpandConstant('{#MyAppExeName}') + '"', '', SW_HIDE, ewWaitUntilTerminated, R);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM "可露希尔启动器.exe"', '', SW_HIDE, ewWaitUntilTerminated, R);
end;

function InitializeSetup(): Boolean;
begin
  KillDone := False;
  KillPets();
  Result := True;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then
    KillPets();
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  CfgDir: String;
  ErrCode: Integer;
begin
  if CurUninstallStep = usUninstall then
    KillPets();

  if CurUninstallStep = usPostUninstall then
  begin
    CfgDir := ExpandConstant('{userappdata}\ClosurePetWeb');

    // 静默卸载（/VERYSILENT）不弹任何窗，配置默认保留
    if WizardSilent() then
      Exit;

    if DirExists(CfgDir) then
    begin
      if MsgBox('要不要连配置一起删掉？' + #13#10 + #13#10 + CfgDir + #13#10 +
                '里面是你填的 API Key、换过的博士头像、使用统计。' + #13#10 +
                '留着的话，下次重装还是原来那个她。', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(CfgDir, True, True, True);
    end;

    if MsgBox('顺带提醒：绿色版如果还留在别的文件夹，那部分得你自己删。' + #13#10 +
              '要现在打开资源管理器看看吗？', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      ShellExec('open', ExpandConstant('{localappdata}\Programs'), '', '', SW_SHOWNORMAL, ewNoWait, ErrCode);
  end;
end;