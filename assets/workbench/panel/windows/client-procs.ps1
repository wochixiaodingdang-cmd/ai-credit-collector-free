param(
    [Parameter(Mandatory = $true)][string[]]$Names,
    [switch]$Close
)
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

# -File 传参时 "A,B" 会作为单个字符串到达，这里按逗号拆成进程名数组。
$Names = @($Names | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId

$before = @(Get-Process -Name $Names -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session })
$closed = $false
if ($Close -and $before.Count -gt 0) {
    foreach ($process in $before) {
        try { $null = $process.CloseMainWindow() } catch { }
    }
    # 先给主窗口时间自行退出：Electron 被强制结束得太早会触发自身的重启逻辑。
    for ($wait = 0; $wait -lt 8; $wait++) {
        Start-Sleep -Milliseconds 500
        $live = @(Get-Process -Name $Names -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session -and $_.MainWindowHandle -ne [IntPtr]::Zero })
        $all = @(Get-Process -Name $Names -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session })
        if ($all.Count -eq 0 -or $live.Count -eq 0) { break }
    }
    Start-Sleep -Milliseconds 800
    # Preserve tray processes and unsaved work. Never force-stop by name.
    $closed = $all.Count -eq 0
}
$left = @(Get-Process -Name $Names -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session }).Count
@{ count = $before.Count; closed = $closed; left = $left } | ConvertTo-Json -Compress
exit 0