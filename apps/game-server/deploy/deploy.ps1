# Envia o servidor do jogo para a VPS. Rode da raiz do projeto, no seu PC:
#   powershell -ExecutionPolicy Bypass -File apps/game-server/deploy/deploy.ps1
# Usa a sua chave SSH (padrão: ~/.ssh/id_ed25519_vps). O script só gera o
# pacote e copia os arquivos; reiniciar o container é com você, na VPS.
param(
  [string]$HostName = "root@82.25.68.209",
  [string]$Key = "$env:USERPROFILE\.ssh\id_ed25519_vps",
  [string]$RemoteDir = "/opt/afd-game",
  [switch]$SkipTests
)
$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..\..")
Set-Location $root

if (-not $SkipTests) {
  Write-Host "1/4 Testes do servidor..." -ForegroundColor Cyan
  npm run test -w @afd/game-server --silent
  if ($LASTEXITCODE -ne 0) { throw "Testes falharam; nada foi enviado." }
} else {
  Write-Host "1/4 Testes pulados (-SkipTests)" -ForegroundColor Yellow
}

Write-Host "2/4 Gerando o pacote..." -ForegroundColor Cyan
npm run build -w @afd/game-server --silent
if ($LASTEXITCODE -ne 0) { throw "Build falhou; nada foi enviado." }

$deploy = Join-Path $root "apps\game-server\deploy"
$files = "Dockerfile", "compose.yml", "turnserver.conf", "server.mjs", "loadtest.mjs" | ForEach-Object { Join-Path $deploy $_ }
$hash = (Get-FileHash (Join-Path $deploy "server.mjs") -Algorithm SHA256).Hash.ToLower()

Write-Host "3/4 Enviando para ${HostName}:${RemoteDir}..." -ForegroundColor Cyan
scp -i $Key @files "${HostName}:${RemoteDir}/"
if ($LASTEXITCODE -ne 0) { throw "scp falhou." }

Write-Host "4/4 Pronto. Agora, na VPS:" -ForegroundColor Green
Write-Host ""
Write-Host "  cd $RemoteDir && sha256sum server.mjs" -ForegroundColor White
Write-Host "     (deve dar $hash)"
Write-Host "  curl -s https://srv1975703.hstgr.cloud/afd/health" -ForegroundColor White
Write-Host "     (""live"" > 0 = partidas em andamento; o restart espera elas acabarem, até 5 min)"
Write-Host "  docker compose build && docker compose up -d && docker logs afd-game --tail 5" -ForegroundColor White
Write-Host ""
Write-Host "Depois confira que o /health mostra a versão nova."
