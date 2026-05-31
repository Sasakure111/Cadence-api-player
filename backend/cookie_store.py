"""登录态 cookie 的唯一真源。读写规则与 netease-music-mcp 保持一致，确保两边共用。"""
from config import settings

# 写入时丢弃的属性键，只保留真正的 name=value 对。
_SKIP = {"max-age", "expires", "path", "domain", "samesite", "secure", "httponly"}


def normalize(cookie: str) -> str:
    pairs: list[str] = []
    seen: set[str] = set()
    for part in cookie.replace(";;", ";").split(";"):
        item = part.strip()
        if not item or "=" not in item:
            continue
        key = item.split("=", 1)[0].strip()
        if key.lower() in _SKIP or key in seen:
            continue
        seen.add(key)
        pairs.append(item)
    return "; ".join(pairs)


def read_cookie() -> str:
    path = settings.cookie_file
    if not path.exists():
        return ""
    return path.read_text(encoding="utf-8").strip()


def write_cookie(cookie: str) -> None:
    path = settings.cookie_file
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(normalize(cookie), encoding="utf-8")


def clear_cookie() -> None:
    path = settings.cookie_file
    if path.exists():
        path.unlink()
