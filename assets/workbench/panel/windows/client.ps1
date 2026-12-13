param(
    [Parameter(Mandatory = $true)][ValidateSet('workbuddy','lobsterai')][string]$Client,
    [Parameter(Mandatory = $true)][ValidateSet('check','claim','probe','detect')][string]$Mode
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'reward.ps1')
$clientProfile = Get-CreditProfile $Client
$attempted = $false
$verifiedPaths = @{}

function Write-Result([string]$Status, $Amount = $null, [string]$Reason = '', [bool]$Restarted = $false) {
    # Keep the old response field for callers. Never restart a running client.
    @{ status = $Status; amount = $Amount; reason = $Reason; restarted = $Restarted } | ConvertTo-Json -Compress
}

function Get-InstallationPaths($clientProfile) {
    foreach ($name in $clientProfile.Names) {
        foreach ($dir in @($env:LOCALAPPDATA, $env:ProgramFiles, [Environment]::GetEnvironmentVariable('ProgramFiles(x86)'))) {
            if (-not $dir) { continue }
            foreach ($folder in @($name, "Programs\$name", "Tencent\$name", "NetEase\$name", "Youdao\$name")) {
                Join-Path (Join-Path $dir $folder) ($name + '.exe')
            }
        }
        foreach ($hive in @('HKCU','HKLM')) {
            $key = '{0}:\Software\Microsoft\Windows\CurrentVersion\App Paths\{1}.exe' -f $hive, $name
            try {
                $entry = Get-Item -LiteralPath $key -ErrorAction Stop
                $entry.GetValue('')
            } catch { }
        }
    }
    foreach ($key in @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\Wow6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )) {
        Get-ItemProperty -Path $key -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -match $clientProfile.Display } |
            ForEach-Object {
                $location = $_.InstallLocation
                $iconPath = ($_.DisplayIcon -replace ',\s*-?[0-9]+\s*$','').Trim().Trim('"')
                if ($iconPath -and [IO.Path]::IsPathRooted($iconPath) -and
                    [IO.Path]::GetFileName($iconPath) -in ($clientProfile.Names | ForEach-Object { "$_.exe" })) {
                    if (-not $location) { $location = [IO.Path]::GetDirectoryName($iconPath) }
                } else {
                    $iconPath = ''
                }
                if ($location -and $clientProfile.Renderer -and $_.DisplayVersion -match '^[0-9]+(?:\.[0-9]+){1,3}$') {
                    Join-Path $location "versions\$($_.DisplayVersion)\$($clientProfile.Renderer)"
                }
                if ($iconPath) { $iconPath }
                if ($location) {
                    foreach ($name in $clientProfile.Names) { Join-Path $location ($name + '.exe') }
                }
            }
    }
}

function Get-RunningApplications($clientProfile) {
    $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
    Get-Process -Name $clientProfile.Names -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.SessionId -eq $session }
}

function Test-ClientPublisher([string]$Path, $clientProfile) {
    if (-not $verifiedPaths.ContainsKey($Path)) {
        $signature = Get-AuthenticodeSignature -LiteralPath $Path
        $verifiedPaths[$Path] = $signature.Status -eq 'Valid' -and
            $signature.SignerCertificate.Subject -match $clientProfile.Publisher
    }
    return $verifiedPaths[$Path]
}

function Find-Application($clientProfile) {
    $running = @(Get-RunningApplications $clientProfile)
    $names = @($clientProfile.Names | ForEach-Object { $_ + '.exe' })
    $paths = @($running.Path) + @(Get-InstallationPaths $clientProfile)
    if ($clientProfile.Renderer) {
        # The versioned executable accepts Chromium switches. Its launcher can start a different process.
        $paths = @($paths | Where-Object { $_ -and [IO.Path]::GetFileName($_) -eq $clientProfile.Renderer }) +
            @($paths | Where-Object { $_ -and [IO.Path]::GetFileName($_) -ne $clientProfile.Renderer })
    }
    $unverified = $false
    foreach ($path in ($paths | Where-Object { $_ } | Select-Object -Unique)) {
        $candidate = "$path".Trim().Trim('"')
        if (-not [IO.Path]::IsPathRooted($candidate) -or
            [IO.Path]::GetFileName($candidate) -notin $names -or
            -not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        if (-not (Test-ClientPublisher $candidate $clientProfile)) {
            $unverified = $true
            continue
        }
        return @{ Path = $candidate; Active = @($running | Where-Object { $_.Path -eq $candidate -or
            ($clientProfile.Renderer -and (Test-ClientPublisher $_.Path $clientProfile)) }) }
    }
    return @{ Reason = if ($unverified) { 'publisher' } else { 'not_installed' } }
}

function Get-ClientWindow([string]$Path, $clientProfile) {
    $processes = @(Get-RunningApplications $clientProfile |
        Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } |
        Sort-Object @{ Expression = { if ($_.Path -eq $Path) { 0 } else { 1 } } }, StartTime)
    foreach ($process in $processes) {
        if ($process.Path -ne $Path -and
            (-not $clientProfile.Renderer -or -not (Test-ClientPublisher $process.Path $clientProfile))) { continue }
        try {
            $handle = $process.MainWindowHandle
            $element = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
            if ($element.Current.ProcessId -eq $process.Id) {
                return @{ Element = $element; Handle = $handle; Pid = $process.Id }
            }
        } catch { }
    }
    return $null
}

