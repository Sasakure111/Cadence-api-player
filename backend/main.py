"""Cadence 后端入口。

启动（任选其一）：
    python backend/main.py
    python -m uvicorn main:app --host 127.0.0.1 --port 8848   # 在 backend/ 目录内

替代原 music-client：监听 :8848，保留 /api/client/* 与 /api/audio/stream，
新增 /api/ncm/*（带 cookie 的网易云代理）与 /api/login/*（登录）。
"""
import os
import sys

# 允许 `python backend/main.py` 直接运行：把 backend 目录加入模块搜索路径。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from config import settings  # noqa: E402
from ai.provider import public_ai_config  # noqa: E402
from routers import ai, analysis, audio, client, login, ncm  # noqa: E402
from store.bpm import init_bpm_db  # noqa: E402
from store.history import init_history_db  # noqa: E402

app = FastAPI(title="Cadence Backend", version="0.1.0")

# 本地私用，放开 CORS 即可（前端在 :1420）。
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(client.router)
app.include_router(audio.router)
app.include_router(ncm.router)
app.include_router(login.router)
app.include_router(ai.router)
app.include_router(analysis.router)


@app.on_event("startup")
async def startup() -> None:
    init_history_db()
    init_bpm_db()


@app.get("/api/health")
async def health() -> dict[str, object]:
    return {
        "ok": True,
        "api_base": settings.api_base,
        "cookie_file": str(settings.cookie_file),
        "history_db": str(settings.history_db),
        "ai": public_ai_config(),
    }


def main() -> None:
    import uvicorn

    print(f"Player backend listening on http://{settings.host}:{settings.port}")
    print(f"  -> api-enhanced: {settings.api_base}")
    print(f"  -> cookie file:  {settings.cookie_file}")
    print(f"  -> ai model:     {settings.ai_provider}/{settings.ai_model}")
    uvicorn.run(app, host=settings.host, port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
