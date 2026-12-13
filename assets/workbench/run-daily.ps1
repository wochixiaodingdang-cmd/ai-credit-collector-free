param(
    [ValidateRange(1,65535)][int]$Port = 4373
)
# Daily entry point for the Windows scheduled task.
# Starts (or reuses) the local workbench, then runs the approved daily batch.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$root = $PSScriptRoot
$node = Join-Path $root 'vendor\node\win-x64\node.exe'
$data = if ($env:CREDIT_DATA_DIR) { $env:CREDIT_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'AI Credit Collector' }
New-Item -ItemType Directory -Force -Path $data | Out-Null
$log = Join-Path $data 'scheduled.log'

function Write-Log([string]$Text) {
    $line = ('[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text)
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
    Write-Host $line
}

try {
    Write-Log 'scheduled run: preparing workbench and Ego Lite'
    $extra = @()
    if ($PSBoundParameters.ContainsKey('Port')) { $extra = @('-Port', "$Port") }
    $address = & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'start-windows.ps1') -NoOpen @extra
    $startCode = $LASTEXITCODE
    $url = @($address) | Select-Object -Last 1
    if ($startCode -ne 0 -or $url -notmatch '^http://127\.0\.0\.1:(\d{1,5})/$') {
        throw ('Launch failed or address missing. Check port and version. Exit ' + $startCode)
    }
    $actual = [int]$Matches[1]
    if ($PSBoundParameters.ContainsKey('Port') -and $actual -ne $Port) { throw 'Unexpected port.' }
    $Port = $actual
    Write-Log ('workbench: ' + $url)
    Write-Log 'scheduled run: checking today rewards'
    $output = & $node (Join-Path $root 'panel\daily.mjs') scheduled ('--port=' + $Port) 2>&1
    $code = $LASTEXITCODE
    foreach ($line in @($output)) { Write-Log ([string]$line) }
    if ($code -eq 0) {
        $report = (@($output) | Select-Object -Last 1) | ConvertFrom-Json
        if ($report.status) { Write-Log ('scheduled run skipped: ' + $report.status) }
        elseif ($report.results) {
            $verified = @($report.results | Where-Object { $_.status -in @('claimed','already','automatic') }).Count
            Write-Log ('verified: ' + $verified + '/' + @($report.results).Count)
        } else { throw 'Daily runner returned no report.' }
    }
    Write-Log ('scheduled run finished, exit code ' + $code)
    exit $code
} catch {
    Write-Log ('scheduled run failed: ' + $_.Exception.Message)
    exit 1
}