function Read-ClientTree($Root, [int]$ProcessId) {
    $walker = if ($Client -eq 'workbuddy') {
        [System.Windows.Automation.TreeWalker]::RawViewWalker
    } else {
        [System.Windows.Automation.TreeWalker]::ControlViewWalker
    }
    $queue = New-Object 'System.Collections.Generic.List[object]'
    $rows = New-Object 'System.Collections.Generic.List[object]'
    $queue.Add(@{ Element = $Root; Parent = -1 })
    $limit = [DateTime]::UtcNow.AddSeconds(3)
    for ($offset = 0; $offset -lt $queue.Count -and $offset -lt 1000 -and [DateTime]::UtcNow -lt $limit; $offset++) {
        $entry = $queue[$offset]
        $element = $entry.Element
        try {
            $current = $element.Current
            if ($current.ProcessId -ne $ProcessId) { continue }
            $type = $current.ControlType.ProgrammaticName.Split('.')[-1]
            $name = Get-RewardLabel $current $type $clientProfile
            $index = $rows.Count
            $rows.Add([pscustomobject]@{
                Index=$index; Parent=$entry.Parent; Type=$type; Name=$name
                Enabled=$current.IsEnabled -and -not $current.IsOffscreen; Element=$element
            })
            $child = $walker.GetFirstChild($element)
            while ($child -and $queue.Count -lt 1000 -and [DateTime]::UtcNow -lt $limit) {
                $queue.Add(@{ Element=$child; Parent=$index })
                $child = $walker.GetNextSibling($child)
            }
        } catch [System.Windows.Automation.ElementNotAvailableException] { }
    }
    return ,$rows
}

function Invoke-ClientControl($Row, [int]$ProcessId, [switch]$Navigation) {
    $current = $Row.Element.Current
    $type = $current.ControlType.ProgrammaticName.Split('.')[-1]
    if ($current.ProcessId -ne $ProcessId -or -not $current.IsEnabled -or $current.IsOffscreen -or
        $type -ne $Row.Type -or (Get-RewardLabel $current $type $clientProfile) -ne $Row.Name) { return $false }
    $pattern = $null
    if ($Row.Element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
        $pattern.Invoke()
        return $true
    }
    if ($Navigation -and $Client -eq 'workbuddy' -and $Row.Name -eq '头像菜单' -and
        $Row.Element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) {
        if ($pattern.Current.ExpandCollapseState -eq [System.Windows.Automation.ExpandCollapseState]::Collapsed) {
            $pattern.Expand()
        }
        return $true
    }
    return $false
}

function Invoke-RawControl($Row, [int]$ProcessId) {
    # 关推广弹窗这类辅助点击：不走 Get-RewardLabel 的名称白名单，但仍校验进程、可见和可用状态。
    try {
        $current = $Row.Element.Current
        if ($current.ProcessId -ne $ProcessId -or -not $current.IsEnabled -or $current.IsOffscreen) { return $false }
        $pattern = $null
        if ($Row.Element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
            $pattern.Invoke()
            return $true
        }
    } catch { }
    return $false
}

function Start-ClientApplication([string]$Path, $clientProfile) {
    # Electron 默认不暴露网页内容，必须带 Chromium 无障碍开关启动，否则整棵树只有 Chrome Legacy Window。
    $accessible = $clientProfile.Accessibility -or
        ($clientProfile.Renderer -and [IO.Path]::GetFileName($Path) -eq $clientProfile.Renderer)
    if ($accessible) {
        Start-Process -FilePath $Path -ArgumentList '--force-renderer-accessibility','--enable-features=UiaProvider'
    } else {
        Start-Process -FilePath $Path
    }
}

