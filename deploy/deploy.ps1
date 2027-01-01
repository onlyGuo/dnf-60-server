# Build the dnf60-server Docker image on the target host and (re)deploy it.
# Usage: powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1 [-Target root@192.168.1.25] [-SkipBuild] [-SkipGameFiles]
param(
    [string]$Target = "root@192.168.1.25",
    [string]$PublicHost = "192.168.1.25",
    [string]$Version = "1.2.14",
    [switch]$SkipBuild,
    [switch]$SkipGameFiles,
    [switch]$BuildFull,
    [switch]$NoRestart
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $root "deploy\build"
$ssh = @("-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", $Target)

function Step($m) { Write-Host "==> $m" -ForegroundColor Cyan }

if (-not $SkipBuild) {
    Step "Build server jar (mvn package)"
    & cmd /c "`"$root\mvn.cmd`" -o -q -B -DskipTests package"
    if ($LASTEXITCODE -ne 0) { throw "mvn package failed" }
    Step "Build web UI"
    Push-Location (Join-Path $root "webui"); & npm run build | Out-Null; Pop-Location
    if (-not (Test-Path (Join-Path $root "launcher\dist\DNFLauncher.exe"))) { throw "launcher\dist is empty; run launcher\build.cmd first" }
}

Step "Refresh client patch manifests"
foreach ($patchDir in @("client-patch", "client-patch-ch12")) {
    $mk = Join-Path $root "$patchDir\make-manifest.ps1"
    if (-not (Test-Path $mk)) { throw "Missing $mk" }
    & powershell -NoProfile -ExecutionPolicy Bypass -File $mk
    if ($LASTEXITCODE -ne 0) { throw "make-manifest.ps1 failed for $patchDir" }
    $mfPath = Join-Path $root "$patchDir\manifest.json"
    $mf = [IO.File]::ReadAllText($mfPath, [Text.Encoding]::UTF8) | ConvertFrom-Json
    foreach ($f in $mf.files) {
        $fp = Join-Path (Join-Path $root $patchDir) $f.path
        if (-not (Test-Path $fp)) { throw "Missing patch file: $patchDir/$($f.path)" }
        $len = (Get-Item $fp).Length
        $hash = (Get-FileHash -Algorithm SHA256 $fp).Hash.ToLower()
        if ($len -ne $f.size -or $hash -ne $f.sha256) {
            throw "Manifest mismatch after refresh: $patchDir/$($f.path) (actual $len/$hash vs manifest $($f.size)/$($f.sha256))"
        }
    }
    Write-Host ("    OK: {0}/manifest.json ({1} files)" -f $patchDir, $mf.files.Count) -ForegroundColor Green
}

Step "Stage build context"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force "$stage\webui", "$stage\web-client", "$stage\launcher" | Out-Null
Copy-Item (Join-Path $root "target\dnf-cn-server-$Version.jar") "$stage\app.jar"
Copy-Item (Join-Path $root "webui\dist") "$stage\webui\dist" -Recurse
Copy-Item (Join-Path $root "web-client\dist") "$stage\web-client\dist" -Recurse
Copy-Item (Join-Path $root "launcher\dist") "$stage\launcher\dist" -Recurse
Copy-Item (Join-Path $root "client-patch") "$stage\client-patch" -Recurse
Remove-Item "$stage\client-patch\make-manifest.ps1" -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $root "client-patch-ch12") "$stage\client-patch-ch12" -Recurse
Remove-Item "$stage\client-patch-ch12\make-manifest.ps1" -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $root "data") "$stage\data" -Recurse
Get-ChildItem "$stage\data" -Recurse -Directory | Where-Object { $_.Name -in @("patch", "pvf-backups") } | Remove-Item -Recurse -Force
Copy-Item (Join-Path $root "deploy\Dockerfile") "$stage\Dockerfile"
$ep = [IO.File]::ReadAllText((Join-Path $root "deploy\entrypoint.sh")).Replace("`r`n", "`n")
[IO.File]::WriteAllText("$stage\entrypoint.sh", $ep, (New-Object Text.UTF8Encoding($false)))

Step "Upload context and build image on $Target"
& ssh @ssh "rm -rf /opt/dnf-server/build && mkdir -p /opt/dnf-server/build /opt/dnf-server/game-files /opt/dnf-server/data /opt/dnf-server/logs"
# PowerShell 5 pipes corrupt binary data between native commands: tar to a file, then scp
$ctx = Join-Path $env:TEMP "dnf60-context.tar"
& tar -C $stage -cf $ctx .
& scp -q -o ConnectTimeout=15 $ctx "${Target}:/opt/dnf-server/context.tar"
if ($LASTEXITCODE -ne 0) { throw "scp context failed" }
& ssh @ssh "tar -xf /opt/dnf-server/context.tar -C /opt/dnf-server/build && rm -f /opt/dnf-server/context.tar"
Remove-Item $ctx -Force
& ssh @ssh "cd /opt/dnf-server/build && docker build -q -t dnf60-server:$Version -t guoshengkai/dnf60-server:$Version -t guoshengkai/dnf60-server:latest . && docker image ls | grep dnf60-server"
if ($LASTEXITCODE -ne 0) { throw "docker build failed" }

if ($BuildFull) {
    Step "Build full image with ch12 client files"
    $dfFull = [IO.File]::ReadAllText((Join-Path $root "deploy\Dockerfile.full")).Replace("`r`n", "`n")
    $dfFull | & ssh @ssh "cat > /opt/dnf-server/game-files/Dockerfile.full"
    & ssh @ssh "cd /opt/dnf-server/game-files && docker build -f Dockerfile.full --build-arg BASE_IMAGE=dnf60-server:$Version -t dnf60-server:$Version-full -t guoshengkai/dnf60-server:$Version-full -t guoshengkai/dnf60-server:full . && rm -f Dockerfile.full"
    if ($LASTEXITCODE -ne 0) { throw "docker full build failed" }
}

if (-not $SkipGameFiles) {
    Step "Sync game client files (first time ~1.9 GB)"
    $gf = Join-Path $env:TEMP "dnf60-client.tar"
& tar -C (Join-Path $root "game-files") -cf $gf client
& scp -q -o ConnectTimeout=15 $gf "${Target}:/opt/dnf-server/client.tar"
if ($LASTEXITCODE -ne 0) { throw "scp game files failed" }
& ssh @ssh "tar -xf /opt/dnf-server/client.tar -C /opt/dnf-server/game-files && rm -f /opt/dnf-server/client.tar && du -sh /opt/dnf-server/game-files/client"
Remove-Item $gf -Force
}

if (-not $NoRestart) {
    Step "Write compose files and start"
    $compose = [IO.File]::ReadAllText((Join-Path $root "deploy\docker-compose.yml")).Replace("`r`n", "`n")
    $compose | & ssh @ssh "cat > /opt/dnf-server/docker-compose.yml"
    $secrets = Join-Path $root "config\.db-secrets.txt"
    $dbPass = ((Get-Content $secrets) | Where-Object { $_ -like "app=*" }).Substring(4)
    "DNF_DB_PASSWORD=$dbPass`nDNF_PUBLIC_HOST=$PublicHost`nDNF_IMAGE=dnf60-server:$Version`n" | & ssh @ssh "cat > /opt/dnf-server/.env && chmod 600 /opt/dnf-server/.env"
    & ssh @ssh "cd /opt/dnf-server && docker compose up -d --force-recreate && docker compose ps"

    Step "Open firewall ports"
    & ssh @ssh "if systemctl is-active --quiet firewalld; then for p in 8080/tcp 7000-7004/tcp 7101/tcp 7200/tcp 10001-10002/tcp 5063/udp 5064/tcp; do firewall-cmd -q --permanent --add-port=`$p; done; firewall-cmd -q --reload; firewall-cmd --list-ports; fi"
    Step "Done. Portal: http://$PublicHost`:8080/  Console: http://$PublicHost`:8080/admin"
} else {
    Step "Skipped container restart (-NoRestart). Built images: dnf60-server:$Version$(if ($BuildFull) { ", dnf60-server:$Version-full" })"
}
