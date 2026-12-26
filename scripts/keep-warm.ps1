param(
  [int]$IntervalSeconds = 180,
  [switch]$Once
)

$scriptPath = Join-Path $PSScriptRoot "keep-warm.mjs"
$nodeArgs = @($scriptPath, "--interval=$IntervalSeconds")
if ($Once) {
  $nodeArgs += "--once"
}

Write-Host "Starting HT Parking Keep-Warm..." -ForegroundColor Green
& node @nodeArgs
