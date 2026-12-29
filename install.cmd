@echo off
setlocal EnableExtensions
chcp 65001 >nul
title aera-cerro-build
cd /d "%~dp0"
if not exist "installer\run.py" goto missing
set "PY="
for %%V in (3.14 3.13 3.12 3.11 3.10 3.9) do if not defined PY py -%%V -c "import sys" >nul 2>&1 && set "PY=py -%%V"
if not defined PY python -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>&1 && set "PY=python"
if defined PY goto run
set "PYDIR=%LOCALAPPDATA%\nubia-installer\python-3.13.9"
if not exist "%PYDIR%\python.exe" (
  echo Downloading Python from python.org, 11 MB...
  powershell -NoProfile -ExecutionPolicy Bypass -File "installer\get-python.ps1" "%PYDIR%" || goto failed
)
set PY="%PYDIR%\python.exe"
:run
%PY% "installer\run.py" %*
if errorlevel 1 goto failed
exit /b 0
:missing
echo Missing installer files. Download the repository archive, unpack all of it and run install.cmd.
echo https://github.com/param0/aera-cerro-build
pause
exit /b 1
:failed
echo.
pause
exit /b 1
