"""音频分析缓存：目前只有 BPM。
GET  /api/analysis/bpm?id=  → 命中返回 {ok, cached:true, bpm, beatOffset, confidence}
                              未命中返回 {ok, cached:false}（前端据此自行解码计算后回写）
POST /api/analysis/bpm      → body {id, bpm, beatOffset, confidence}，存入缓存。
计算放前端（浏览器原生解码 + Worker），后端不背 numpy/librosa 这些重依赖。"""
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from store.bpm import get_bpm, put_bpm

router = APIRouter(prefix="/api/analysis")


@router.get("/bpm")
async def read_bpm(id: str = "") -> JSONResponse:
    if not id:
        return JSONResponse({"ok": False, "error": "Missing song id."}, status_code=400)
    row = get_bpm(id)
    if not row:
        return JSONResponse({"ok": True, "cached": False})
    return JSONResponse(
        {
            "ok": True,
            "cached": True,
            "bpm": row["bpm"],
            "beatOffset": row["beat_offset"],
            "confidence": row["confidence"],
        }
    )


@router.post("/bpm")
async def write_bpm(request: Request) -> JSONResponse:
    try:
        body: dict[str, Any] = await request.json()
    except Exception:
        return JSONResponse({"ok": False, "error": "Invalid JSON body."}, status_code=400)
    song_id = str(body.get("id") or "")
    bpm = body.get("bpm")
    if not song_id or not isinstance(bpm, (int, float)) or bpm <= 0:
        return JSONResponse({"ok": False, "error": "id and positive bpm required."}, status_code=400)
    put_bpm(
        song_id,
        float(bpm),
        float(body.get("beatOffset") or 0),
        float(body.get("confidence") or 0),
    )
    return JSONResponse({"ok": True})
