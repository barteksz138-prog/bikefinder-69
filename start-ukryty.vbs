' DirtDealFinder - uruchamia start.bat bez okna (skrot w Autostarcie wskazuje na ten plik)
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run """" & dir & "\start.bat""", 0, False
