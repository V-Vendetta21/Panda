# Check the Windows installer the way a user meets it: silent per-user install, launch from
# the Start-menu shortcut target, a screenshot, then uninstall, making sure notes and
# settings in %APPDATA%\Panda survive the uninstall. Runs on a Windows CI runner.
#
#   pwsh scripts/windows-install-check.ps1 -Installer dist\Panda-Setup-0.3.1.exe [-Out win-check]
param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [string]$Out = "win-check"
)
$ErrorActionPreference = 'Continue'
$fail = 0
function Ok($m) { Write-Host "PASS: $m" }
function Bad($m) { Write-Host "FAIL: $m"; $script:fail = 1 }
function Note($m) { Write-Host "NOTE: $m" }
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\Panda'
$exe = Join-Path $installDir 'Panda.exe'
$data = Join-Path $env:APPDATA 'Panda'

Write-Host "== host: $((Get-CimInstance Win32_OperatingSystem).Caption) $([Environment]::OSVersion.Version) $env:PROCESSOR_ARCHITECTURE"
$sig = Get-AuthenticodeSignature $Installer
Note "installer signature: $($sig.Status) $($sig.SignerCertificate.Subject)"

Write-Host "== install (per user, silent)"
$p = Start-Process -FilePath $Installer -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -eq 0) { Ok "installer exited 0" } else { Bad "installer exit code $($p.ExitCode)" }
if (Test-Path $exe) { Ok "installed to $installDir" } else { Bad "Panda.exe not found in $installDir" }
$lnk = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Panda.lnk'
if (Test-Path $lnk) { Ok "Start menu shortcut" } else { Bad "no Start menu shortcut" }
$un = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'Panda' }
if ($un) { Ok "listed in Installed apps (version $($un.DisplayVersion))" } else { Bad "no uninstall entry" }
# The installer may start Panda itself (run after finish); start from a clean slate.
Get-Process Panda -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2

Write-Host "== launch"
$app = Start-Process -FilePath $exe -PassThru
Start-Sleep 20
$procs = Get-Process Panda -ErrorAction SilentlyContinue
if ($procs) { Ok "Panda running ($($procs.Count) processes)" } else { Bad "Panda not running after launch" }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save((Join-Path $Out 'launched.png'))
Ok "screenshot saved"
if (Test-Path (Join-Path $data 'panda-data.json')) { Ok "user data created in %APPDATA%\Panda" } else { Bad "no panda-data.json in $data" }
"keep-me" | Set-Content (Join-Path $data 'uninstall-probe.txt')

Write-Host "== uninstall (silent), user data kept"
$u = Join-Path $installDir 'Uninstall Panda.exe'
$p = Start-Process -FilePath $u -ArgumentList '/S' -Wait -PassThru
# NSIS uninstallers copy themselves to %TEMP% and return at once: wait for the folder to go.
for ($i = 0; $i -lt 30 -and (Test-Path $exe); $i++) { Start-Sleep 1 }
if (-not (Get-Process Panda -ErrorAction SilentlyContinue)) { Ok "uninstaller stopped Panda" } else { Bad "Panda still running after uninstall" }
if (-not (Test-Path $exe)) { Ok "program files removed" } else { Bad "Panda.exe still present" }
if (Test-Path (Join-Path $data 'panda-data.json')) { Ok "notes and settings kept in %APPDATA%\Panda" } else { Bad "user data was deleted" }
if (-not (Test-Path $lnk)) { Ok "Start menu shortcut removed" } else { Bad "shortcut left behind" }
exit $fail
