@echo off
title AI Agent House
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo [AI Agent House] Building frontend...
  call npm run build
)
echo [AI Agent House] Starting lightweight local mission control...
node server/index.mjs --open-app
