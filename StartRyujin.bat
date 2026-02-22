@echo off
echo =========================================
echo Ryujin Desktop Agent Initializer
echo =========================================

echo 🛠️ Cleaning up previous sessions...
powershell -Command "Get-NetTCPConnection -LocalPort 4003 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
taskkill /F /IM tsx.exe /T 2>nul
taskkill /F /IM node.exe /T /FI "WINDOWTITLE eq Ryujin Bouncer Central Sync" 2>nul

echo 🚀 Starting the Background Bouncer Server...
start "Ryujin Bouncer Central Sync" cmd /c "cd bouncer && node server.js"

echo Starting the Local Ryujin Agent...
npx tsx agent.ts
pause
