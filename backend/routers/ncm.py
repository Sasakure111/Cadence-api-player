"""通用网易云代理：把 /api/ncm/<path> 转发到 api-enhanced，并自动注入登录 cookie。
前端所有网易云调用（搜索/歌词/歌单/详情/推荐…）统一走这里，从此带上登录态。"""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from upstream import make_client, auth_headers
from config import settings

router = APIRouter(prefix="/api/ncm")


@router.get("/{path:path}")
async def proxy(path: str, request: Request):
    url = f"{settings.api_base}/{path}"
    params = dict(request.query_params)
    try:
        async with make_client() as client:
            resp = await client.get(url, params=params, headers=auth_headers())
    except Exception as exc:  # 本地服务未启动等
        return JSONResponse(
            {"ok": False, "error": f"无法访问 api-enhanced（{settings.api_base}）：{exc}"},
            status_code=502,
        )
    try:
        data = resp.json()
    except Exception:
        return JSONResponse(
            {"ok": False, "error": f"api-enhanced 返回非 JSON：{resp.text[:240]}"},
            status_code=502,
        )
    # 透传上游 JSON 与状态码，前端的 netease() 自行按 code 判断。
    return JSONResponse(data, status_code=resp.status_code)
