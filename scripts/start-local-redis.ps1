$ErrorActionPreference = 'Stop'
$backendRoot = Split-Path -Parent $PSScriptRoot
$redisRoot = Join-Path $backendRoot '.local\redis'
$packageVersion = '4.1.7'
$packageRoot = Join-Path $redisRoot "memurai-$packageVersion"
$redisExe = Join-Path $packageRoot 'tools\memurai.exe'

# This is a workspace-local development process, not a Windows service installation.
$probe = New-Object System.Net.Sockets.TcpClient
try {
  $connection = $probe.ConnectAsync('127.0.0.1', 6379)
  if ($connection.Wait(500) -and $probe.Connected) {
    Write-Host 'Port 6379 is already listening; checking Redis from Node.'
    exit 0
  }
} catch {
  # No local server is listening yet.
} finally {
  $probe.Dispose()
}

New-Item -ItemType Directory -Path $redisRoot -Force | Out-Null
if (-not (Test-Path -LiteralPath $redisExe)) {
  $archive = Join-Path $redisRoot "memurai-$packageVersion.zip"
  $packageUrl = "https://api.nuget.org/v3-flatcontainer/memuraideveloper/$packageVersion/memuraideveloper.$packageVersion.nupkg"
  Write-Host "Downloading official Memurai Developer $packageVersion for local development..."
  Invoke-WebRequest -Uri $packageUrl -OutFile $archive -TimeoutSec 60
  # SHA512 published in the official NuGet catalog for MemuraiDeveloper 4.1.7.
  $expected = 'yC0p3Vfmr3yYZ9MoEJ3HgGZIPhalBgUGuFHH0OtSd6cuRHYqJmQM6gpRs2t2sMiQX1T9h4weeb90F1+IhsaCvg=='
  $hasher = [System.Security.Cryptography.SHA512]::Create()
  $stream = [System.IO.File]::OpenRead($archive)
  try {
    $actual = [Convert]::ToBase64String($hasher.ComputeHash($stream))
  } finally {
    $stream.Dispose()
    $hasher.Dispose()
  }
  if ($actual -ne $expected) { throw 'The Memurai package checksum did not match NuGet metadata.' }
  Expand-Archive -LiteralPath $archive -DestinationPath $packageRoot -Force
}

$signature = Get-AuthenticodeSignature -LiteralPath $redisExe
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike '*Janea Systems*') {
  throw 'The Memurai executable does not have a valid vendor signature.'
}

$dataDir = Join-Path $redisRoot 'data'
New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
$dataPath = $dataDir.Replace('\', '/')
$logPath = (Join-Path $redisRoot 'redis.log').Replace('\', '/')
$configPath = Join-Path $redisRoot 'redis.conf'
@"
bind 127.0.0.1
protected-mode yes
port 6379
maxmemory 256mb
maxmemory-policy noeviction
appendonly yes
appendfsync everysec
save ""
dir "$dataPath"
logfile "$logPath"
loglevel notice
"@ | Set-Content -LiteralPath $configPath -Encoding ASCII

$redisProcess = Start-Process -FilePath $redisExe -ArgumentList ('"' + $configPath + '"') -WorkingDirectory (Split-Path -Parent $redisExe) -WindowStyle Hidden -RedirectStandardOutput (Join-Path $redisRoot 'stdout.log') -RedirectStandardError (Join-Path $redisRoot 'stderr.log') -PassThru
$redisProcess.Id | Set-Content -LiteralPath (Join-Path $redisRoot 'redis.pid')
Write-Host "Started local Redis-compatible Memurai (PID $($redisProcess.Id)), bound to 127.0.0.1:6379."
