@echo off
title Oasis Bank launcher
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode
where cloudflared >nul 2>nul
if errorlevel 1 goto notunnel

echo Starting the bank server...
start "Oasis Bank - SERVER (keep open)" cmd /k npm start
timeout /t 3 /nobreak >nul

echo Starting the public tunnel...
start "Oasis Bank - TUNNEL (keep open)" cmd /k cloudflared tunnel --url http://127.0.0.1:5000

echo.
echo ================================================================
echo  Two windows were opened. Keep BOTH open while you use the app.
echo  In the TUNNEL window look for a line like:
echo      https://something-random.trycloudflare.com
echo  Open that link + /online on your phone.
echo  The link changes every time you run this file.
echo  When you finish, press Ctrl+C in both windows.
echo ================================================================
echo.
pause
exit /b 0

:nonode
echo Node.js is not installed. Download it from https://nodejs.org
pause
exit /b 1

:notunnel
echo cloudflared is not installed. Run this once in a new window:
echo     winget install Cloudflare.cloudflared
pause
exit /b 1
