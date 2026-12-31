# Run locally in an interactive PowerShell. Never pass the Keeper key to this script.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[0-9]{1,3}(\.[0-9]{1,3}){3}$')][string]$ServerAddress,
  [Parameter(Mandatory=$true)][ValidateRange(1,65535)][int]$Port,
  [Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-f]{64}$')][string]$PackageId,
  [string]$OutputPath,
  [switch]$CheckOnly,
  [switch]$Resume
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  $OutputPath = Join-Path (Split-Path -Parent $PSCommandPath) '..\..\..\..\..\outputs\InkMine-Mainnet'
}
$OutputPath = (Resolve-Path -LiteralPath $OutputPath -ErrorAction Stop).ProviderPath
$ip = [System.Net.IPAddress]::Parse($ServerAddress)
if ($ip.ToString() -cne $ServerAddress) { throw 'Provide the exact IPv4 address.' }
$PackageId = $PackageId.ToLowerInvariant()
$package = Join-Path $OutputPath ('settlement-' + $PackageId.Substring(0,16))
$list = Join-Path $package 'SHA256SUMS'
function Get-InkPackageHash([string]$Path) {
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  try {
    $stream = [System.IO.File]::OpenRead($Path)
    try { return [System.BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-','').ToLowerInvariant() }
    finally { $stream.Dispose() }
  } finally { $algorithm.Dispose() }
}
if ((Get-InkPackageHash $list) -ne $PackageId) { throw 'Package ID mismatch.' }
$files = @('runner.cjs','install.sh','inkmine-settlement.service','manifest.json')
$records = @(Get-Content -LiteralPath $list -Encoding ASCII)
if ($records.Count -ne $files.Count) { throw 'Unexpected manifest length.' }
$upload = @($list)
foreach ($name in $files) {
  $file = Join-Path $package $name
  $hash = Get-InkPackageHash $file
  if ($records -cnotcontains "$hash  $name") { throw "Invalid file $name" }
  $upload += $file
}
$ssh = (Get-Command ssh.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$scp = (Get-Command scp.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$options = @('-o','StrictHostKeyChecking=yes','-o','HostKeyAlgorithms=ssh-ed25519','-o','ForwardAgent=no',
  '-o','ClearAllForwardings=yes','-o','ConnectTimeout=15','-o','UpdateHostKeys=no')
$target = "root@$ServerAddress"
$remote = '/root/inkmine-settlement-' + [System.Guid]::NewGuid().ToString('N')
Write-Host "Target $ServerAddress port $Port. Package $PackageId"
if ($Resume) {
  $recovery = Join-Path (Split-Path -Parent $PSCommandPath) 'resume.sh'
  $source = [IO.File]::ReadAllText($recovery).Replace("`r`n","`n")
  $bytes = [Text.Encoding]::UTF8.GetBytes($source)
  $algorithm = [Security.Cryptography.SHA256]::Create()
  try { $sha = [BitConverter]::ToString($algorithm.ComputeHash($bytes)).Replace('-','') }
  finally { $algorithm.Dispose() }
  if ($sha -ne 'F273DB1FB8D3A46F149707E61DCD66F319DA0DF9FDE4E23ADA7521046D8A93DC') { throw 'Unexpected recovery helper.' }
  $payload = [Convert]::ToBase64String($bytes)
  $command = "exec bash -c 'source <(printf %s $payload | base64 -d)'"
  if ($CheckOnly) { Write-Host "Verified local recovery helper $sha, no connection attempted."; exit 0 }
  Write-Host 'Resume the paused installation. Keep the existing transaction checkpoint. No local wallet access.'
  Write-Host 'If requested, SYNC enables host time synchronization. Only enter the Keeper key in the VPS hidden prompt.'
  if ((Read-Host 'Type RESUME to continue') -cne 'RESUME') { throw 'Cancelled.' }
  & $ssh @options -p $Port -tt $target $command
  if ($LASTEXITCODE -ne 0) { throw 'The server has not confirmed installation. Check the messages above.' }
  Write-Host 'Installation confirmed. Verify the paused heartbeat and purchases state above.'
  exit 0
}
if ($CheckOnly) { Write-Host 'Local package and OpenSSH checked. No connection attempted.'; exit 0 }
Write-Host 'Confirm the SSH fingerprint in your provider console and change any exposed passwords first.'
Write-Host 'You may need to enter the VPS login password for each SSH connection. The Keeper key belongs ONLY in the remote systemd prompt.'
if ((Read-Host 'Type UPLOAD to copy the checked public files and launch the interactive setup') -cne 'UPLOAD') { throw 'Cancelled.' }
& $ssh @options -p $Port $target "umask 077 && mkdir -m 700 -- $remote"
if ($LASTEXITCODE -ne 0) { throw 'SSH failed. Check the stored ED25519 host key and access.' }
& $scp @options -P $Port @upload ("{0}:{1}/" -f $target,$remote)
if ($LASTEXITCODE -ne 0) { throw 'Upload failed. Setup was not started.' }
$command = "cd $remote && echo '$PackageId  SHA256SUMS' | sha256sum -c - && sha256sum --strict -c SHA256SUMS && bash install.sh"
& $ssh -tt @options -p $Port $target $command
if ($LASTEXITCODE -ne 0) { throw 'Setup did not confirm a paused heartbeat. Check the VPS service before opening mining.' }
Write-Host 'Installation confirmed. Check the paused heartbeat and the separate purchase readiness requirements.'
