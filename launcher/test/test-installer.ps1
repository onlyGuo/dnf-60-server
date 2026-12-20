# 在线安装器静默模式测试：编译并启动 test\MockServer.cs（模拟 /api/patch/info、/api/update/file、/download/launcher.exe），
# 然后用 /S /D=<目录> 运行 dist\DNFPatchInstaller.exe 的副本并检查结果。
# 用法：powershell -ExecutionPolicy Bypass -File launcher\test\test-installer.ps1
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path (Split-Path -Parent $here) 'dist'
$csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
$T = Join-Path $env:TEMP 'dnfpatch-online-test'
$P1 = 18080; $P2 = 18081; $P3 = 18082; $Dead = 18099
$mocks = @()
if (Test-Path $T) { Remove-Item $T -Recurse -Force }
New-Item -ItemType Directory -Force $T | Out-Null

$fails = 0
function Check($name, $ok) {
    if ($ok) { Write-Host "  [OK]   $name" } else { Write-Host "  [FAIL] $name"; $script:fails++ }
}
function Sha($f) { (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLowerInvariant() }
function Write-Utf16($path, $text) {
    [IO.File]::WriteAllBytes($path, [byte[]](0xFF, 0xFE) + [Text.Encoding]::Unicode.GetBytes($text))
}
function Write-ServerIni($dir, $url) {
    Write-Utf16 (Join-Path $dir 'server.ini') "[server]`r`nname=DNF60 测试包`r`nurl=$url`r`nhost=127.0.0.1`r`n"
}
function Write-LauncherIni($path, $url) {
    Write-Utf16 $path "[server]`r`nname=旧服`r`nurl=$url`r`nhost=10.0.0.1`r`nregister=http://old/register`r`n[game]`r`nexe=DNF_test.exe`r`n"
}
function Read-Utf16($path) {
    $b = [IO.File]::ReadAllBytes($path)
    if ($b.Length -lt 2 -or $b[0] -ne 0xFF -or $b[1] -ne 0xFE) { return $null }
    [Text.Encoding]::Unicode.GetString($b, 2, $b.Length - 2)
}
function Run($file, $argline) {
    $out = Join-Path $T 'out.txt'
    $p = Start-Process -FilePath $file -ArgumentList $argline -Wait -PassThru -RedirectStandardOutput $out
    Get-Content $out -Encoding UTF8 | ForEach-Object { Write-Host "    | $_" }
    return $p.ExitCode
}
function Start-Mock($port, $extra) {
    $log = Join-Path $T "mock-$port.log"
    $a = "$port `"$clientDir`" `"--patch=$patchDir`" `"--launcher=$launcherSrc`" $extra"
    $p = Start-Process -FilePath $mockExe -ArgumentList $a -PassThru -WindowStyle Hidden -RedirectStandardOutput $log
    for ($i = 0; $i -lt 50; $i++) {
        try { Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$port/api/patch/info" -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep -Milliseconds 100 }
    }
    $script:mocks += $p
}
function Part-Files($dir) { @(Get-ChildItem -LiteralPath $dir -Recurse -File -Filter '*.part' -ErrorAction SilentlyContinue) }

try {
    # ---- 编译模拟服务端
    $mockExe = Join-Path $T 'MockServer.exe'
    & $csc /nologo /codepage:65001 /optimize+ /out:$mockExe /reference:System.Web.Extensions.dll (Join-Path $here 'MockServer.cs')
    if ($LASTEXITCODE -ne 0) { throw 'MockServer build failed' }

    # ---- 服务端数据：补丁文件 + 登录器
    $patchDir = Join-Path $T 'srv-patch'
    $clientDir = Join-Path $T 'srv-client'
    New-Item -ItemType Directory -Force (Join-Path $patchDir 'plugins'), (Join-Path $patchDir 'sub'), $clientDir | Out-Null
    $rnd = New-Object byte[] (3 * 1024 * 1024); (New-Object Random 42).NextBytes($rnd)
    [IO.File]::WriteAllBytes((Join-Path $patchDir 'DNF_test.exe'), $rnd)       # 3 MB，用于测试断点续传
    [IO.File]::WriteAllText((Join-Path $patchDir 'd3d8.dll'), 'same d3d8')
    [IO.File]::WriteAllText((Join-Path $patchDir 'version.dll'), 'version proxy')
    [IO.File]::WriteAllText((Join-Path $patchDir 'plugins\core.dll'), 'core plugin')
    [IO.File]::WriteAllText((Join-Path $patchDir 'sub\中文 文件.txt'), '中文内容')
    $launcherSrc = Join-Path $T 'srv-DNFLauncher.exe'
    Copy-Item (Join-Path $dist 'DNFLauncher.exe') $launcherSrc

    Start-Mock $P1 ''
    Start-Mock $P2 '--corrupt=plugins/core.dll'
    Start-Mock $P3 '--drop=DNF_test.exe'

    # ---- 安装器副本：门户下载包里的文件名
    $bare = Join-Path $T 'bare'                 # 没有 server.ini
    $pkg = Join-Path $T 'pkg dir'               # 有 server.ini
    New-Item -ItemType Directory -Force $bare, $pkg | Out-Null
    $instName = 'DNF60怀旧服补丁安装器.exe'
    Copy-Item (Join-Path $dist 'DNFPatchInstaller.exe') (Join-Path $bare $instName)
    Copy-Item (Join-Path $dist 'DNFPatchInstaller.exe') (Join-Path $pkg $instName)
    $bareExe = Join-Path $bare $instName
    $pkgExe = Join-Path $pkg $instName
    Write-ServerIni $pkg "http://127.0.0.1:$P1"

    # ---- 已有游戏目录（路径含空格）
    $target = Join-Path $T 'game dir'
    New-Item -ItemType Directory -Force $target | Out-Null
    [IO.File]::WriteAllText((Join-Path $target 'Script.pvf'), 'pvf')
    [IO.File]::WriteAllText((Join-Path $target 'DNF_test.exe'), 'old exe')
    [IO.File]::WriteAllText((Join-Path $target 'd3d8.dll'), 'same d3d8')
    [IO.File]::WriteAllText((Join-Path $target 'DNF_CHINA.cfg'), 'player cfg')
    Write-LauncherIni (Join-Path $target 'launcher.ini') "http://127.0.0.1:$P1"

    Write-Host '== 无 server.ini 且无 /SERVER'
    Check 'exit 1' ((Run $bareExe "/S /D=$target") -eq 1)

    Write-Host '== /SERVER 格式错误'
    Check 'exit 1' ((Run $bareExe "/S /SERVER=ftp://x /D=$target") -eq 1)
    Check '提示参数无效（未尝试连接）' ((Get-Content (Join-Path $T 'out.txt') -Encoding UTF8 -Raw) -match '/SERVER 参数无效')

    Write-Host '== 服务器无法连接'
    Check 'exit 1' ((Run $bareExe "/S /SERVER=http://127.0.0.1:$Dead /D=$target") -eq 1)

    Write-Host '== 缺少 /D'
    Check 'exit 1' ((Run $pkgExe '/S') -eq 1)

    Write-Host '== 静默安装（server.ini，含空格路径）'
    $oldIni = [IO.File]::ReadAllBytes((Join-Path $target 'launcher.ini'))
    $code = Run $pkgExe "/S /D=$target"
    Check 'exit 0' ($code -eq 0)
    Check 'DNF_test.exe 已替换且 sha256 正确' ((Sha (Join-Path $target 'DNF_test.exe')) -eq (Sha (Join-Path $patchDir 'DNF_test.exe')))
    Check 'plugins\core.dll 已下载' ((Get-Content (Join-Path $target 'plugins\core.dll') -Raw) -eq 'core plugin')
    Check 'version.dll 已下载' (Test-Path (Join-Path $target 'version.dll'))
    Check '中文/空格文件名' ((Get-Content -LiteralPath (Join-Path $target 'sub\中文 文件.txt') -Encoding UTF8 -Raw) -eq '中文内容')
    Check 'DNFLauncher.exe 已下载且 sha256 正确' ((Sha (Join-Path $target 'DNFLauncher.exe')) -eq (Sha $launcherSrc))
    Check 'DNF_CHINA.cfg 未改动' ((Get-Content (Join-Path $target 'DNF_CHINA.cfg') -Raw) -eq 'player cfg')
    Check '没有残留 .part' ((Part-Files $target).Count -eq 0)
    $ini = Read-Utf16 (Join-Path $target 'launcher.ini')
    Check 'launcher.ini 为 UTF-16LE BOM' ($ini -ne $null)
    Check 'launcher.ini name 取服务器名称' ($ini -match '(?m)^name=测试服\r?$')
    Check 'launcher.ini url' ($ini -match "(?m)^url=http://127\.0\.0\.1:$P1\r?$")
    Check 'launcher.ini host' ($ini -match '(?m)^host=127\.0\.0\.1\r?$')
    Check 'launcher.ini [game] exe' ($ini -match '(?ms)^\[game\]\r?\n.*^exe=DNF_test\.exe\r?$')
    Check 'launcher.ini 保留 register 等其他键（同一服务器）' ($ini -match 'register=http://old/register')
    $bk = @(Get-ChildItem -LiteralPath $target -Directory -Filter 'patch-backup-*')
    Check '生成一个备份目录' ($bk.Count -eq 1)
    if ($bk.Count -eq 1) {
        Check '备份含原 DNF_test.exe' ((Get-Content (Join-Path $bk[0].FullName 'DNF_test.exe') -Raw) -eq 'old exe')
        Check '备份含原 launcher.ini' ([Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $bk[0].FullName 'launcher.ini'))) -eq [Convert]::ToBase64String($oldIni))
        Check '内容相同的 d3d8.dll 不备份' (-not (Test-Path (Join-Path $bk[0].FullName 'd3d8.dll')))
        Check '新增文件不备份' (-not (Test-Path (Join-Path $bk[0].FullName 'version.dll')))
    }

    Write-Host '== 再次安装：全部已是最新'
    Start-Sleep -Seconds 1
    $code = Run $pkgExe "/S /D=$target"
    Check 'exit 0' ($code -eq 0)
    Check '没有新增备份目录' (@(Get-ChildItem -LiteralPath $target -Directory -Filter 'patch-backup-*').Count -eq 1)
    Check '日志显示已是最新' ((Get-Content (Join-Path $T 'out.txt') -Encoding UTF8 -Raw) -match '需要下载 0 个文件')

    Write-Host '== launcher.ini 指向其他服务器 + /KEEPINI'
    Start-Sleep -Seconds 1
    Write-LauncherIni (Join-Path $target 'launcher.ini') 'http://other.example.com'
    Check 'exit 0' ((Run $pkgExe "/S /KEEPINI /D=$target") -eq 0)
    Check 'launcher.ini 保留' ((Read-Utf16 (Join-Path $target 'launcher.ini')) -match 'other\.example\.com')

    Write-Host '== launcher.ini 指向其他服务器（默认替换并备份）'
    Start-Sleep -Seconds 1
    Check 'exit 0' ((Run $pkgExe "/S /D=$target") -eq 0)
    $ini = Read-Utf16 (Join-Path $target 'launcher.ini')
    Check 'launcher.ini 已替换' ($ini -match "url=http://127\.0\.0\.1:$P1")
    Check '替换时不保留旧服务器的 register' ($ini -notmatch 'register=')
    $bk = @(Get-ChildItem -LiteralPath $target -Directory -Filter 'patch-backup-*' | Sort-Object Name)
    Check '旧 launcher.ini 已备份' (($bk.Count -eq 2) -and ((Read-Utf16 (Join-Path $bk[-1].FullName 'launcher.ini')) -match 'other\.example\.com'))

    Write-Host '== /SERVER 优先于 server.ini'
    $pkg2 = Join-Path $T 'pkg2'
    New-Item -ItemType Directory -Force $pkg2 | Out-Null
    Copy-Item $pkgExe $pkg2
    Write-ServerIni $pkg2 "http://127.0.0.1:$Dead"
    $t2 = Join-Path $T 'new empty dir'
    Check 'exit 0' ((Run (Join-Path $pkg2 $instName) "/S /SERVER=127.0.0.1:$P1 /D=$t2") -eq 0)
    $ini = Read-Utf16 (Join-Path $t2 'launcher.ini')
    Check '使用 /SERVER 地址' ($ini -match "url=http://127\.0\.0\.1:$P1")
    Check '空目录安装：登录器与补丁就位' ((Test-Path (Join-Path $t2 'DNFLauncher.exe')) -and (Test-Path (Join-Path $t2 'DNF_test.exe')))
    Check '空目录安装：无备份目录' (@(Get-ChildItem -LiteralPath $t2 -Directory -Filter 'patch-backup-*').Count -eq 0)

    Write-Host '== server.ini 中 url 格式错误'
    Write-ServerIni $pkg2 'http://bad host:80/?x'
    Check 'exit 1' ((Run (Join-Path $pkg2 $instName) "/S /D=$t2") -eq 1)

    Write-Host '== sha256 校验失败（服务器返回被改动的 plugins/core.dll）'
    $t3 = Join-Path $T 'corrupt target'
    New-Item -ItemType Directory -Force $t3 | Out-Null
    [IO.File]::WriteAllText((Join-Path $t3 'DNF_test.exe'), 'old exe')
    $code = Run $bareExe "/S /SERVER=http://127.0.0.1:$P2 /D=$t3"
    Check 'exit 2' ($code -eq 2)
    Check '重试 3 次' (@(Select-String -Path (Join-Path $T 'out.txt') -Pattern '第 \d/3 次' -Encoding UTF8).Count -eq 3)
    Check '游戏目录未被修改（DNF_test.exe 仍为旧文件）' ((Get-Content (Join-Path $t3 'DNF_test.exe') -Raw) -eq 'old exe')
    Check '未写入其他文件' (-not (Test-Path (Join-Path $t3 'DNFLauncher.exe')) -and -not (Test-Path (Join-Path $t3 'launcher.ini')))
    Check '没有残留 .part' ((Part-Files $t3).Count -eq 0)

    Write-Host '== 下载中断后续传（DNF_test.exe 第一次只发一半）'
    $t4 = Join-Path $T 'resume target'
    $code = Run $bareExe "/S /SERVER=http://127.0.0.1:$P3 /D=$t4"
    Check 'exit 0' ($code -eq 0)
    Check 'DNF_test.exe sha256 正确' ((Sha (Join-Path $t4 'DNF_test.exe')) -eq (Sha (Join-Path $patchDir 'DNF_test.exe')))
    Check '使用 Range 续传' ((Get-Content (Join-Path $T "mock-$P3.log") -Raw) -match 'DNF_test\.exe Range=bytes=\d+-')

    Write-Host '== 安装器不写注册表 / 不夹带载荷'
    $self = [IO.File]::ReadAllBytes((Join-Path $dist 'DNFPatchInstaller.exe'))
    $tail = [Text.Encoding]::ASCII.GetString($self, $self.Length - 8, 8)
    Check '文件尾没有 DNFPATCH 载荷标记' ($tail -ne 'DNFPATCH')
    $txt = [Text.Encoding]::ASCII.GetString($self)
    Check '不含 PK zip 头以外的载荷（无 PK\x03\x04）' ($txt.IndexOf("PK$([char]3)$([char]4)") -lt 0)
}
finally {
    foreach ($m in $mocks) { try { Stop-Process -Id $m.Id -Force -ErrorAction SilentlyContinue } catch { } }
}

if ($fails -eq 0) { Write-Host 'ALL PASSED'; exit 0 } else { Write-Host "$fails FAILED"; exit 1 }
