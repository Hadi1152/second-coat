@echo off
title Second Coat - install in VS Code
setlocal
rem Double-click: puts the Second Coat button in VS Code, or in Cursor when there is no VS Code.
set "VSIX=%~dp0dist\secondcoat-vscode.vsix"
if not exist "%VSIX%" goto nofile
set "APP="
if exist "%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd" set "APP=%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd"
if defined APP goto install
if exist "%ProgramFiles%\Microsoft VS Code\bin\code.cmd" set "APP=%ProgramFiles%\Microsoft VS Code\bin\code.cmd"
if defined APP goto install
for %%C in (code.cmd) do set "APP=%%~$PATH:C"
if defined APP goto install
if exist "%LOCALAPPDATA%\Programs\cursor\resources\app\bin\cursor.cmd" set "APP=%LOCALAPPDATA%\Programs\cursor\resources\app\bin\cursor.cmd"
if defined APP goto install
for %%C in (cursor.cmd) do set "APP=%%~$PATH:C"
if defined APP goto install
echo VS Code was not found. In VS Code press Ctrl+Shift+P, type "Install from VSIX" and choose:
echo %VSIX%
pause
exit /b 1

:install
echo Installing. This takes a few seconds...
call "%APP%" --install-extension "%VSIX%" --force
if errorlevel 1 goto failed
echo.
echo Done. Close VS Code and open it again, open the folder of your project,
echo then press "Second Coat" in the bar at the bottom right.
pause
exit /b 0

:nofile
echo The file dist\secondcoat-vscode.vsix is missing. If this is inside a zip, extract the whole zip first.
pause
exit /b 1

:failed
echo.
echo It did not work. Send a picture of this window.
pause
exit /b 1
