param(
    [ValidateRange(1,65535)][int]$Port = 4373
)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
try { $Host.UI.RawUI.WindowTitle = 'AI 额度工作台 · 每日自动领取' } catch {}
$root = $PSScriptRoot
$node = Join-Path $root 'vendor\node\win-x64\node.exe'
$data = if ($env:CREDIT_DATA_DIR) { $env:CREDIT_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'AI Credit Collector' }
New-Item -ItemType Directory -Force -Path $data | Out-Null
$log = Join-Path $data 'scheduled.log'
$last = Join-Path $data '最近一次自动领取.txt'
$began = Get-Date

function Write-Log([string]$Text, [switch]$Quiet) {
    $line = ('[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text)
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
    if (!$Quiet) { Write-Host $line }
}

$labels = @{
    claimed='领取成功'; already='今日已领'; automatic='自动到账'; ready='待领取'
    login='需登录'; verify='需验证'; unknown='未确认'; unconfirmed='未确认到账，请先核对'
    busy='工作台忙'; unavailable='客户端不可用'; handoff='需返回工作台核对'
    paused='服务暂停'; 'runner-error'='执行异常'
}
$skips = @{
    'outside-approved-dates'='当前无有效定时授权，未执行领取。'
    'no-supported-platforms'='本机没有可运行的已授权平台。'
    'already-run'='今天已启动过领取任务，本次未重复执行。请在工作台核对今日结果。'
}
$code = 1
$summary = @()
try {
    Write-Log 'AI 额度工作台正在准备自动领取，完成后窗口会自动关闭。'
    & (Join-Path $root 'start-windows.ps1') -PrepareDaily
    Write-Log '正在核对今日授权和工作台状态…'
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $node
    $info.Arguments = '"' + (Join-Path $root 'panel\daily.mjs') + '" scheduled'
    if ($PSBoundParameters.ContainsKey('Port')) { $info.Arguments += ' --port=' + $Port }
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $info.StandardErrorEncoding = [Text.Encoding]::UTF8
    $info.EnvironmentVariables['CREDIT_DAILY_PROGRESS'] = '1'
    $process = [Diagnostics.Process]::Start($info)
    try {
        $errors = $process.StandardError.ReadToEndAsync()
        $json = $null
        while ($true) {
            $pending = $process.StandardOutput.ReadLineAsync()
            while (!$pending.Wait(30000)) {
                $seconds = [int]((Get-Date) - $began).TotalSeconds
                Write-Log ("仍在等待平台返回结果，已用时 {0} 秒。" -f $seconds)
            }
            $line = $pending.Result
            if ($null -eq $line) { break }
            if ($line.StartsWith('>> ')) { Write-Log $line.Substring(3) }
            elseif ($line) { $json = $line }
        }
        $process.WaitForExit()
        $code = $process.ExitCode
        if ($errors.Result) { Write-Log $errors.Result.Trim() -Quiet }
        if (!$json) {
            if ($errors.Result) { throw $errors.Result.Trim() }
            throw '未返回领取报告。'
        }
    } finally { $process.Dispose() }
    Write-Log $json -Quiet
    $report = $json | ConvertFrom-Json
    if ($report.status) {
        $summary = @($skips[$report.status])
        if (!$summary[0]) { $summary = @('本次已跳过，原因 ' + $report.status) }
    } elseif ($report.results) {
        $verified = @($report.results | Where-Object { $_.status -in @('claimed','already','automatic') }).Count
        $total = @($report.results).Count
        $summary = @("已确认到账或今日已领 $verified/$total，待核对 $($total - $verified) 家。")
        foreach ($row in $report.results) {
            $label = $labels[$row.status]
            if (!$label) { $label = '待核对' }
            $amount = ''
            if ($null -ne $row.amount -and $row.status -in @('claimed','already','automatic')) {
                $amount = '  +' + $row.amount + ' ' + $row.unit
            }
            $summary += ('  ' + $row.name + '  ' + $label + $amount)
        }
        Write-Log "verified: $verified/$total" -Quiet
    } else { throw '领取报告缺少平台结果。' }
} catch {
    $code = 1
    $summary = @('自动领取未完成，请在工作台核对。', $_.Exception.Message)
}
$summary = @('AI 额度工作台  ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) + $summary
$summary | Set-Content -LiteralPath $last -Encoding UTF8
foreach ($line in $summary) { Write-Log $line }
Write-Log "scheduled run finished, exit code $code" -Quiet
Write-Host "结果已保存到 $last"
Write-Host '窗口将在 10 秒后自动关闭。'
Start-Sleep -Seconds 10
exit $code
