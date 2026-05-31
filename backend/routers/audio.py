"""音频反代：取播放地址后注入 Referer 转发，支持 Range（拖动进度）。
网易云音频要求 Referer=music.163.com 且浏览器跨域受限，所以必须由后端代取代传。"""
from typing import Any

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

from config import settings
from upstream import make_client, auth_headers

router = APIRouter(prefix="/api/audio")

_CHUNK = 128 * 1024


async def _song_url_item(song_id: str, level: str) -> dict[str, Any] | None:
    async with make_client() as client:
        resp = await client.get(
            f"{settings.api_base}/song/url/v1",
            params={"id": song_id, "level": level},
            headers=auth_headers(),
        )
    data = resp.json()
    items = data.get("data") or []
    return items[0] if items else None


@router.get("/stream")
async def stream(request: Request, id: str = "", level: str = "standard"):
    if not id:
        return JSONResponse({"ok": False, "error": "Missing song id."}, status_code=400)
    try:
        item = await _song_url_item(id, level)
    except Exception as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=502)
    audio_url = item.get("url") if item else None
    if not audio_url:
        return JSONResponse({"ok": False, "error": "No playable URL for this song."}, status_code=404)

    req_headers = {"User-Agent": "Mozilla/5.0", "Referer": "https://music.163.com/"}
    range_header = request.headers.get("range")
    if range_header:
        req_headers["Range"] = range_header

    # 流式转发：先打开上游拿到响应头，再边读边吐。client 随生成器一起关闭。
    client = httpx.AsyncClient(timeout=None, trust_env=False)
    try:
        upstream = await client.send(
            client.build_request("GET", audio_url, headers=req_headers), stream=True
        )
    except Exception as exc:
        await client.aclose()
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=502)

    if upstream.status_code not in (200, 206):
        status = upstream.status_code
        await upstream.aclose()
        await client.aclose()
        return JSONResponse({"ok": False, "error": f"Upstream returned {status}."}, status_code=502)

    out_headers = {"Cache-Control": "no-store"}
    for h in ("content-length", "content-range", "accept-ranges"):
        value = upstream.headers.get(h)
        if value:
            out_headers[h] = value
    media_type = upstream.headers.get("content-type", "audio/mpeg")

    async def body():
        try:
            async for chunk in upstream.aiter_bytes(_CHUNK):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        body(), status_code=upstream.status_code, headers=out_headers, media_type=media_type
    )
