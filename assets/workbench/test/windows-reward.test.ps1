$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../panel/windows/reward.ps1')

function Add-Row($Rows, [int]$Parent, [string]$Type, [string]$Name, [bool]$Enabled = $true) {
    $Rows.Add([pscustomobject]@{ Index=$Rows.Count; Parent=$Parent; Type=$Type; Name=$Name; Enabled=$Enabled })
}

function Assert-Equal($Value, $Expected, [string]$Message) {
    if ($Value -ne $Expected) { throw "$Message (expected $Expected, received $Value)" }
}

foreach ($id in @('workbuddy')) {
    $clientProfile = Get-CreditProfile $id
    $rows = New-Object 'System.Collections.Generic.List[object]'
    Add-Row $rows -1 'Window' ''
    Add-Row $rows 0 'Button' $clientProfile.Heading
    Add-Row $rows 1 'Text' $clientProfile.Heading
    Add-Row $rows 0 'Button' '立即领取'
    $decision = Get-RewardDecision $rows $clientProfile @() $false $false
    Assert-Equal $decision.Status 'navigate' "$id opens only the daily station"
    Assert-Equal $decision.Index 1 "$id uses the station entry"
    Assert-Equal (Get-RewardDecision $rows $clientProfile @($clientProfile.Heading) $false $false).Status 'wait' "$id ignores unrelated claim"

    Add-Row $rows 0 'Group' ''
    Add-Row $rows 4 'Text' $clientProfile.Heading
    Add-Row $rows 4 'Text' '今日礼包'
    Add-Row $rows 4 'Button' '立即领取'
    $decision = Get-RewardDecision $rows $clientProfile @($clientProfile.Heading) $false $false
    Assert-Equal $decision.Status 'ready' "$id identifies daily claim"
    Assert-Equal $decision.Index 7 "$id uses the claim within the daily station"

    Add-Row $rows 4 'Button' '立即领取'
    Assert-Equal (Get-RewardDecision $rows $clientProfile @($clientProfile.Heading) $false $false).Status 'wait' "$id refuses ambiguous actions"
    $rows.RemoveAt(8)
    Add-Row $rows 4 'Text' '付费领取'
    Assert-Equal (Get-RewardDecision $rows $clientProfile @($clientProfile.Heading) $false $false).Status 'wait' "$id refuses a paid flow"
    $rows.RemoveAt(8)
    Add-Row $rows 4 'Text' '请完成安全验证'
    Assert-Equal (Get-RewardDecision $rows $clientProfile @() $false $false).Status 'verify' "$id hands off verification"
    $rows.RemoveAt(8)

    Add-Row $rows 0 'Text' '已领取30积分'
    $decision = Get-RewardDecision $rows $clientProfile @($clientProfile.Heading) $false $false
    Assert-Equal $decision.Status 'ready' "$id ignores a pre-existing unscoped notification"
    Assert-Equal $decision.OldToast $true "$id detects stale notification"
    Assert-Equal (Get-RewardDecision $rows $clientProfile @() $true $true).Status 'wait' "$id requires fresh confirmation"
    $decision = Get-RewardDecision $rows $clientProfile @() $true $false
    Assert-Equal $decision.Status 'claimed' "$id accepts a new confirmation after the claim"
    Assert-Equal $decision.Amount 30 "$id parses the verified amount"
    $rows.RemoveAt(8)

    Add-Row $rows 4 'Button' '今日已领取20积分' $false
    $decision = Get-RewardDecision $rows $clientProfile @() $false $false
    Assert-Equal $decision.Status 'already' "$id accepts the official station receipt before pressing"
    Assert-Equal $decision.Amount 20 "$id extracts an explicit amount from the verified receipt"
}
$clientProfile = Get-CreditProfile 'workbuddy'
Assert-Equal ($clientProfile.Names -contains 'WorkBuddy-app') $true 'recognizes the installed WorkBuddy process'
$dailyText = Get-RewardLabel ([pscustomobject]@{ Name = '每日可领 '; IsOffscreen = $false }) 'Text' $clientProfile
Assert-Equal $dailyText '每日可领' 'preserves the banner context even when the amount is a separate element'
$avatar = @{ Name = ''; ClassName = 'user-menu-trigger user-menu-trigger--workbuddy'; IsOffscreen = $false }
Assert-Equal (Get-RewardLabel $avatar 'Button' $clientProfile) '头像菜单' 'recognizes the unnamed WorkBuddy avatar'
$avatar.IsOffscreen = $true
Assert-Equal (Get-RewardLabel $avatar 'Button' $clientProfile) '' 'ignores a hidden avatar'

