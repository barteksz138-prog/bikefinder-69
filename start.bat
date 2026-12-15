@echo off
rem DirtDealFinder - serwer na laptopie. Po padnieciu uruchamia sie ponownie (takze po samoaktualizacji).
cd /d "%~dp0"
title DirtDealFinder - serwer (http://localhost:8069)
:petla
node server.mjs
if %errorlevel%==2 goto koniec
timeout /t 3 /nobreak >nul
goto petla
:koniec
