"""调用 api-enhanced 的统一出口：自动注入登录 cookie，忽略系统代理。"""
from typing import Any

import httpx

from config import settings
from cookie_store import read_cookie


def auth_headers() -> dict[str, str]:
    headers: dict[str, str] = {}
    cookie = read_cookie()
    if cookie:
        headers["Cookie"] = cookie
    return headers


def make_client() -> httpx.AsyncClient:
    # trust_env=False：忽略系统 HTTP(S)_PROXY，等价于原 stdlib 版的 ProxyHandler({})。
    return httpx.AsyncClient(timeout=settings.timeout, trust_env=False)


async def ncm_get(path: str, params: dict[str, Any] | None = None) -> httpx.Response:
    """GET 一个 api-enhanced 路径（path 以 / 开头），带上 cookie。"""
    url = f"{settings.api_base}{path}"
    async with make_client() as client:
        return await client.get(url, params=params or {}, headers=auth_headers())
