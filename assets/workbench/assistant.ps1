param(
    [ValidateSet('preflight','start','plan','status','state','check','claim','balance','connect','resume','run')]
    [string]$Action = 'preflight',
    [string]$Ids = '',
    [switch]$Approved,
    [ValidateRange(1,65535)][int]$Port
)
# A single path works even when the assistant's current directory is elsewhere.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$root = $PSScriptRoot
$node = Join-Path $root 'vendor\node\win-x64\node.exe'
$launch = Join-Path $root 'start-windows.ps1'
$extra = @()
$cliPort = @()
if ($PSBoundParameters.ContainsKey('Port')) {
    $extra = @('-Port', "$Port")
    $cliPort = @("--port=$Port")
}
if ($Action -eq 'preflight') {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $launch -Check
    exit $LASTEXITCODE
}
if ($Action -eq 'start') {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $launch -NoOpen @extra
    exit $LASTEXITCODE
}
$Action = $Action.ToLowerInvariant()
$names = @()
if ($Ids) {
    $names = @($Ids.Split(',') | ForEach-Object { $_.Trim().ToLowerInvariant() })
    foreach ($id in $names) { if ($id -notmatch '^[a-z][a-z0-9_-]*$') { throw 'Invalid platform ID.' } }
}
$daily = Join-Path $root 'panel\daily.mjs'
$cli = Join-Path $root 'panel\cli.mjs'
if ($Action -in @('status','plan')) {
    & $node $daily $Action
} elseif ($Action -eq 'state') {
    & $node $cli state @cliPort
} else {
    if (-not $Approved) { throw 'Confirm the selected action and platforms before using -Approved.' }
    if ($Action -eq 'resume') {
        if ($names.Count) { throw 'Resume only uses the pending login selection.' }
        & $node $cli resume --approved @cliPort
    } else {
        if (-not $names.Count) { throw 'Specify -Ids with explicitly approved platform IDs.' }
        $plan = & $node $daily plan ('--ids=' + ($names -join ','))
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        if ($Action -eq 'run') {
            & $node $daily run ('--ids=' + ($names -join ',')) --approved @cliPort
        } else {
            & $node $cli $Action @names --approved @cliPort
        }
    }
}
exit $LASTEXITCODE
