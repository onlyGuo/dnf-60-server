# Generate/refresh client-patch-ch12\manifest.json
param(
    [string[]]$Obsolete = @("plugins/netfix.dll", "plugins/assist.dll", "plugins/gm.dll", "DNF_test.exe", "DNF_a12.exe")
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
    description = "DNF 60 A12 (ch12) client patch set (DNF.exe + version.dll + minimal A12 core.dll + compat DLLs; no assist.dll/gm.dll)."
    files       = $items
    obsolete    = $Obsolete
}
$json = $manifest | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $root "manifest.json"), $json.Replace("`r`n", "`n") + "`n", (New-Object Text.UTF8Encoding($false)))
Write-Host ("Wrote manifest.json: {0} files, {1} obsolete" -f $items.Count, $Obsolete.Count)
