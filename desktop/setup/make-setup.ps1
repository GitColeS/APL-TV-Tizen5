# APL TV for Windows: the installer, from the zip that desktop/pack.js makes (dist\apl-tv-v<version>-windows-x64.zip).
#   powershell -File desktop\setup\make-setup.ps1            -> dist\APL-TV-Setup-<version>.exe
#   ... -Personal                                            -> dist\APL-TV-Setup-<version>-personal.exe (a zip made with
#                                                               this PC's local files: keys.local.js, never published)
# Built with the C# compiler every Windows has (.NET Framework 4.8): nothing to install.
# Signed when a code-signing certificate is on this PC (CurrentUser\My, or APLTV_SIGN_THUMBPRINT), with a timestamp;
# without one it is built unsigned and says so.
param([string]$Zip = "", [switch]$Personal)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here "..\..")
$version = (Get-Content (Join-Path $root "app\version.json") -Raw | ConvertFrom-Json).version
if (-not $Zip) { $Zip = Join-Path $root "dist\apl-tv-v$version-windows-x64.zip" }
if (-not (Test-Path $Zip)) { throw "no zip: $Zip (node desktop\pack.js win32 first)" }
$obj = Join-Path $here "obj"; New-Item -ItemType Directory -Force $obj | Out-Null
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$fw = Split-Path $csc
$icon = Join-Path $root "desktop\icon.ico"
$logo = Join-Path $root "desktop\www\icon.png"
if (-not (Test-Path $logo)) { $logo = Join-Path $root "app\icon.png" }
$manifest = Join-Path $here "app.manifest"
$refs = @("/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:$fw\System.IO.Compression.dll", "/r:$fw\System.IO.Compression.FileSystem.dll")

# the certificate, if there is one
$thumb = $env:APLTV_SIGN_THUMBPRINT
if (-not $thumb) { $c = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert -ErrorAction SilentlyContinue | Where-Object { $_.NotAfter -gt (Get-Date) } | Select-Object -First 1; if ($c) { $thumb = $c.Thumbprint } }
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Filter signtool.exe -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.FullName -match '\\x64\\' } | Sort-Object FullName -Descending | Select-Object -First 1
function Sign($file) {
    if (-not $thumb) { return $false }
    if (-not $signtool) { Write-Warning "certificate found but no signtool.exe (Windows SDK)"; return $false }
    & $signtool.FullName sign /sha1 $thumb /fd sha256 /tr http://timestamp.digicert.com /td sha256 /d "APL TV" $file | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "signing failed: $file" }
    return $true
}

"namespace AplTvSetup { static class AppVersion { public const string Text = `"$version`"; } }" | Set-Content -Encoding UTF8 (Join-Path $obj "AppVersion.cs")
$uninst = Join-Path $obj "uninstall.exe"
& $csc /nologo /optimize+ /target:winexe /codepage:65001 "/out:$uninst" "/win32icon:$icon" "/win32manifest:$manifest" $refs (Join-Path $here "Uninstall.cs")
if ($LASTEXITCODE -ne 0) { throw "uninstaller did not build" }
$signed = Sign $uninst

$name = "APL-TV-Setup-$version" + $(if ($Personal) { "-personal" } else { "" }) + ".exe"
$out = Join-Path $root "dist\$name"
& $csc /nologo /optimize+ /target:winexe /codepage:65001 "/out:$out" "/win32icon:$icon" "/win32manifest:$manifest" $refs `
    "/resource:$Zip,payload.zip" "/resource:$uninst,uninstall.exe" "/resource:$logo,logo.png" `
    (Join-Path $here "Setup.cs") (Join-Path $obj "AppVersion.cs")
if ($LASTEXITCODE -ne 0) { throw "installer did not build" }
$signed = (Sign $out) -and $signed
$mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
"installer: $out ($mb MB, " + $(if ($signed) { "signed" } else { "NOT signed: no code-signing certificate on this PC" }) + ")"
