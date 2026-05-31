"""AI 工具分组与运行时开关。

把 tools.py 里的工具按用途分组，前端面板可逐组开关；只有启用的组才会被
拼进发给模型的 tools 列表（减少 token、提升选工具准确率）。开关状态持久化到
settings.ai_tools_file，重启后保留。
"""
import json
import threading
from typing import Any

from config import settings
from ai.tools import TOOLS

_TOOL_NAMES = {tool["function"]["name"] for tool in TOOLS}

# 每组：id / 中文标签 / 说明 / 工具名 / 默认是否启用。
TOOL_GROUPS: list[dict[str, Any]] = [
    {
        "id": "music",
        "label": "音乐控制",
        "description": "搜索、点歌、播放控制、整列歌单、当前播放、歌词",
        "tools": [
            "search_songs",
            "play_search",
            "set_queue",
            "control_playback",
            "get_now_playing",
            "get_lyric",
        ],
        "default": True,
    },
    {
        "id": "history",
        "label": "听歌画像",
        "description": "读取本地播放历史并总结口味",
        "tools": ["get_play_history", "get_listening_profile"],
        "default": True,
    },
    {
        "id": "time",
        "label": "系统时间",
        "description": "读取本机时间 / 时区",
        "tools": ["nm_system_time"],
        "default": True,
    },
    {
        "id": "weather",
        "label": "天气",
        "description": "查询城市天气与预报（Open-Meteo）",
        "tools": ["get_weather"],
        "default": False,
    },
    {
        "id": "minecraft",
        "label": "Minecraft",
        "description": "通过 RCON 控制 Minecraft 服务器",
        "tools": [
            "mc_test_connection",
            "mc_command",
            "mc_say",
            "mc_list",
            "mc_time_set",
            "mc_weather",
            "mc_give",
            "mc_tp",
            "mc_setblock",
            "mc_fill",
        ],
        "default": False,
    },
]

_GROUP_IDS = {group["id"] for group in TOOL_GROUPS}
_LOCK = threading.Lock()
_enabled: set[str] | None = None


def _group_available(group_id: str) -> bool:
    """该组是否具备运行条件（缺前置配置时前端禁用开关并给提示）。"""
    if group_id == "minecraft":
        return bool(settings.mc_rcon_password)
    return True


def _default_enabled() -> set[str]:
    enabled: set[str] = set()
    for group in TOOL_GROUPS:
        if group["default"] and _group_available(group["id"]):
            enabled.add(group["id"])
    return enabled


def _load() -> set[str]:
    path = settings.ai_tools_file
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            data = None
        if isinstance(data, dict) and isinstance(data.get("enabled"), list):
            return {str(item) for item in data["enabled"] if item in _GROUP_IDS}
    return _default_enabled()


def get_enabled() -> set[str]:
    global _enabled
    if _enabled is None:
        with _LOCK:
            if _enabled is None:
                _enabled = _load()
    return set(_enabled)


def set_enabled(ids: Any) -> set[str]:
    global _enabled
    chosen = {str(item) for item in ids if item in _GROUP_IDS} if isinstance(ids, list) else set()
    with _LOCK:
        _enabled = chosen
        try:
            settings.ai_tools_file.parent.mkdir(parents=True, exist_ok=True)
            settings.ai_tools_file.write_text(
                json.dumps({"enabled": sorted(chosen)}, ensure_ascii=False),
                encoding="utf-8",
            )
        except OSError:
            pass
    return set(chosen)


def enabled_tools() -> list[dict[str, Any]]:
    """当前启用组对应的工具子集，直接喂给模型。"""
    enabled = get_enabled()
    names: set[str] = set()
    for group in TOOL_GROUPS:
        if group["id"] in enabled:
            names.update(group["tools"])
    return [tool for tool in TOOLS if tool["function"]["name"] in names]


def groups_state() -> list[dict[str, Any]]:
    """给前端渲染：每组的启用状态、可用性、工具数。"""
    enabled = get_enabled()
    state: list[dict[str, Any]] = []
    for group in TOOL_GROUPS:
        available = _group_available(group["id"])
        state.append(
            {
                "id": group["id"],
                "label": group["label"],
                "description": group["description"],
                "tool_count": len(group["tools"]),
                "available": available,
                "enabled": available and group["id"] in enabled,
            }
        )
    return state
