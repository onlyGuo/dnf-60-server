# 界面截图测试：启动 MockServer（--slow 以便截到下载进度），用 Shot.exe 依次截取登录器主界面、设置、
# 安装器服务器地址对话框、离线欢迎页、欢迎页、选择目录、文件清单、下载进度、完成页。
# 用法：powershell -ExecutionPolicy Bypass -File launcher\test\test-gui.ps1   截图输出到 %TEMP%\dnfpatch-gui-test\shots
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path (Split-Path -Parent $here) 'dist'
$csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
$T = Join-Path $env:TEMP 'dnfpatch-gui-test'
$port = 18090
if (Test-Path $T) { Remove-Item $T -Recurse -Force }
$shots = Join-Path $T 'shots'
$patchDir = Join-Path $T 'srv-patch'
$clientDir = Join-Path $T 'srv-client'
$gameRoot = Join-Path $T 'launcher root'
$instDir = Join-Path $T 'install target'
New-Item -ItemType Directory -Force $shots, (Join-Path $patchDir 'plugins'), $clientDir, $gameRoot, $instDir | Out-Null

& $csc /nologo /codepage:65001 /optimize+ /out:"$T\MockServer.exe" /reference:System.Web.Extensions.dll (Join-Path $here 'MockServer.cs')
if ($LASTEXITCODE -ne 0) { throw 'MockServer build failed' }
& $csc /nologo /codepage:65001 /platform:x86 /target:exe /out:"$T\Shot.exe" /reference:System.Drawing.dll /reference:System.Windows.Forms.dll (Join-Path $here 'Shot.cs')
if ($LASTEXITCODE -ne 0) { throw 'Shot build failed' }

$rnd = New-Object byte[] (3 * 1024 * 1024); (New-Object Random 7).NextBytes($rnd)
[IO.File]::WriteAllBytes((Join-Path $patchDir 'DNF_test.exe'), $rnd)
[IO.File]::WriteAllText((Join-Path $patchDir 'd3d8.dll'), 'same d3d8')
[IO.File]::WriteAllText((Join-Path $patchDir 'version.dll'), 'version proxy')
[IO.File]::WriteAllText((Join-Path $patchDir 'plugins\core.dll'), 'core plugin')
[IO.File]::WriteAllText((Join-Path $clientDir 'Script.pvf'), 'pvf')
Copy-Item (Join-Path $dist 'DNFLauncher.exe') (Join-Path $T 'srv-DNFLauncher.exe')

# 登录器目录：launcher.ini 的 host 与服务器 /api/launcher/config 返回的不同（应只提示，不改 ini）
$ini = "[server]`r`nname=截图测试服`r`nurl=http://127.0.0.1:$port`r`nhost=127.0.0.1`r`n[game]`r`nexe=DNF_test.exe`r`n"
[IO.File]::WriteAllBytes((Join-Path $gameRoot 'launcher.ini'), [byte[]](0xFF, 0xFE) + [Text.Encoding]::Unicode.GetBytes($ini))
$iniBefore = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $gameRoot 'launcher.ini')))
# 安装目标：已有游戏目录，含一个旧文件和一个相同文件
[IO.File]::WriteAllText((Join-Path $instDir 'Script.pvf'), 'pvf')
[IO.File]::WriteAllText((Join-Path $instDir 'DNF_test.exe'), 'old exe')
[IO.File]::WriteAllText((Join-Path $instDir 'd3d8.dll'), 'same d3d8')

$mock = Start-Process -FilePath "$T\MockServer.exe" -PassThru -WindowStyle Hidden -RedirectStandardOutput "$T\mock.log" `
    -ArgumentList "$port `"$clientDir`" `"--patch=$patchDir`" `"--launcher=$T\srv-DNFLauncher.exe`" --slow=60 --cfghost=10.9.8.7"
try {
    Start-Sleep -Seconds 1
    $p = Start-Process -FilePath "$T\Shot.exe" -Wait -PassThru -RedirectStandardOutput "$T\shot.txt" `
        -ArgumentList "`"$dist\DNFLauncher.exe`" `"$gameRoot`" `"$dist\DNFPatchInstaller.exe`" `"$shots`" http://127.0.0.1:$port `"$instDir`" http://127.0.0.1:18099"
    Get-Content "$T\shot.txt" -Encoding UTF8
    Write-Host "Shot exit code: $($p.ExitCode)"
    $iniAfter = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $gameRoot 'launcher.ini')))
    Write-Host "launcher.ini unchanged by launcher: $($iniBefore -eq $iniAfter)"
    $log = Join-Path $gameRoot 'launcher.log'
    if (Test-Path $log) { Select-String -Path $log -Pattern 'host=' -Encoding UTF8 | ForEach-Object { Write-Host "launcher.log: $($_.Line)" } }
    Write-Host "install target files:"
    Get-ChildItem -LiteralPath $instDir -Recurse | ForEach-Object { Write-Host "  $($_.FullName.Substring($instDir.Length))" }
    Get-ChildItem $shots | ForEach-Object { Write-Host "  shot: $($_.FullName)" }
}
finally {
    Stop-Process -Id $mock.Id -Force -ErrorAction SilentlyContinue
}
