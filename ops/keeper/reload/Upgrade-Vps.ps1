# Future owner-operated upgrade only. No credential or wallet file input is accepted.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[0-9]{1,3}(\.[0-9]{1,3}){3}$')][string]$ServerAddress,
  [Parameter(Mandatory=$true)][ValidateRange(1,65535)][int]$Port,
  [Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-f]{64}$')][string]$PackageId,
  [Parameter(Mandatory=$true)][ValidateSet('upgrade','rollback')][string]$Mode,
  [string]$OutputPath,
  [switch]$CheckOnly
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  $OutputPath = Join-Path (Split-Path -Parent $PSCommandPath) '..\..\..\..\..\outputs\InkMine-Mainnet'
}
$OutputPath = (Resolve-Path -LiteralPath $OutputPath -ErrorAction Stop).ProviderPath
if ([System.Net.IPAddress]::Parse($ServerAddress).ToString() -cne $ServerAddress) { throw 'Provide the exact IPv4 address.' }
$PackageId = $PackageId.ToLowerInvariant()
$Mode = $Mode.ToLowerInvariant()
$package = Join-Path $OutputPath ('reload-' + $PackageId.Substring(0,16))
$list = Join-Path $package 'SHA256SUMS'
function Get-InkReloadDigest([string]$FilePath) {
  $algorithm = [Security.Cryptography.SHA256]::Create()
  try {
    $stream = [IO.File]::OpenRead($FilePath)
    try { return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-','').ToLowerInvariant() }
    finally { $stream.Dispose() }
  } finally { $algorithm.Dispose() }
}
if ((Get-InkReloadDigest $list) -cne $PackageId) { throw 'Package ID mismatch.' }
$files = @('runner.cjs','reload.json','upgrade.sh')
$records = @(Get-Content -LiteralPath $list -Encoding ASCII)
if ($records.Count -ne $files.Count) { throw 'Unexpected package entries.' }
$upload = @($list)
foreach ($name in $files) {
  $file = Join-Path $package $name
  $hash = Get-InkReloadDigest $file
  if ($records -cnotcontains "$hash  $name") { throw "Invalid file $name" }
  $upload += $file
}
$ssh = (Get-Command ssh.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$scp = (Get-Command scp.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
if ($CheckOnly) { Write-Host 'Local candidate checks passed. No SSH connection attempted.'; exit 0 }
$options = @('-F','none','-o','StrictHostKeyChecking=yes','-o','HostKeyAlgorithms=ssh-ed25519','-o','ForwardAgent=no',
  '-o','ClearAllForwardings=yes','-o','ConnectTimeout=100','-o','UpdateHostKeys=no',
  '-o','ServerAliveInterval=10','-o','ServerAliveCountMax=6','-o','ConnectionAttempts=2')
$target = "root@$ServerAddress"
$remote = '/root/inkmine-reload-' + [System.Guid]::NewGuid().ToString('N')
Write-Host "Target $ServerAddress port $Port. Package $PackageId"
Write-Host "Only $Mode of the existing settlement service. No wallet import. Verify the SSH host key before continuing."
if ($Mode -eq 'upgrade') {
  Write-Host 'Keeper max 0.2 gwei including priority. Max execution per transaction 0.0028 ETH plus L1 data fees.'
  Write-Host 'Adds optional Auto-reload batches. Queued purchases and settlement keep their existing roles.'
}
$phrase = $Mode.ToUpperInvariant()
if ((Read-Host "Type $phrase to transfer the reviewed files and start interactive verification") -cne $phrase) { throw 'Cancelled.' }
& $ssh @options -p $Port $target "umask 077 && mkdir -m 700 -- $remote"
if ($LASTEXITCODE -ne 0) { throw 'SSH failed. Check your pinned host key and access.' }
& $scp @options -P $Port @upload ("{0}:{1}/" -f $target,$remote)
if ($LASTEXITCODE -ne 0) { throw 'Upload failed. The service was not changed.' }
$command = "cd $remote && echo '$PackageId  SHA256SUMS' | sha256sum -c - && sha256sum --strict -c SHA256SUMS && bash upgrade.sh $Mode $PackageId"
& $ssh -tt @options -p $Port $target $command
if ($LASTEXITCODE -ne 0) { throw 'Switch unconfirmed. Check service status and the active journal before retrying.' }
Write-Host "Confirmed $Mode heartbeat."
