param(
    [string]$Time = '09:30',
    [ValidateRange(1,65535)][int]$Port = 4373,
    [string]$Name = 'AI Credit Collector Daily',
    [switch]$Uninstall
)
# Registers a daily Windows scheduled task that runs run-daily.ps1 in the
# current user's interactive session (UI Automation needs an unlocked desktop).
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

if ($Uninstall) {
    $existing = Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
    if ($existing) {
        Unregister-ScheduledTask -TaskName $Name -Confirm:$false
        Write-Output ('Removed scheduled task: ' + $Name)
    } else {
        Write-Output ('No scheduled task named ' + $Name)
    }
    exit 0
}

if ($Time -notmatch '^([01]\d|2[0-3]):([0-5]\d)$') { throw 'Time must look like 09:30.' }
$script = Join-Path $root 'run-daily.ps1'
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw 'run-daily.ps1 is missing from the workbench folder.' }

$portOption = if ($PSBoundParameters.ContainsKey('Port')) { ' -Port ' + $Port } else { '' }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ('-NoLogo -NoProfile -ExecutionPolicy Bypass -File "' + $script + '"' + $portOption) `
    -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description 'Daily free AI credit check and claim via ai-credit-collector.' -Force | Out-Null

$task = Get-ScheduledTask -TaskName $Name
Write-Output ('Registered: ' + $task.TaskName + ' every day at ' + $Time + ', runs in the logged-on desktop session as ' + $env:USERNAME + '.')
$data = if ($env:CREDIT_DATA_DIR) { $env:CREDIT_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'AI Credit Collector' }
Write-Output ('Log: ' + (Join-Path $data 'scheduled.log'))
Write-Output ('Remove it later with: powershell -File install-schedule.ps1 -Uninstall')