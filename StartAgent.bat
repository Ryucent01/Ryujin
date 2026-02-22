@echo off
title Ryujin Desktop Agent
echo =========================================
echo 🐉 Ryujin Desktop Agent - Client Mode
echo =========================================

:: Check if Node.js is installed
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo [!] Node.js is not installed! Please install it from https://nodejs.org
    pause
    exit /b
)

echo 🛠️  Installing/Updating core components...
call npm install --omit=dev

echo 🚀 Launching Ryujin Agent...
npx tsx agent.ts
pause
