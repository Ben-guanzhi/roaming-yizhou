#requires -Version 5.1
<#
  Build the Windows release package (release/roaming-yizhou-win64.zip).
  Usage: powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1
  - Web: npm run build (tsc + vite build) -> dist/
  - Server: go build ./cmd/server -> release/roaming-yizhou/*.exe
  - Package: static/ + exe + README + start.bat (with STATIC_DIR); no local database.
  Note: release/ is gitignored; this script only produces a distribution package.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$pkg = Join-Path $root 'release/roaming-yizhou'
$static = Join-Path $pkg 'static'
$data = Join-Path $pkg 'data'

Push-Location $root
try {
  Write-Host '== web build =='
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'web build failed' }

  Write-Host '== server build =='
  Push-Location (Join-Path $root 'server')
  go build -o $pkg\roaming-yizhou-server.exe .\cmd\server
  if ($LASTEXITCODE -ne 0) { throw 'server build failed' }
  Pop-Location

  Write-Host '== package =='
  New-Item -ItemType Directory -Force -Path $static, $data | Out-Null
  if (Test-Path (Join-Path $static 'assets')) {
    Remove-Item (Join-Path $static 'assets') -Recurse -Force
  }
  Copy-Item (Join-Path $root 'dist\index.html') (Join-Path $static 'index.html') -Force
  Copy-Item (Join-Path $root 'dist\assets') $static\assets -Recurse -Force
  # Do not ship local/test databases; the server creates them on first start.
  Remove-Item (Join-Path $data 'roaming.db*') -Force -ErrorAction SilentlyContinue
  Copy-Item (Join-Path $root 'server\README.md') (Join-Path $pkg 'README-server.md') -Force

  # Launcher: same-origin static hosting needs STATIC_DIR; without it the exe is API-only.
  $bat = @(
    '@echo off'
    'cd /d "%~dp0"'
    'set STATIC_DIR=static'
    'set DB_PATH=data/roaming.db'
    'set CORS_ORIGINS='
    'roaming-yizhou-server.exe'
  )
  $bat | Set-Content -Path (Join-Path $pkg 'start.bat') -Encoding ASCII

  $zip = Join-Path $root 'release/roaming-yizhou-win64.zip'
  if (Test-Path $zip) { Remove-Item $zip -Force }
  Compress-Archive -Path $pkg -DestinationPath $zip -Force
  Write-Host "release written: $zip"
} finally {
  Pop-Location
}