try {
    if (-not [Environment]::UserInteractive -or [Diagnostics.Process]::GetCurrentProcess().SessionId -eq 0) {
        Write-Result 'permission' $null 'session'
        exit
    }
    if ($Mode -eq 'probe') {
        Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
        if ([System.Windows.Automation.AutomationElement]::RootElement) {
            Write-Result 'available'
        } else {
            Write-Result 'permission' $null 'session'
        }
        exit
    }
    Import-Module -Name (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1')
    $installed = Find-Application $clientProfile
    if (-not $installed.Path) {
        Write-Result 'unavailable' $null $installed.Reason
        exit
    }
    if ($Mode -eq 'detect') { Write-Result 'available'; exit }

    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    Add-Type -Namespace LocalCredit -Name Window -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool ShowWindowAsync(System.IntPtr hwnd, int command);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsIconic(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetForegroundWindow(System.IntPtr hwnd);
'@
    $coldStart = $installed.Active.Count -eq 0
    if ($coldStart) { Start-ClientApplication $installed.Path $clientProfile }
    # 冷启动要多等：Chromium 首次渲染完成后才出现礼包控件。
    $deadline = [DateTime]::UtcNow.AddSeconds($(if ($coldStart) { 55 } else { 26 }))
    $opened = @()
    $oldToast = $false
    $window = $null
    $hasDocument = $false
    $relaunched = $false
    do {
        $active = Get-ClientWindow $installed.Path $clientProfile
        if (-not $active -and -not $window -and $installed.Active.Count -gt 0) {
            # A running Electron app can have only a tray icon. The signed app's single-instance handler restores it.
            Start-ClientApplication $installed.Path $clientProfile
            $installed.Active = @()
        }
        if ($active) {
            if (-not $window -or $window.Handle -ne $active.Handle) {
                if ([LocalCredit.Window]::IsIconic($active.Handle)) {
                    $null = [LocalCredit.Window]::ShowWindowAsync($active.Handle, 9)
                }
                $null = [LocalCredit.Window]::SetForegroundWindow($active.Handle)
                $window = $active
            }
            $rows = Read-ClientTree $window.Element $window.Pid
            $hasDocument = $rows.Type -contains 'Document'
            # A slow first render can hide Document. Wait without terminating a live client.
            if ($clientProfile.DismissPromo) {
                # 新用户推广弹窗会挡住页面中部；关闭它再找礼包，避免干扰读取。
                foreach ($promo in @($rows | Where-Object { $_.Type -in @('Window','Pane') -and $_.Name -match $clientProfile.DismissPromo })) {
                    $closer = @($rows | Where-Object {
                        $_.Type -eq 'Button' -and $_.Name -eq '关闭' -and $_.Enabled -and (Test-Within $rows $_.Index $promo.Index)
                    }) | Select-Object -First 1
                    if ($closer -and (Invoke-RawControl $closer $window.Pid)) { Start-Sleep -Milliseconds 600 }
                }
            }
            $next = Get-RewardDecision $rows $clientProfile $opened $attempted $oldToast
            if ($env:CREDIT_CLIENT_TRACE) {
                # 只写 stderr，stdout 必须保持为单行 JSON。
                [Console]::Error.WriteLine(("TRACE doc={0} rows={1} next={2} opened={3} labels={4} rows-detail={5}" -f $hasDocument, $rows.Count,
                    $next.Status, ($opened -join ','), (($rows | Where-Object { $_.Name } | Select-Object -First 14 -ExpandProperty Name) -join ' | '),
                    (($rows | Where-Object { $_.Name -like '每日*' } | ForEach-Object { "$($_.Type):$($_.Name):$($_.Enabled)" }) -join ' | ')))
            }
            if ($next.Status -eq 'ready') {
                if ($Mode -eq 'check') { Write-Result 'ready' $null '' $relaunched; exit }
                $oldToast = $next.OldToast
                $attempted = $true
                if (-not (Invoke-ClientControl $rows[$next.Index] $window.Pid)) {
                    $attempted = $false
                    Write-Result 'unknown' $null 'client_control' $relaunched
                    exit
                }
            } elseif ($next.Status -eq 'navigate') {
                if (-not (Invoke-ClientControl $rows[$next.Index] $window.Pid -Navigation) -and $Client -eq 'workbuddy') {
                    Write-Result 'unknown' $null 'client_control' $relaunched
                    exit
                }
                $opened += $next.Label
            } elseif ($next.Status -ne 'wait') {
                Write-Result $next.Status $next.Amount '' $relaunched
                exit
            }
        }
        Start-Sleep -Milliseconds 320
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($attempted) {
        Write-Result 'unconfirmed' $null '' $relaunched
    } elseif (-not $window) {
        Write-Result 'unknown' $null 'client_window' $relaunched
    } elseif (-not $hasDocument) {
        if ($Client -eq 'workbuddy') { Write-Result 'unknown' $null 'workbuddy_accessibility' $relaunched }
        else { Write-Result 'unknown' $null 'client_accessibility' $relaunched }
    } else {
        Write-Result 'unknown' $null '' $relaunched
    }
} catch [UnauthorizedAccessException] {
    if ($attempted) { Write-Result 'unconfirmed' } else { Write-Result 'permission' }
} catch {
    if ($attempted) { Write-Result 'unconfirmed' } else { Write-Result 'unknown' }
}
