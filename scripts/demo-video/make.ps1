# Rebuilds the 2:20 simulated demo with offline Windows TTS and ffmpeg.
param(
  [string]$Voice = 'Microsoft David Desktop',
  [int]$Rate = 0
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$out = Join-Path $root 'test-results/demo'
$vo = Join-Path $out 'vo'
$narration = Join-Path $PSScriptRoot 'narration.json'
$preview = $null
$startedPreview = $false
Push-Location $root
try {
  foreach ($cmd in 'ffmpeg','ffprobe','node','npm','npx') {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "$cmd is required" }
  }
  New-Item -ItemType Directory -Force $vo | Out-Null
  & (Join-Path $PSScriptRoot 'tts.ps1') -LinesJson $narration -OutDir $vo -Voice $Voice -Rate $Rate
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
  $listener = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object LocalPort -eq 4173
  if (-not $listener) {
    $preview = Start-Process -FilePath 'npx.cmd' -ArgumentList 'vite','preview','--port','4173','--strictPort' -WorkingDirectory $root -WindowStyle Hidden -PassThru
    $startedPreview = $true
    $deadline = (Get-Date).AddSeconds(30)
    do {
      Start-Sleep -Milliseconds 500
      try { $ready = (Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:4173/' -TimeoutSec 2).StatusCode -eq 200 } catch { $ready = $false }
    } until ($ready -or (Get-Date) -gt $deadline)
    if (-not $ready) { throw 'Vite preview did not start on 127.0.0.1:4173' }
  }
  npx tsx scripts/demo-video/record.ts
  if ($LASTEXITCODE -ne 0) { throw 'record.ts failed' }
  & (Join-Path $PSScriptRoot 'compose.ps1') -Dir $out -Narration $narration -Duration 140
  $video = Join-Path $out 'telegraph-lifeline-demo.mp4'
  $duration = [double](ffprobe -v error -show_entries format=duration -of csv=p=0 $video)
  if ([Math]::Abs($duration - 140) -gt 0.01) { throw "Expected 140 seconds, got $duration" }
  Write-Host "Demo ready: $video"
} finally {
  if ($startedPreview -and $preview) { Stop-Process -Id $preview.Id -ErrorAction SilentlyContinue }
  Pop-Location
}