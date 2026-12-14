param(
    [ValidateRange(1,65535)][int]$Port = 4373,
    [switch]$Check,
    [switch]$NoOpen,
    [switch]$PrepareDaily
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1') -ErrorAction Stop
$root = $PSScriptRoot
$manifest = Get-Content -Raw -LiteralPath (Join-Path $root 'vendor\node\manifest.json') | ConvertFrom-Json
$nodeInfo = $manifest.targets.'win-x64'
$node = Join-Path $root 'vendor\node\win-x64\node.exe'
if (-not [Environment]::Is64BitOperatingSystem -or -not (Test-Path -LiteralPath $node -PathType Leaf)) {
    throw 'Use the complete workbench package on 64-bit Windows.'
}
if ((Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash -ne $nodeInfo.sha256) {
    throw 'The bundled Node.js file does not match the package checksum.'
}
if ((& $node --version) -ne ('v' + $manifest.version)) { throw 'The bundled Node.js executable cannot run on this system.' }
$originalPath = $env:Path

function Find-Ego {
    # An installer may update PATH after the parent AI or terminal process started.
    $ErrorActionPreference = 'Continue'
    $paths = @($originalPath, [Environment]::GetEnvironmentVariable('Path','User'),
        [Environment]::GetEnvironmentVariable('Path','Machine'))
    if ($env:USERPROFILE) { $paths += Join-Path $env:USERPROFILE '.local\bin' }
    if ($env:LOCALAPPDATA) {
        foreach ($folder in @('ego lite','ego(lite)','EgoLite','egolite','Programs\EgoLite','Programs\ego lite','Programs\egolite')) {
            $paths += Join-Path $env:LOCALAPPDATA $folder
            $paths += Join-Path (Join-Path $env:LOCALAPPDATA $folder) 'bin'
        }
    }
    $env:Path = (($paths -join ';') -split ';' | Where-Object { $_ } |
        ForEach-Object { [Environment]::ExpandEnvironmentVariables($_) } | Select-Object -Unique) -join ';'
    $candidates = @($env:EGO_BROWSER_BIN)
    foreach ($name in @('ego-browser.exe','ego-browser.cmd','ego-browser.bat')) {
        $command = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($command) { $candidates += $command.Source }
    }
    foreach ($candidate in $candidates) {
        if (-not $candidate -or $candidate.StartsWith($root + '\',[StringComparison]::OrdinalIgnoreCase)) { continue }
        try {
            $version = & $candidate --version 2>&1
            if ($LASTEXITCODE -eq 0 -and ($version -join ' ') -match 'ego-browser\s+\d+\.\d+') {
                return $candidate
            }
        } catch { }
    }
    return $null
}

function Get-DesktopCheck([string]$Client, [string]$Mode) {
    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $helper = Join-Path $root 'panel\windows\client.ps1'
    try {
        $output = & $powershell -NoLogo -NoProfile -NonInteractive -MTA -ExecutionPolicy Bypass -File $helper -Client $Client -Mode $Mode 2>$null
        if ($LASTEXITCODE -eq 0 -and $output) {
            $result = ($output -join "`n") | ConvertFrom-Json
            return [ordered]@{ status = $result.status; reason = $result.reason }
        }
    } catch {
        # Report an unavailable helper without including the user environment or an exception path.
    }
    return [ordered]@{ status = 'unknown'; reason = 'helper_unavailable' }
}

$ego = Find-Ego
if ($Check) {
    $desktop = Get-DesktopCheck 'workbuddy' 'probe'
    $clients = [ordered]@{}
    foreach ($client in @('workbuddy','lobsterai')) {
        $clients[$client] = if ($desktop.status -eq 'available') {
            Get-DesktopCheck $client 'detect'
        } else {
            [ordered]@{ status = 'not_checked'; reason = 'desktop_unavailable' }
        }
    }
    [ordered]@{
        node = $manifest.version
        architecture = 'win-x64'
        egoAvailable = [bool]$ego
        desktop = $desktop
        clients = $clients
    } | ConvertTo-Json -Depth 4 -Compress
    exit
}
if ($PrepareDaily -and -not $ego) { throw '未检测到 Ego Lite，请先手动打开工作台完成安装。' }
if (-not $ego) {
    $config = Get-Content -Raw -LiteralPath (Join-Path $root 'bootstrap\ego.json') | ConvertFrom-Json
    $installer = Join-Path ([IO.Path]::GetTempPath()) ('egolite-' + [Guid]::NewGuid() + '.exe')
    try {
        Write-Host 'Downloading Ego Lite from its official site. Complete any installer prompts.'
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -UseBasicParsing -Uri $config.windowsX64 -OutFile $installer
        $signed = Get-AuthenticodeSignature -LiteralPath $installer
        if ($signed.Status -ne 'Valid' -or $signed.SignerCertificate.Subject -notmatch $config.windowsPublisher) {
            throw 'Unable to verify the official Ego Lite Windows installer publisher.'
        }
        $process = Start-Process -FilePath $installer -Wait -PassThru
        if ($process.ExitCode -ne 0) { throw ('Ego Lite installer exited with code ' + $process.ExitCode + '.') }
    } finally {
        Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue
    }
    for ($tries = 0; $tries -lt 20 -and -not $ego; $tries++) {
        Start-Sleep -Milliseconds 750
        $ego = Find-Ego
    }
}
if (-not $ego) { throw 'Open Ego Lite, finish its first-run setup, then run this launcher again.' }

$env:EGO_BROWSER_BIN = $ego
if (-not $env:CREDIT_DATA_DIR) {
    $env:CREDIT_DATA_DIR = Join-Path $env:LOCALAPPDATA 'AI Credit Collector'
}
if ($PrepareDaily) { return }
$launch = Join-Path $root 'bootstrap\launch.mjs'
if ($PSBoundParameters.ContainsKey('Port')) { $address = & $node $launch "$Port" }
else { $address = & $node $launch }
if ($LASTEXITCODE -ne 0 -or -not $address) { throw 'The AI credit workbench did not start.' }
if (-not $NoOpen) { Start-Process $address }
Write-Output $address

