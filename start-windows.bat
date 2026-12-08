@echo off
setlocal enabledelayedexpansion
title Lumina Atelier - Online Photo Studio ^& Album Design

echo ============================================================
echo   Lumina Atelier - Studio Launcher (Windows 10 / 11)
echo ============================================================
echo.

cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this Windows PC.
  echo Please download and install Node.js 20 LTS from:
  echo   https://nodejs.org/
  echo Then double-click start-windows.bat again.
  echo.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%v in ('node -v') do set NODE_MAJOR=%%v
set NODE_MAJOR=%NODE_MAJOR:v=%
if %NODE_MAJOR% LSS 18 (
  echo [ERROR] Node.js 18 or higher is required. Found:
  node -v
  echo Please update Node.js from https://nodejs.org/
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [1/2] First-time setup: Installing studio packages...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Please check your internet connection.
    pause
    exit /b 1
  )
)

set STUDIO_PORT=%PORT%
if "%STUDIO_PORT%"=="" set STUDIO_PORT=3000

if /i "%~1"=="--prod" (
  if not exist "dist\index.html" (
    echo [1/2] Building optimized production bundle...
    call npm run build
    if errorlevel 1 (
      echo [ERROR] Build failed.
      pause
      exit /b 1
    )
  )
  echo [2/2] Starting Lumina Atelier in Production Mode on http://localhost:%STUDIO_PORT%
  start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:%STUDIO_PORT%"
  call npm run prod
) else (
  echo [2/2] Starting Lumina Atelier Studio on http://localhost:%STUDIO_PORT%
  echo Keep this window open while using the studio. Press Ctrl+C to stop.
  echo.
  start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:%STUDIO_PORT%"
  call npm run dev
)

if errorlevel 1 (
  echo.
  echo [ERROR] Studio server stopped with an error.
  pause
  exit /b 1
)
