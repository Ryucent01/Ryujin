@echo off
title Ryujin Agent
echo =========================================
echo         Starting Ryujin Agent...
echo =========================================
echo.

cd /d "%~dp0"

REM Install dependencies if needed
if not exist "node_modules" (
    echo [!] First run - Installing dependencies...
    call npm install
    echo.
)

echo [+] Connecting to cloud Bouncer...
echo [+] You can minimize this window.
echo.

npx tsx agent.ts

pause
