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
$options = @('-F','none','-o','StrictHostKeyChecking=yes','-o','HostKeyAlgorithms=ssh-ed25519','-o','ForwardAgent=no',
  '-o','ClearAllForwardings=yes','-o','ConnectTimeout=100','-o','UpdateHostKeys=no',
  '-o','ServerAliveInterval=10','-o','ServerAliveCountMax=6','-o','ConnectionAttempts=2')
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
  if ($sha -ne 'C7B62448E936BCD8A9013401387C577E950CAFA9D237FC15D82CE2F533652698') { throw 'Unexpected recovery helper.' }
  $probe = Join-Path (Split-Path -Parent $PSCommandPath) '..\..\..\scripts\probe-ink.mjs'
  $probeBytes = [Text.Encoding]::UTF8.GetBytes([IO.File]::ReadAllText($probe).Replace("`r`n","`n"))
  $algorithm = [Security.Cryptography.SHA256]::Create()
  try { $probeSha = [BitConverter]::ToString($algorithm.ComputeHash($probeBytes)).Replace('-','') }
  finally { $algorithm.Dispose() }
  if ($probeSha -ne '30C55719793AD653D3A7CAAF80AC1988DBE953B5095B1DB0ACFBF2680E8F1CCC') { throw 'Unexpected probe helper.' }
  $source = $source.Replace('__INK_PROBE_BASE64__',[Convert]::ToBase64String($probeBytes))
  $bytes = [Text.Encoding]::UTF8.GetBytes($source)
  $stream = New-Object System.IO.MemoryStream
  try {
    $gzip = [IO.Compression.GZipStream]::new($stream,[IO.Compression.CompressionMode]::Compress,$true)
    try { $gzip.Write($bytes,0,$bytes.Length) } finally { $gzip.Dispose() }
    $payload = [Convert]::ToBase64String($stream.ToArray())
  } finally { $stream.Dispose() }
  $command = "exec bash -c 'source <(printf %s $payload | base64 -d | gzip -dc)'"
  if ($command.Length -gt 29000) { throw 'Recovery command too long.' }
  if ($CheckOnly) { Write-Host "Verified local recovery helper $sha, no connection attempted."; exit 0 }
  Write-Host 'Resume the paused installation. Keep the existing transaction checkpoint. No local wallet access.'
  Write-Host 'SWITCH on the VPS replaces QuickNode with PublicNode for this Keeper and its matching read-only probe. Gelato remains primary.'
  Write-Host 'If requested, SYNC enables host time synchronization. Only enter the Keeper key in the VPS hidden prompt.'
  if ((Read-Host 'Type RESUME to continue') -cne 'RESUME') { throw 'Cancelled.' }
  Write-Host 'Waiting for SSH handshake. This may take up to 100 seconds. Do not start another window.'
  & $ssh @options -p $Port -tt $target $command
  if ($LASTEXITCODE -eq 255) {
    Write-Host 'SSH was interrupted. Installation status is unknown. Keep the VPS files and use the console recovery instructions.'
    exit 1
  }
  if ($LASTEXITCODE -ne 0) { Write-Host 'The server has not confirmed installation. Check the messages above.'; exit 1 }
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
