@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "NODE_BIN="
set "NPM_BIN="

set "CANDIDATE_1=%ProgramFiles%\nodejs\node.exe"
set "CANDIDATE_2=%ProgramFiles(x86)%\nodejs\node.exe"
set "CANDIDATE_3=%LARAGON_ROOT%\bin\nodejs\node.exe"
set "CANDIDATE_4=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"

for %%I in ("%CANDIDATE_1%" "%CANDIDATE_2%" "%CANDIDATE_3%" "%CANDIDATE_4%") do (
  if exist "%%~I" (
    set "NODE_BIN=%%~I"
    goto :node_found
  )
)

where node >nul 2>nul
if not errorlevel 1 (
  for /f "usebackq delims=" %%I in (`where node`) do (
    set "NODE_BIN=%%I"
    goto :node_found
  )
)

:node_found
if not defined NODE_BIN (
  echo [ERROR] Node.js 18 or newer is required.
  echo Install from https://nodejs.org/ or ensure Laragon Node.js is installed.
  pause
  exit /b 1
)

for %%I in ("%NODE_BIN%") do set "NODE_DIR=%%~dpI"
if exist "%NODE_DIR%npm.cmd" (
  set "NPM_BIN=%NODE_DIR%npm.cmd"
) else if exist "%NODE_DIR%npm.exe" (
  set "NPM_BIN=%NODE_DIR%npm.exe"
)

if not exist node_modules (
  echo Installing dependencies...
  if not defined NPM_BIN (
    echo [ERROR] npm is required for the first installation.
    pause
    exit /b 1
  )
  call "%NPM_BIN%" install --omit=dev
  if errorlevel 1 exit /b 1
)

"%NODE_BIN%" server.js
endlocal
