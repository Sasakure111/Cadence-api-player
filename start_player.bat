@echo off
setlocal
REM 只启动前端(:1420)。需要先单独跑好 api-enhanced(:3000) 与 backend(:18848)，
REM 或者改用仓库根目录的 start_netease_player_all.bat 一键起全套。
cd /d "%~dp0"
npm run dev
endlocal
