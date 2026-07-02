# dev: frontend + backend (api/worker/renderworker) + python worker を同時起動する。
# justfile の `dev` レシピから呼び出される (Windows PowerShell 7+)。
# - 各層の env は各自のツールに任せる (Next.js / backend/scripts/dev.ps1 / uv --env-file)
# - Ctrl+C で全ジョブを停止する
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $PSCommandPath
Set-Location -LiteralPath (Join-Path $scriptDir '..')

foreach ($cmd in @('pnpm', 'go', 'uv')) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        Write-Host "[ERROR] $cmd コマンドが見つかりません。mise / PATH を確認してください。" -ForegroundColor Red
        exit 1
    }
}

$jobs = @()

$jobs += Start-Job -Name 'frontend' -ScriptBlock {
    param($root)
    Set-Location -LiteralPath (Join-Path $root 'frontend')
    & pnpm dev
} -ArgumentList (Get-Location).Path

$jobs += Start-Job -Name 'backend' -ScriptBlock {
    param($root)
    Set-Location -LiteralPath $root
    & (Join-Path $root 'backend/scripts/dev.ps1')
} -ArgumentList (Get-Location).Path

$jobs += Start-Job -Name 'python-worker' -ScriptBlock {
    param($root)
    Set-Location -LiteralPath (Join-Path $root 'worker')
    & uv run --env-file .env vodai-job-loop
} -ArgumentList (Get-Location).Path

try {
    while ($true) {
        foreach ($job in $jobs) {
            Receive-Job -Job $job | ForEach-Object { "[{0}] {1}" -f $job.Name, $_ }
            if ($job.State -in @('Completed', 'Failed', 'Stopped')) {
                throw "job '$($job.Name)' が終了しました (state=$($job.State))"
            }
        }
        Start-Sleep -Milliseconds 300
    }
}
finally {
    foreach ($job in $jobs) {
        Stop-Job -Job $job -ErrorAction SilentlyContinue | Out-Null
        Remove-Job -Job $job -Force -ErrorAction SilentlyContinue | Out-Null
    }
}
