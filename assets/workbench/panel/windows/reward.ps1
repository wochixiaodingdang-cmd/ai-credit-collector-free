# Shared by the Windows UI Automation runner and the fixture tests.
function Get-CreditProfile([string]$Client) {
    switch ($Client) {
        'workbuddy' {
            @{ Names = @('WorkBuddy','WorkBuddy-app'); Display = '^(?:Tencent\s*)?WorkBuddy(?:-app)?(?:\s+[\d.]+)?$'
                Renderer = 'WorkBuddy-app.exe'
                Publisher = '(?i)Tencent|腾讯'; Heading = 'Buddy加油站'
                Navigation = @('Buddy加油站'); Account = @('头像菜单','账号菜单','账户菜单','用户头像','个人中心')
                Claim = '^(?:立即领取|领取今日礼包)$'; Context = '今日礼包|每日可领|今日已领取|明天再来'
                Receipt = '^(?:今日已领取|今天已领取|今天已领取过了|已领取今日礼包|明天再来领取)$' }
        }
        'lobsterai' {
            @{ Names = @('LobsterAI'); Display = '^(?:网易有道龙虾|有道龙虾|LobsterAI)(?:\s+[\d.]+)?$'
                Publisher = '(?i)NetEase|Youdao|网易|有道'; Heading = '每日积分礼'
                # 顶栏也有一个同名「每日积分礼」胶囊，点它进不去礼包页；统一从「我的」进侧栏。
                Navigation = @(); Account = @('我的')
                Claim = '^(?:立即领取|领取今日积分|免费领取|领取礼包|领取积分)$'; Context = '每日积分礼'
                Receipt = '^(?:今日已领取|今天已领取|已领取|明天再来)$'
                # 2026.12.9 实测：Chromium 未开无障碍时整棵树只有一个 Chrome Legacy Window。
                Accessibility = $true
                # 进入「我的」后，礼包是侧栏里的一整行按钮，名字形如「每日积分礼 立即领取」/「每日积分礼 今日已领」。
                RewardRow = '每日积分礼'
                # 首次进入会弹「限时 ¥0.01 解锁 1000 积分」，盖住中部但不影响侧栏；先关掉更稳。
                DismissPromo = '0\.01|限时.*解锁' }
        }
    }
}

function Get-RewardLabel($Current, [string]$Type, $clientProfile) {
    if ($Current.IsOffscreen -or $Type -notin @('Button','MenuItem','Text','Pane','Group','Image','StatusBar','Hyperlink','HeaderItem','TabItem','StatusBar')) {
        return ''
    }
    $label = $Current.Name -replace '\s',''
    if ($clientProfile.Renderer -and $Type -eq 'Button' -and
        ($Current.ClassName -split '\s+') -contains 'user-menu-trigger--workbuddy') {
        return '头像菜单'
    }
    if ($label.Length -le 95 -and $label -match 'Buddy|积分|礼包|领取|每日可领|付费|购买|订阅|支付|开通|会员|试用|验证|登录|头像|账户|账号|^我的$|个人中心|明天再来|到账|奖励') {
        return $label
    }
    return ''
}

function Test-Within($Rows, [int]$Node, [int]$Parent) {
    while ($Node -ge 0) {
        if ($Node -eq $Parent) { return $true }
        $Node = $Rows[$Node].Parent
    }
    return $false
}

function Get-StationContext($Rows, $Candidate, $clientProfile) {
    $parent = $Candidate.Parent
    for ($depth = 0; $parent -ge 0 -and $depth -lt 5; $depth++) {
        $root = $Rows[$parent]
        if ($root.Type -in @('Window','Document')) { break }
        $scope = @($Rows | Where-Object { Test-Within $Rows $_.Index $parent })
        if ($scope.Count -le 150) {
            $title = @($scope | Where-Object {
                $_.Name -eq $clientProfile.Heading -and $_.Type -in @('Text','Pane','Group','Image','StatusBar') -and
                    ($_.Parent -lt 0 -or $Rows[$_.Parent].Type -notin @('Button','MenuItem'))
            })
            $copy = ($scope.Name -join ' ')
            if ($title.Count -gt 0 -and $copy -match $clientProfile.Context -and
                $copy -notmatch '付费领取|立即订阅|立即购买|确认支付|开通会员后领取|仅付费用户可领|试用后付费') {
                return $true
            }
        }
        $parent = $root.Parent
    }
    return $false
}

