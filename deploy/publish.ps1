# Publish the dnf60-server image to Docker Hub.
#
# The image is built on the deploy host by deploy.ps1 (tags dnf60-server:<ver>, guoshengkai/dnf60-server:<ver> and :latest).
# This script exports it from the host with `docker save`, copies the tar to this machine and pushes it with `crane`
# (a single-file registry client), so the deploy host does not need access to Docker Hub.
#
# The Docker Hub password is never stored in the repo: pass it with the DOCKERHUB_PASSWORD environment variable,
# or type it when prompted.
#
# Usage:
#   $env:DOCKERHUB_PASSWORD = '...'
#   powershell -ExecutionPolicy Bypass -File deploy\publish.ps1 [-Version 1.1.1] [-Repo guoshengkai/dnf60-server] [-Target root@192.168.1.25]
param(
    [string]$Version = "1.2.14",
    [string]$Repo = "guoshengkai/dnf60-server",
    [string]$Target = "root@192.168.1.25",
    [string]$Username = "guoshengkai",
    [string]$Crane = "",
    [string]$AliasTag = "latest"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
function Step($m) { Write-Host "==> $m" -ForegroundColor Cyan }

if (-not $Crane) {
    $local = Join-Path $root ".tools\crane\crane.exe"
    if (Test-Path $local) { $Crane = $local }
    elseif (Get-Command crane -ErrorAction SilentlyContinue) { $Crane = "crane" }
    else { throw "crane not found. Download go-containerregistry_Windows_x86_64.tar.gz from https://github.com/google/go-containerregistry/releases and extract crane.exe to .tools\crane\" }
}
$password = $env:DOCKERHUB_PASSWORD
if (-not $password) {
    $sec = Read-Host "Docker Hub password for $Username" -AsSecureString
    $password = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
}

$tar = Join-Path $env:TEMP "dnf60-image-$Version.tar"
Step "Export $Repo`:$Version from $Target"
& ssh -o ConnectTimeout=15 $Target "docker save -o /tmp/dnf60-image.tar $Repo`:$Version && ls -l /tmp/dnf60-image.tar"
if ($LASTEXITCODE -ne 0) { throw "docker save failed (run deploy.ps1 first)" }
& scp -q -o ConnectTimeout=15 "${Target}:/tmp/dnf60-image.tar" $tar
if ($LASTEXITCODE -ne 0) { throw "scp image failed" }
& ssh -o ConnectTimeout=15 $Target "rm -f /tmp/dnf60-image.tar"

try {
    Step "Push $Repo`:$Version and :$AliasTag"
    $password | & $Crane auth login index.docker.io -u $Username --password-stdin
    if ($LASTEXITCODE -ne 0) { throw "docker hub login failed" }
    & $Crane push $tar "index.docker.io/$Repo`:$Version"
    if ($LASTEXITCODE -ne 0) { throw "push failed" }
    if ($AliasTag) {
        & $Crane tag "index.docker.io/$Repo`:$Version" $AliasTag
        if ($LASTEXITCODE -ne 0) { throw "tag $AliasTag failed" }
    }
    Step "Digest"
    & $Crane digest "index.docker.io/$Repo`:$Version"
} finally {
    # crane stores the credential in ~/.docker/config.json; remove it again
    $oldEap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    & $Crane auth logout index.docker.io 2>$null | Out-Null
    $ErrorActionPreference = $oldEap
    Remove-Item $tar -Force -ErrorAction SilentlyContinue
}
Step "Done. Pull with: docker pull $Repo`:$Version"
