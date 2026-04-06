$root = $PSScriptRoot
$composeDir = Join-Path $root "docker\infra"

# Docker Desktop が起動していなければ起動して待機
if (-not (Get-Process "Docker Desktop" -ErrorAction SilentlyContinue)) {
    Write-Host "Docker Desktop is starting..." -ForegroundColor Yellow
    Start-Process "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
    while (-not (docker info 2>$null)) {
        Start-Sleep -Seconds 2
    }
    Write-Host "Docker Desktop has started." -ForegroundColor Green
}

$options = @("1.down", "2.up -d")
$selected = 0

function Show-Menu {
    Clear-Host
    Write-Host ""
    Write-Host "Docker Compose: Which one do you want to run?" -ForegroundColor Cyan
    Write-Host ""
    for ($i = 0; $i -lt $options.Count; $i++) {
        if ($i -eq $selected) {
            Write-Host "  > $($options[$i])" -ForegroundColor Green
        }
        else {
            Write-Host "    $($options[$i])"
        }
    }
    Write-Host ""
}

Show-Menu

while ($true) {
    $keyInfo = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
    $vk = $keyInfo.VirtualKeyCode
    $char = [int][char]$keyInfo.Character

    # 矢印キー (Up=38, Down=40)
    if ($vk -eq 38) {
        $selected = [Math]::Max(0, $selected - 1)
        Show-Menu
        continue
    }
    if ($vk -eq 40) {
        $selected = [Math]::Min($options.Count - 1, $selected + 1)
        Show-Menu
        continue
    }
    # Enter (VK_RETURN=13)
    if ($vk -eq 13 -or $char -eq 13) { break }
    # 数字 1/2/3 (メイン=49/50/51, テンキー=97/98/99)
    if ($vk -eq 49 -or $vk -eq 97 -or $char -eq 49) { $selected = 0; break }
    if ($vk -eq 50 -or $vk -eq 98 -or $char -eq 50) { $selected = 1; break }
    # if ($vk -eq 51 -or $vk -eq 99 -or $char -eq 51) { $selected = 2; break }
}

Push-Location $composeDir
try {
    $base = "--env-file", ".env.dev", "-f", "compose.yml", "-f", "compose.dev.yml"
    switch ($selected) {
        0 { docker compose @base down }
        1 { docker compose @base up -d }
        # 2 { docker compose @base build --no-cache }
    }
} finally {
    Pop-Location
}
