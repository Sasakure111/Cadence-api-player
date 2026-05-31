# Cadence

Tauri v2 + React + TypeScript 桌面客户端，配合本地 FastAPI 后端与 api-enhanced 引擎，
为网易云音乐做的本地私用定制播放器。已实现功能与界面设计见
[`功能与界面设计.md`](./功能与界面设计.md)。

## 三层架构

```
api-enhanced (:3000)        网易云引擎（NeteaseCloudMusicApi，不改动）
        ▲ 注入 cookie
api-player/backend (:18848) 应用后端：ncm 代理 / 音频反代 / 登录态 / 指令桥 / AI
        ▲ HTTP / SSE
前端 (:1420)                React + Zustand，所有请求统一走 backend
```

> 端口约定：后端默认 **18848**（见 `backend/.env` 的 `PLAYER_BACKEND_PORT`），
> 前端 `.env` 的 `VITE_PLAYER_BACKEND_URL` 与 MCP 的 `MUSIC_CLIENT_BASE_URL`
> 必须与之一致。三者相同。

## 一键启动（推荐）

双击仓库根目录的：

bat文件（需自建）

会分别拉起 api-enhanced(:3000)、backend(:18848)、前端(:1420) 三个窗口。
就绪后打开 `http://127.0.0.1:1420`。

## 手动分步启动

```powershell
# 1) 网易云引擎
cd api-enhanced
node app.js

# 2) 应用后端（首次需 pip install -r requirements.txt）
cd backend
python main.py

# 3) 前端
cd api-player
npm install
npm run dev
```

只起前端可双击 `api-player\start_player.bat`（前提：前两个服务已在跑）。

## 配置

- 前端：`api-player/.env` → `VITE_PLAYER_BACKEND_URL`
- 后端：`api-player/backend/.env` → 端口、`NETEASE_API_BASE_URL`、AI（`AI_BASE_URL/AI_API_KEY/AI_MODEL`）、
  可选 Minecraft RCON 与天气默认城市 （可以根据自己的兴趣爱好加功能）
- 登录态 cookie：与 `netease-music-mcp/netease_cookie.txt` 共享，登录一次双方都生效

## 功能

- 搜索 / 播放 / 队列 / 进度 / 音量 / 四种播放模式（音量与模式跨会话保留）
- 扫码登录、我的歌单、歌单全部播放
- LRC 逐行歌词高亮滚动 + 中文翻译对照、点击跳转
- 横屏 / 竖屏小窗两种形态
- AI 助手（SSE 流式）：自然语言点歌、歌曲解读、生成歌单、听歌画像；工具可分组开关
- 播放历史落库 SQLite（听歌画像数据源）
- 保留 `/api/client/*` 指令桥，MCP `nm_client_*` 工具可继续遥控

## Tauri

`npm run tauri:dev` / `npm run tauri:build` 需先安装 Rust/Cargo。窗口权限见
`src-tauri/capabilities/default.json`。
