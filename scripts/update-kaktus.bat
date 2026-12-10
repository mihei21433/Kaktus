@echo off
chcp 65001 >nul
rem Обновляет папку проекта «Кактус» на компьютере с GitHub (только скачивает, ничего не отправляет).
rem   update-kaktus.bat          — обновить сейчас
rem   update-kaktus.bat install  — обновлять самому каждый день в 9:00 и 21:00
rem   update-kaktus.bat remove   — выключить обновление по расписанию
setlocal
set "ROOT=%~dp0.."
set "LOG=%ROOT%\update-log.txt"

if /i "%~1"=="install" goto install
if /i "%~1"=="remove" goto remove

cd /d "%ROOT%" || exit /b 1
where git >nul 2>&1 || (echo Не найден Git. Установите Git for Windows: https://git-scm.com/download/win & exit /b 1)
echo [%date% %time%] обновление >> "%LOG%"
git pull --ff-only >> "%LOG%" 2>&1
if errorlevel 1 (
  echo   НЕ ПОЛУЧИЛОСЬ: в папке есть свои изменения файлов проекта или нет интернета. >> "%LOG%"
  echo Не получилось обновить — подробности в update-log.txt
  exit /b 1
)
echo Готово: папка проекта обновлена.
exit /b 0

:install
schtasks /create /f /tn "Kaktus update 09-00" /sc daily /st 09:00 /tr "\"%~f0\"" >nul || goto fail
schtasks /create /f /tn "Kaktus update 21-00" /sc daily /st 21:00 /tr "\"%~f0\"" >nul || goto fail
echo Готово: папка будет обновляться сама каждый день в 9:00 и 21:00.
call "%~f0"
exit /b 0

:remove
schtasks /delete /f /tn "Kaktus update 09-00" >nul 2>&1
schtasks /delete /f /tn "Kaktus update 21-00" >nul 2>&1
echo Обновление по расписанию выключено.
exit /b 0

:fail
echo Не удалось добавить задачу в Планировщик заданий Windows.
exit /b 1
