@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  DirtDealFinder - instalacja na tym komputerze
echo  ============================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo  Brak Node.js. Zainstaluj wersje LTS ze strony https://nodejs.org
  echo  i uruchom ten plik jeszcze raz.
  echo.
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo  Node.js: %%v
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\DirtDealFinder.lnk'); $s.TargetPath='%~dp0start-ukryty.vbs'; $s.WorkingDirectory='%~dp0'; $s.Description='DirtDealFinder - serwer'; $s.Save()"
echo  Dodano do Autostartu Windowsa (serwer wstanie razem z komputerem).
wscript "%~dp0start-ukryty.vbs"
echo  Uruchamiam serwer...
timeout /t 4 /nobreak >nul
start "" http://localhost:8069
echo.
echo  Gotowe. Skaner: http://localhost:8069  (dodaj do zakladek w Chrome)
echo  Log serwera: %~dp0logs\server.log
echo.
pause
