<#
.SYNOPSIS
    Go Backend (API + Worker) を起動する
.DESCRIPTION
    backend/.env を読み込み、API サーバーと Worker をバックグラウンドジョブとして同時起動する。
    Ctrl+C で両方停止。
.PARAMETER Mode
    起動モード: "all"(既定), "api", "worker"
.EXAMPLE
    .\start.ps1
    .\start.ps1 -Mode api
#>
param(
    [ValidateSet("all", "api", "worker")]
    [string]$Mode = "all"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$backendDir = $PSScriptRoot
$envFile = Join-Path $backendDir ".env"

# --- .env 読み込み ---
if (-not (Test-Path $envFile)) {
    Write-Host "[ERROR] .env が見つかりません: $envFile" -ForegroundColor Red
    Write-Host "  cp .env.example .env して編集してください" -ForegroundColor Yellow
    exit 1
}

Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -eq "" -or $line.StartsWith("#")) { return }
    $parts = $line -split "=", 2
    if ($parts.Length -eq 2) {
        $key = $parts[0].Trim()
        $value = $parts[1].Trim()
        # クォートで囲まれている場合はそのまま使う（中に # があっても安全）
        if ($value -match '^"(.*)"$') {
            $value = $Matches[1]
        } elseif ($value -match "^'(.*)'$") {
            $value = $Matches[1]
        } else {
            # クォートなしの場合のみインラインコメント除去
            $value = $value -replace "\s+#.*$", ""
        }
        [Environment]::SetEnvironmentVariable($key, $value, "Process")
    }
}

Write-Host "[INFO] .env loaded" -ForegroundColor Green
Write-Host "[INFO] ENV=$env:ENV | API_PORT=$env:API_PORT | LOG_LEVEL=$env:LOG_LEVEL" -ForegroundColor Cyan

# --- 起動 ---
$jobs = @()

try {
    if ($Mode -eq "all" -or $Mode -eq "api") {
        Write-Host "[START] go run ./cmd/api (:$env:API_PORT)" -ForegroundColor Green
        $jobs += Start-Job -ScriptBlock {
            param($dir)
            Set-Location $dir
            # 親プロセスの環境変数は自動継承される
            & go run ./cmd/api 2>&1
        } -ArgumentList $backendDir
    }

    if ($Mode -eq "all" -or $Mode -eq "worker") {
        Write-Host "[START] go run ./cmd/worker" -ForegroundColor Green
        $jobs += Start-Job -ScriptBlock {
            param($dir)
            Set-Location $dir
            & go run ./cmd/worker 2>&1
        } -ArgumentList $backendDir
    }

    Write-Host ""
    Write-Host "Ctrl+C で停止" -ForegroundColor Yellow
    Write-Host ""

    # ジョブの出力をリアルタイム表示。全ジョブ終了で自動停止
    while ($true) {
        $allDone = $true
        foreach ($job in $jobs) {
            Receive-Job -Job $job -ErrorAction SilentlyContinue
            if ($job.State -eq "Running") {
                $allDone = $false
            }
        }
        if ($allDone) {
            Write-Host "[ERROR] 全てのプロセスが終了しました。ログを確認してください。" -ForegroundColor Red
            break
        }
        Start-Sleep -Milliseconds 500
    }
}
finally {
    Write-Host ""
    Write-Host "[STOP] プロセス停止中..." -ForegroundColor Yellow
    $jobs | ForEach-Object {
        Stop-Job -Job $_ -ErrorAction SilentlyContinue
        Remove-Job -Job $_ -Force -ErrorAction SilentlyContinue
    }
    Write-Host "[DONE] 停止完了" -ForegroundColor Green
}
