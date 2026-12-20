# 登录器回归测试：--check / --update（含断点续传）、launcher.ini 不被改写、兼容标志默认不写注册表。
# 用法：powershell -ExecutionPolicy Bypass -File launcher\test\test-launcher.ps1
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path (Split-Path -Parent $here) 'dist'
$csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
$T = Join-Path $env:TEMP 'dnflauncher-test'
$port = 18085
if (Test-Path $T) { Remove-Item $T -Recurse -Force }
$clientDir = Join-Path $T 'srv-client'
$game = Join-Path $T 'game root'
New-Item -ItemType Directory -Force (Join-Path $clientDir 'ImagePacks2'), (Join-Path $clientDir 'optional'), $game | Out-Null
$fails = 0
function Check($name, $ok) { if ($ok) { Write-Host "  [OK]   $name" } else { Write-Host "  [FAIL] $name"; $script:fails++ } }
function Sha($f) { (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLowerInvariant() }
function Run($argline) {
    $out = Join-Path $T 'out.txt'
    $p = Start-Process -FilePath (Join-Path $game 'DNFLauncher.exe') -ArgumentList $argline -Wait -PassThru -RedirectStandardOutput $out
    Get-Content $out -Encoding UTF8 | ForEach-Object { Write-Host "    | $_" }
    return $p.ExitCode
}

& $csc /nologo /codepage:65001 /optimize+ /out:"$T\MockServer.exe" /reference:System.Web.Extensions.dll (Join-Path $here 'MockServer.cs')
if ($LASTEXITCODE -ne 0) { throw 'MockServer build failed' }
$rnd = New-Object byte[] (2 * 1024 * 1024); (New-Object Random 3).NextBytes($rnd)
[IO.File]::WriteAllBytes((Join-Path $clientDir 'ImagePacks2\big.npk'), $rnd)
[IO.File]::WriteAllText((Join-Path $clientDir 'Script.pvf'), 'pvf v2')
[IO.File]::WriteAllText((Join-Path $clientDir 'optional\opt.txt'), 'optional')
Copy-Item (Join-Path $dist 'DNFLauncher.exe') $game
$ini = "[server]`r`nname=回归测试服`r`nurl=http://127.0.0.1:$port`r`nhost=127.0.0.1`r`n[game]`r`nexe=DNF_test.exe`r`n"
[IO.File]::WriteAllBytes((Join-Path $game 'launcher.ini'), [byte[]](0xFF, 0xFE) + [Text.Encoding]::Unicode.GetBytes($ini))
$iniBefore = Sha (Join-Path $game 'launcher.ini')

$mock = Start-Process -FilePath "$T\MockServer.exe" -PassThru -WindowStyle Hidden -RedirectStandardOutput "$T\mock.log" `
    -ArgumentList "$port `"$clientDir`" --drop=ImagePacks2/big.npk --cfghost=10.9.8.7"
try {
    Start-Sleep -Seconds 1
    Write-Host '== --check（有更新）'
    Check 'exit 2' ((Run '--check') -eq 2)
    Write-Host '== --update（big.npk 第一次中断，应续传）'
    Check 'exit 0' ((Run '--update') -eq 0)
    Check 'big.npk sha256 正确' ((Sha (Join-Path $game 'ImagePacks2\big.npk')) -eq (Sha (Join-Path $clientDir 'ImagePacks2\big.npk')))
    Check '使用 Range 续传' ((Get-Content "$T\mock.log" -Raw) -match 'big\.npk Range=bytes=\d+-')
    Check '非必需文件已下载' (Test-Path (Join-Path $game 'optional\opt.txt'))
    Write-Host '== --check（已是最新）'
    Check 'exit 0' ((Run '--check') -eq 0)
    Write-Host '== --full --check'
    Check 'exit 0' ((Run '--check --full') -eq 0)
    Check 'launcher.ini 未被改写' ((Sha (Join-Path $game 'launcher.ini')) -eq $iniBefore)
}
finally {
    Stop-Process -Id $mock.Id -Force -ErrorAction SilentlyContinue
}

Write-Host '== 兼容标志（32 位 PowerShell 反射调用 Compat.ApplyLayers，仅使用临时路径）'
$fake = Join-Path $T 'compat test\DNF_test.exe'
New-Item -ItemType Directory -Force (Split-Path $fake) | Out-Null
[IO.File]::WriteAllText($fake, 'x')
$ps32 = "$env:WINDIR\SysWOW64\WindowsPowerShell\v1.0\powershell.exe"
$script = @"
`$a = [Reflection.Assembly]::LoadFrom('$dist\DNFLauncher.exe')
`$c = `$a.GetType('Dnf60.Launcher.Compat')
`$k = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers'
function Val { try { (Get-ItemProperty -LiteralPath `$k -Name '$fake' -ErrorAction Stop).'$fake' } catch { '<none>' } }
`$s = New-Object (`$a.GetType('Dnf60.Launcher.UserSettings'))
'default CompatLayers=' + `$s.CompatLayers
[void]`$c.GetMethod('ApplyLayers').Invoke(`$null, @('$fake', `$false, `$false)); 'after disabled=' + (Val)
[void]`$c.GetMethod('ApplyLayers').Invoke(`$null, @('$fake', `$true, `$false)); 'after enabled=' + (Val)
[void]`$c.GetMethod('ApplyLayers').Invoke(`$null, @('$fake', `$false, `$false)); 'after disabled again=' + (Val)
"@
$r = & $ps32 -NoProfile -Command $script
$r | ForEach-Object { Write-Host "    | $_" }
Check '默认关闭' ($r -contains 'default CompatLayers=False')
Check '关闭时不写注册表' ($r -contains 'after disabled=<none>')
Check '手动开启后写入 HIGHDPIAWARE' ($r -contains 'after enabled=~ HIGHDPIAWARE')
Check '再关闭后移除' ($r -contains 'after disabled again=<none>')

if ($fails -eq 0) { Write-Host 'ALL PASSED'; exit 0 } else { Write-Host "$fails FAILED"; exit 1 }
