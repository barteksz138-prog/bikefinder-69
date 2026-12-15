@echo off
rem Zatrzymuje serwer DirtDealFinder (petle start.bat i node server.mjs). Ponowne uruchomienie: start-ukryty.vbs albo restart komputera.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'cmd.exe' -and $_.CommandLine -like '*start.bat*') -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*server.mjs*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Serwer zatrzymany.
timeout /t 3 >nul
