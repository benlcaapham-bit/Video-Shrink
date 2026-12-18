@echo off
chcp 65001 >nul
setlocal

title Video Shrink - Nen Video Sieu Toc
set "ROOT=%~dp0"
set "BACKEND=%ROOT%backend"
set "PORT=8787"

where node >nul 2>&1
if errorlevel 1 (
    echo [LOI] Khong tim thay Node.js. Vui long cai dat Node.js truoc khi chay.
    pause
    exit /b 1
)

where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo [CANH BAO] Khong tim thay ffmpeg tren PATH. Vui long cai dat FFmpeg de nen video.
)

if not exist "%BACKEND%\node_modules\express" (
    echo [Video Shrink] Dang cai dat cac goi phu thuoc lan dau...
    pushd "%BACKEND%"
    call npm install
    if errorlevel 1 (
        echo [LOI] npm install that bai.
        popd
        pause
        exit /b 1
    )
    popd
)

echo [Video Shrink] Dang khoi dong may chu tai http://localhost:%PORT% ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:%PORT%"

pushd "%BACKEND%"
node server.js
popd

pause
