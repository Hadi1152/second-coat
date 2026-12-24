@echo off
title Second Coat - close this window to stop
rem Double-click: a page with your projects opens in the browser.
rem Or drop a project folder on this file to open that one directly.
if not exist "%~dp0dist\secondcoat.mjs" goto notextracted
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(parseInt(process.versions.node) < 22 ? 1 : 0)"
if errorlevel 1 goto oldnode
if "%~1"=="" (
  node "%~dp0dist\secondcoat.mjs" home
) else (
  node "%~dp0dist\secondcoat.mjs" --dir "%~1"
)
if errorlevel 1 pause
exit /b

:notextracted
echo The dist folder is missing. If you opened this inside the zip, extract the whole zip first.
pause
exit /b 1

:nonode
echo Node.js is missing. Install it from https://nodejs.org and open this again.
pause
exit /b 1

:oldnode
echo Your Node.js is too old. Install version 22 or newer from https://nodejs.org and open this again.
pause
exit /b 1
