$root = $PSScriptRoot
$options = @("1.Frontend", "2.Backend", "3.Worker")
$selected = 0

function Show-Menu {
    Clear-Host
    Write-Host ""
    Write-Host "Which one do you want to lint?" -ForegroundColor Cyan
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
    if ($vk -eq 51 -or $vk -eq 99 -or $char -eq 51) { $selected = 2; break }
}

switch ($selected) {
    0 {
        Set-Location "$root\frontend"
        try { npm run lint } finally { Set-Location $root }
    }
    1 {
        Set-Location "$root\backend"
        try { golangci-lint run ./... } finally { Set-Location $root }
    }
    2 {
        Set-Location "$root\worker"
        try { python -m flake8 . } finally { Set-Location $root }
    }
}
