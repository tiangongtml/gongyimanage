param(
    [switch]$Offline
)

$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$envFile = Join-Path $projectDir '.env'
$envTemplate = Join-Path $projectDir '.env.example'
$bridgeScript = Join-Path $projectDir 'camera-bridge\bridge.js'

function Get-DotEnvValue([string]$Content, [string]$Name, [string]$DefaultValue) {
    $match = [regex]::Match($Content, "(?m)^$([regex]::Escape($Name))=(.*)$")
    if (-not $match.Success -or [string]::IsNullOrWhiteSpace($match.Groups[2].Value)) {
        return $DefaultValue
    }
    return $match.Groups[2].Value.Trim()
}

Push-Location $projectDir
try {
    Write-Host '========================================'
    Write-Host ' MES intranet deployment'
    Write-Host '========================================'

    docker version | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker is not installed/running, or the current user cannot access it.'
    }

    docker compose version | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker Compose is unavailable. Please update Docker Desktop.'
    }

    if (-not (Test-Path -LiteralPath $envFile)) {
        $content = Get-Content -LiteralPath $envTemplate -Raw -Encoding UTF8
        $dbPassword = [Guid]::NewGuid().ToString('N')
        $jwtSecret = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
        $cameraToken = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
        $content = $content -replace '(?m)^MES_DB_PASSWORD=.*$', "MES_DB_PASSWORD=$dbPassword"
        $content = $content -replace '(?m)^MES_JWT_SECRET=.*$', "MES_JWT_SECRET=$jwtSecret"
        $content = $content -replace '(?m)^MES_CAMERA_BRIDGE_TOKEN=.*$', "MES_CAMERA_BRIDGE_TOKEN=$cameraToken"
        [IO.File]::WriteAllText($envFile, $content, [Text.UTF8Encoding]::new($false))
        Write-Host '[Config] Generated .env with random secrets.'
    }

    $envContent = Get-Content -LiteralPath $envFile -Raw -Encoding UTF8
    $qualityReportDir = Get-DotEnvValue $envContent 'MES_QUALITY_REPORT_DIR' 'C:\质检记录报告'
    if (-not [IO.Path]::IsPathRooted($qualityReportDir)) {
        throw 'MES_QUALITY_REPORT_DIR must be an absolute Windows path.'
    }
    if (-not (Test-Path -LiteralPath $qualityReportDir)) {
        New-Item -ItemType Directory -Path $qualityReportDir -Force | Out-Null
        Write-Host "[Reports] Created quality report directory: $qualityReportDir"
    }
    else {
        Write-Host "[Reports] Quality report directory: $qualityReportDir"
    }

    $cameraToken = Get-DotEnvValue $envContent 'MES_CAMERA_BRIDGE_TOKEN' ''
    if ([string]::IsNullOrWhiteSpace($cameraToken) -or $cameraToken.Length -lt 32) {
        $cameraToken = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
        if ($envContent -match '(?m)^MES_CAMERA_BRIDGE_TOKEN=.*$') {
            $envContent = $envContent -replace '(?m)^MES_CAMERA_BRIDGE_TOKEN=.*$', "MES_CAMERA_BRIDGE_TOKEN=$cameraToken"
        }
        else {
            $envContent = $envContent.TrimEnd() + "`r`nMES_CAMERA_BRIDGE_TOKEN=$cameraToken`r`n"
        }
        [IO.File]::WriteAllText($envFile, $envContent, [Text.UTF8Encoding]::new($false))
        Write-Host '[Config] Added a random camera bridge token to .env.'
    }

    $cameraPort = Get-DotEnvValue $envContent 'MES_CAMERA_BRIDGE_PORT' '3010'
    if ($cameraPort -notmatch '^\d+$') {
        throw 'MES_CAMERA_BRIDGE_PORT must be a numeric port.'
    }
    $cameraStatusUri = "http://127.0.0.1:$cameraPort/status"
    $cameraHeaders = @{ 'X-Camera-Token' = $cameraToken }
    $cameraBridgeReady = $false
    try {
        Invoke-RestMethod -Uri $cameraStatusUri -Headers $cameraHeaders -TimeoutSec 2 | Out-Null
        $cameraBridgeReady = $true
    }
    catch {
        $cameraBridgeReady = $false
    }

    if (-not $cameraBridgeReady) {
        $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
        if (-not $nodeCommand) {
            Write-Warning 'Node.js is not installed, so the built-in ADB camera bridge was not started. MES containers will continue to start.'
        }
        else {
            Write-Host '[Camera] Starting the Windows ADB camera bridge...'
            $bridgeProcess = Start-Process -FilePath $nodeCommand.Source -ArgumentList @($bridgeScript) -WorkingDirectory $projectDir -WindowStyle Hidden -PassThru
            for ($attempt = 0; $attempt -lt 20; $attempt++) {
                Start-Sleep -Milliseconds 500
                if ($bridgeProcess.HasExited) { break }
                try {
                    Invoke-RestMethod -Uri $cameraStatusUri -Headers $cameraHeaders -TimeoutSec 2 | Out-Null
                    $cameraBridgeReady = $true
                    break
                }
                catch {
                    $cameraBridgeReady = $false
                }
            }
            if (-not $cameraBridgeReady) {
                Write-Warning "Camera bridge did not start on port $cameraPort. MES containers will continue to start."
            }
        }
    }
    if ($cameraBridgeReady) {
        Write-Host "[Camera] Bridge is ready on port $cameraPort."
    }
    else {
        Write-Host '[Camera] Immediate phone capture is currently unavailable; other MES functions are unaffected.'
    }

    if ($Offline) {
        Write-Host '[Start] Starting from imported offline images...'
        docker compose up -d --no-build
    }
    else {
        Write-Host '[Build] Building and starting containers...'
        docker compose up -d --build
    }

    if ($LASTEXITCODE -ne 0) {
        throw 'Container startup failed. Run: docker compose logs'
    }

    Write-Host ''
    docker compose ps
    Write-Host ''
    Write-Host 'Server: http://localhost:8888'
    Write-Host 'LAN:    http://172.21.106.89:8888'
    Write-Host 'Health: http://172.21.106.89:8888/health'
    Write-Host ''
    Write-Host 'If LAN access fails, allow inbound TCP 8888 in Windows Firewall.'
}
finally {
    Pop-Location
}