function Get-RewardAmount([string]$Label) {
    if ($Label -match '^(?:今日已领取|今天已领取|已领取|领取成功[，,：:]?获得)([1-9][0-9]{0,5})积分[。！!]?$') {
        return [int]$Matches[1]
    }
    return $null
}

function Get-RewardDecision($Rows, $clientProfile, [string[]]$Opened, [bool]$Pressed, [bool]$OldToast) {
    $labels = @($Rows | Where-Object { $_.Name })
    $toast = @($labels | Where-Object { $_.Name -match '^已领取[1-9][0-9]{0,5}积分[。！!]?$' })
    # 侧栏整行式礼包入口（网易有道龙虾）：行名同时带入口名和状态，回执是「奖励到账啦 +N积分」。
    if ($clientProfile.RewardRow) {
        $row = @($labels | Where-Object {
            $_.Type -eq 'Button' -and $_.Name -like ($clientProfile.RewardRow + '*') -and $_.Name -ne $clientProfile.RewardRow
        })
        $plus = @($labels | Where-Object { $_.Name -match '^\+[1-9][0-9]{0,5}积分$' })
        $arrived = @($labels | Where-Object { $_.Name -match '^(?:奖励到账啦|领取成功[。！!]?)$' })
        $amount = if ($plus.Count -eq 1) { [int]($plus[0].Name.TrimStart('+').Replace('积分', '')) } else { $null }
        if ($row.Count -eq 1) {
            $text = $row[0].Name
            if ($text -match '今日已领|已领取|明天再来') {
                return @{ Status = $(if ($Pressed) { 'claimed' } else { 'already' }); Amount = $amount }
            }
            if (($text -replace '\s','') -match '^每日积分礼(?:立即领取|领取今日积分|免费领取|领取礼包|领取积分)$') {
                if ($Pressed) {
                    if ($arrived.Count -gt 0) { return @{ Status = 'claimed'; Amount = $amount } }
                    return @{ Status = 'wait' }
                }
                if ($row[0].Enabled) { return @{ Status = 'ready'; Index = $row[0].Index } }
                return @{ Status = 'wait' }
            }
        }
        if ($Pressed -and $arrived.Count -gt 0) { return @{ Status = 'claimed'; Amount = $amount } }
    }
    $receipts = @($labels | Where-Object {
        ($_.Name -match $clientProfile.Receipt -or $_.Name -match '^今日已领取[1-9][0-9]{0,5}积分[。！!]?$') -and
            (Get-StationContext $Rows $_ $clientProfile)
    })
    if ($receipts.Count -gt 0 -or ($Pressed -and -not $OldToast -and $toast.Count -eq 1)) {
        $status = if ($Pressed) { 'claimed' } else { 'already' }
        $message = if ($receipts.Count -gt 0) { $receipts[0].Name } else { $toast[0].Name }
        return @{ Status = $status; Amount = (Get-RewardAmount $message) }
    }
    if ($labels.Name -match '^(?:请完成安全验证|请完成验证|滑动验证|账号存在风险|请完成实名认证)$') {
        return @{ Status = 'verify' }
    }
    if ($Pressed) { return @{ Status = 'wait' } }
    if ($labels.Name -match '^(?:请先登录|登录已过期|会话已失效|登录后即可领取每日积分奖励)$') {
        return @{ Status = 'login' }
    }
    $controls = @($labels | Where-Object { $_.Type -in @('Button','MenuItem') -and $_.Enabled })
    $claims = @($controls | Where-Object {
        $_.Name -match $clientProfile.Claim -and (Get-StationContext $Rows $_ $clientProfile)
    })
    if ($claims.Count -eq 1) {
        return @{ Status = 'ready'; Index = $claims[0].Index; OldToast = ($toast.Count -gt 0) }
    }
    foreach ($label in ($clientProfile.Navigation + $clientProfile.Account)) {
        if ($Opened -contains $label) { continue }
        # 导航项在客户端里常带副标题（如「Buddy加油站 去邀约 最高得 650 积分/人」），
        # 只对 Navigation 放开前缀匹配，且仍要求唯一命中。
        $isNavigation = $clientProfile.Navigation -contains $label
        $entries = @($labels | Where-Object {
            ($_.Name -eq $label -or ($isNavigation -and $_.Name -like ($label + '*'))) -and
                $_.Enabled -and $_.Type -in @('Button','MenuItem','Hyperlink','TabItem')
        })
        if ($entries.Count -eq 1) {
            return @{ Status = 'navigate'; Index = $entries[0].Index; Label = $label }
        }
    }
    return @{ Status = 'wait' }
}