# WorkBuddy 5.12.3: the title and daily copy are nested beside the claim button.
$rows = New-Object 'System.Collections.Generic.List[object]'
Add-Row $rows -1 'Window' ''
Add-Row $rows 0 'Document' ''
Add-Row $rows 1 'Group' ''
Add-Row $rows 2 'Group' ''
Add-Row $rows 3 'StatusBar' ''
Add-Row $rows 4 'Text' 'Buddy加油站'
Add-Row $rows 3 'Group' ''
Add-Row $rows 6 'Group' ''
Add-Row $rows 7 'Text' $dailyText
Add-Row $rows 6 'Button' '立即领取'
Add-Row $rows 1 'Button' '立即领取'
$decision = Get-RewardDecision $rows $clientProfile @() $false $false
Assert-Equal $decision.Status 'ready' 'recognizes the real banner layout'
Assert-Equal $decision.Index 9 'uses only the daily claim button inside the banner'
$rows[5].Name = ''
Assert-Equal (Get-RewardDecision $rows $clientProfile @() $false $false).Status 'wait' 'does not claim an unidentified banner'

# 网易有道龙虾 2026.12.9 实测布局：左下「我的」→ 侧栏整行按钮「每日积分礼 立即领取」。
$clientProfile = Get-CreditProfile 'lobsterai'
Assert-Equal $clientProfile.Accessibility $true 'LobsterAI must be launched with Chromium accessibility'
Assert-Equal (Get-RewardLabel ([pscustomobject]@{ Name = '奖励到账啦'; IsOffscreen = $false }) 'Text' $clientProfile) '奖励到账啦' 'keeps the LobsterAI arrival toast'
$rows = New-Object 'System.Collections.Generic.List[object]'
Add-Row $rows -1 'Window' ''
Add-Row $rows 0 'Document' ''
Add-Row $rows 1 'Button' '每日积分礼'
Assert-Equal (Get-RewardDecision $rows $clientProfile @() $false $false).Status 'wait' 'LobsterAI ignores the top-bar pill'
Add-Row $rows 1 'Button' '我的'
$decision = Get-RewardDecision $rows $clientProfile @() $false $false
Assert-Equal $decision.Status 'navigate' 'LobsterAI opens the account menu'
Assert-Equal $decision.Label '我的' 'LobsterAI uses 我的 as the entry'
$rows.Clear()
Add-Row $rows -1 'Window' ''
Add-Row $rows 0 'Document' ''
Add-Row $rows 1 'Button' '我的'
Add-Row $rows 1 'Button' '每日积分礼 立即领取'
Add-Row $rows 3 'Text' '每日积分礼'
Add-Row $rows 3 'Text' '立即领取'
$decision = Get-RewardDecision $rows $clientProfile @() $false $false
Assert-Equal $decision.Status 'ready' 'LobsterAI reads the sidebar reward row'
Assert-Equal $decision.Index 3 'LobsterAI claims the row itself, not the title'
$rows[3].Name = '每日积分礼 付费领取'
Assert-Equal (Get-RewardDecision $rows $clientProfile @('我的') $false $false).Status 'wait' 'ignores non-free offers'
$rows[3].Name = '每日积分礼 今日已领'
Add-Row $rows 1 'Text' '奖励到账啦'
Add-Row $rows 1 'Text' '+100积分'
Add-Row $rows 1 'Text' '有效期30天'
$decision = Get-RewardDecision $rows $clientProfile @('我的') $false $false
Assert-Equal $decision.Status 'already' 'LobsterAI accepts the claimed row before pressing'
Assert-Equal $decision.Amount 100 'LobsterAI reads the arrival amount'
$decision = Get-RewardDecision $rows $clientProfile @('我的') $true $false
Assert-Equal $decision.Status 'claimed' 'LobsterAI confirms the claim after pressing'
Assert-Equal $decision.Amount 100 'LobsterAI keeps the verified amount after pressing'

Write-Output 'Both Windows client reward fixtures passed, including the WorkBuddy 5.12.3 banner and the LobsterAI sidebar row.'
