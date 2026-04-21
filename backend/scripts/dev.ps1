# backend-dev: API + Worker を同時起動するスクリプト (Windows PowerShell 7+)
# justfile の backend-dev レシピから呼び出される
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# スクリプト自身のディレクトリを基準に backend/ に移動
$scriptDir = Split-Path -Parent $PSCommandPath
Set-Location -LiteralPath (Join-Path $scriptDir '..')

if (-not (Test-Path -LiteralPath '.env' -PathType Leaf)) {
    Write-Host '[ERROR] backend/.env が見つかりません。.env.example からコピーして作成してください' -ForegroundColor Red
    exit 1
}

# .env をパース (シェル評価を通さないので $var や $(...) は展開されない)
$envLines = Get-Content -LiteralPath '.env'
foreach ($raw in $envLines) {
    $line = $raw.TrimEnd("`r").Trim()
    if ($line -eq '' -or $line.StartsWith('#')) { continue }
    if ($line -cmatch '^export\s+(.*)$') {
        $line = $Matches[1]
    }
    $eqIdx = $line.IndexOf('=')
    if ($eqIdx -lt 0) { continue }
    $key = $line.Substring(0, $eqIdx).TrimEnd()
    if ($key -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { continue }
    $value = $line.Substring($eqIdx + 1).Trim()

    $wasQuoted = $false
    if ($value.Length -ge 2) {
        $first = $value[0]
        $last = $value[$value.Length - 1]
        if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
            $value = $value.Substring(1, $value.Length - 2)
            $wasQuoted = $true
        }
    }
    if (-not $wasQuoted) {
        # 非クォート値のみ、空白+# 以降のインラインコメントを除去
        $m = [regex]::Match($value, '\s+#')
        if ($m.Success) {
            $value = $value.Substring(0, $m.Index).TrimEnd()
        }
    }
    [Environment]::SetEnvironmentVariable($key, $value, 'Process')
}

function Or-Unknown($v) { if ($v) { $v } else { '?' } }
$envName  = Or-Unknown ([Environment]::GetEnvironmentVariable('ENV'))
$apiPort  = Or-Unknown ([Environment]::GetEnvironmentVariable('API_PORT'))
$logLevel = Or-Unknown ([Environment]::GetEnvironmentVariable('LOG_LEVEL'))
Write-Host "[INFO] ENV=$envName API_PORT=$apiPort LOG_LEVEL=$logLevel"

# go コマンドが PATH に無ければ早期に止める (mise がアクティベートされていないケース等)
if (-not (Get-Command go -ErrorAction SilentlyContinue)) {
    Write-Host '[ERROR] go コマンドが見つかりません。PowerShell 上で mise をアクティベートしてください。' -ForegroundColor Red
    Write-Host '        例: $Env:Path に ~\AppData\Local\mise\shims を追加、または' -ForegroundColor Yellow
    Write-Host '            pwsh プロファイルで `mise activate pwsh | Out-String | Invoke-Expression`' -ForegroundColor Yellow
    exit 1
}

# 子プロセスを起動し、stdout/stderr を接頭辞付きで親コンソールへストリーミングする
function Start-GoProcess {
    param(
        [Parameter(Mandatory)][string]$Prefix,
        [Parameter(Mandatory)][string[]]$GoArgs
    )
    $psi = [System.Diagnostics.ProcessStartInfo]::new()
    $psi.FileName = 'go'
    foreach ($a in $GoArgs) { [void]$psi.ArgumentList.Add($a) }
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.WorkingDirectory = (Get-Location).Path

    $proc = [System.Diagnostics.Process]::new()
    $proc.StartInfo = $psi

    $action = {
        $data = $EventArgs.Data
        if ($null -ne $data) {
            [Console]::Out.WriteLine("$($Event.MessageData)$data")
        }
    }
    [void](Register-ObjectEvent -InputObject $proc -EventName OutputDataReceived -Action $action -MessageData $Prefix)
    [void](Register-ObjectEvent -InputObject $proc -EventName ErrorDataReceived  -Action $action -MessageData $Prefix)

    [void]$proc.Start()
    $proc.BeginOutputReadLine()
    $proc.BeginErrorReadLine()
    return $proc
}

$procs = @()
$exitCode = 0
try {
    # ANSI カラー prefix で各プロセスを視覚的に区別する
    #   api          : Cyan    (36)
    #   worker       : Magenta (35)
    #   renderworker : Yellow  (33)
    # 幅を 14 文字に揃えると右側のログ本体が縦にきれいに並ぶ
    $esc = [char]27
    $reset = "$esc[0m"
    $prefixApi    = "$esc[36m[api]         $reset "
    $prefixWorker = "$esc[35m[worker]      $reset "
    $prefixRender = "$esc[33m[renderworker]$reset "

    $procs += Start-GoProcess -Prefix $prefixApi    -GoArgs @('run', './cmd/api')
    $procs += Start-GoProcess -Prefix $prefixWorker -GoArgs @('run', './cmd/worker')
    $procs += Start-GoProcess -Prefix $prefixRender -GoArgs @('run', './cmd/renderworker')

    # どちらかが終了したら、もう片方も止めて全体終了する (Ctrl+C 時も finally で片付ける)
    while ($true) {
        $exited = @($procs | Where-Object { $_.HasExited })
        if ($exited.Count -gt 0) { break }
        Start-Sleep -Milliseconds 300
    }
    foreach ($p in $procs) {
        if ($p.HasExited -and $p.ExitCode -ne 0) { $exitCode = $p.ExitCode }
    }
}
finally {
    foreach ($p in $procs) {
        if ($null -ne $p -and -not $p.HasExited) {
            # go run が spawn した子プロセスも含めて殺すため taskkill /T を使う
            & taskkill.exe /T /F /PID $p.Id *> $null
        }
    }
    Get-EventSubscriber -ErrorAction SilentlyContinue | Unregister-Event -ErrorAction SilentlyContinue
    foreach ($p in $procs) {
        if ($null -ne $p) { try { $p.Dispose() } catch { } }
    }
}

exit $exitCode
