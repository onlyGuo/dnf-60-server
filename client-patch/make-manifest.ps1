# 生成/刷新 client-patch\manifest.json（修改补丁文件后运行）
#   powershell -ExecutionPolicy Bypass -File client-patch\make-manifest.ps1
# 清单记录每个补丁文件的相对路径、大小、SHA-256；服务端启动时据此校验并同步到游戏目录。
# obsolete：已废弃的文件，服务端同步时会从游戏目录删除。
param(
    [string[]]$Obsolete = @("plugins/netfix.dll")
)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$items = @()
Get-ChildItem $root -Recurse -File | Where-Object {
    $_.Name -notin @("manifest.json", "make-manifest.ps1", "README.md")
} | Sort-Object FullName | ForEach-Object {
    $rel = $_.FullName.Substring($root.Length + 1).Replace("\", "/")
    $items += [ordered]@{
        path   = $rel
        size   = $_.Length
        sha256 = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
    }
}
$manifest = [ordered]@{
    schema      = 1
    description = "DNF 60 客户端补丁文件集（修复版 DNF_test.exe + 插件加载器 + 兼容 DLL）。服务端启动时同步到游戏目录。"
    files       = $items
    obsolete    = $Obsolete
}
$json = $manifest | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $root "manifest.json"), $json.Replace("`r`n", "`n") + "`n", (New-Object Text.UTF8Encoding($false)))
Write-Host ("已写入 manifest.json：{0} 个文件，废弃 {1} 个" -f $items.Count, $Obsolete.Count)
