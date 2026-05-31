"""登录：二维码流程 + 状态 + 退出。登录成功时把 cookie 写入共享文件，
之后 ncm 代理与音频反代、以及 MCP 都会自动带上它。对应 nm_login_* 工具。"""
import time
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from upstream import ncm_get
from cookie_store import write_cookie, clear_cookie, read_cookie
from config import settings

router = APIRouter(prefix="/api")


def _ts() -> int:
    return int(time.time() * 1000)


@router.get("/login/qr/key")
async def qr_key():
    resp = await ncm_get("/login/qr/key", {"timestamp": _ts()})
    return JSONResponse(resp.json(), status_code=resp.status_code)


@router.get("/login/qr/create")
async def qr_create(key: str, qrimg: bool = True):
    resp = await ncm_get(
        "/login/qr/create", {"key": key, "qrimg": "true" if qrimg else "false"}
    )
    return JSONResponse(resp.json(), status_code=resp.status_code)


@router.get("/login/qr/check")
async def qr_check(key: str) -> dict[str, Any]:
    resp = await ncm_get("/login/qr/check", {"key": key, "timestamp": _ts()})
    data = resp.json()
    cookie = data.get("cookie") or (data.get("data") or {}).get("cookie")
    # 803 = 授权成功，此时返回里带 cookie，落盘成为登录态真源。
    if str(data.get("code")) == "803" and cookie:
        write_cookie(cookie)
        data["cookie_saved"] = True
    else:
        data["cookie_saved"] = False
    return data


@router.get("/login/status")
async def login_status() -> dict[str, Any]:
    resp = await ncm_get("/login/status", {"timestamp": _ts()})
    data = resp.json()
    data["has_saved_cookie"] = bool(read_cookie())
    data["cookie_file"] = str(settings.cookie_file)
    return data


@router.post("/logout")
async def logout() -> dict[str, Any]:
    clear_cookie()
    return {"ok": True, "has_saved_cookie": False, "cookie_file": str(settings.cookie_file)}
