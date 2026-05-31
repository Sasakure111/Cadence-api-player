"""会话记忆：按 session_id 保存完整对话线程（含 assistant 的 tool_calls 与
tool 结果），让多轮指代（如「播第二个」「这首歌讲了啥」）能命中上一轮的
搜索结果 / 当前歌曲，而不再丢上下文。

当前为进程内存储（本地单用户够用）。后续要做「长期记忆持久化 + 按需检索」，
把 load/save 换成 SQLite 实现、再加一个总结/检索层即可，调用方无需改动。
"""
import threading
from typing import Any

_LOCK = threading.Lock()
_SESSIONS: dict[str, list[dict[str, Any]]] = {}

# 保留最近多少个「用户回合」。固定在用户消息边界裁剪，保证
# assistant.tool_calls 与其对应的 tool 结果成对保留，不产生孤立 tool 消息
# （否则 OpenAI 兼容接口会直接报错）。
MAX_TURNS = 12


def load(session_id: str) -> list[dict[str, Any]]:
    """返回该会话已累积的消息线程副本（不含 system，由调用方每次新拼）。"""
    with _LOCK:
        return list(_SESSIONS.get(session_id, []))


def save(session_id: str, thread: list[dict[str, Any]]) -> None:
    with _LOCK:
        _SESSIONS[session_id] = _trim(list(thread))


def reset(session_id: str) -> None:
    with _LOCK:
        _SESSIONS.pop(session_id, None)


def _trim(thread: list[dict[str, Any]]) -> list[dict[str, Any]]:
    user_indices = [index for index, message in enumerate(thread) if message.get("role") == "user"]
    if len(user_indices) <= MAX_TURNS:
        return thread
    return thread[user_indices[-MAX_TURNS]:]
