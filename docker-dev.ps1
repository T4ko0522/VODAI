$root = $PSScriptRoot
Push-Location (Join-Path $root "docker\infra")
try {
    docker compose --env-file .env.dev -f compose.yml -f compose.dev.yml up -d
} finally {
    Pop-Location
}
