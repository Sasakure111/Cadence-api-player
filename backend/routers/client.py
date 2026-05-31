"""指令/状态桥。完全沿用原 music-client 的路径与返回结构，
MCP 的 nm_client_* 工具无需任何改动即可继续遥控前端。"""
import time
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from store.history import list_plays, record_play

router = APIRouter(prefix="/api/client")

# 单 worker 进程内的内存状态即可（本地单用户）。
COMMANDS: list[dict[str, Any]] = []
STATUS: dict[str, Any] = {"connected": False, "updated_at": None}
# recorded：当前这一遍是否已落库，避免「结束后状态反复上报」或「切歌」时重复记录。
LAST_PLAY_SNAPSHOT: dict[str, Any] = {"song": None, "current_time": 0, "recorded": False}

_CONTROL_ACTIONS = {"play_pause", "pause", "play", "next", "previous", "clear"}
# 进度回退超过该秒数视为「重播同一首」（单曲循环 / 手动重头播放）。
_RESTART_GAP_SECONDS = 3.0
# 距离结尾这么近即视为「自然播完」，用于补记队列最后一首。
# 前端在 ended 时会立即上报一次收尾快照；这里留 2s 余量兜底采样误差。
_END_NEAR_SECONDS = 2.0


def _add_command(command_type: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    command = {
        "id": COMMANDS[-1]["id"] + 1 if COMMANDS else 1,
        "type": command_type,
        "payload": payload or {},
        "created_at": time.time(),
    }
    COMMANDS.append(command)
    del COMMANDS[:-200]
    return command


async def _body(request: Request) -> dict[str, Any]:
    try:
        data = await request.json()
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


def _song_id(song: Any) -> str | None:
    if not isinstance(song, dict):
        return None
    value = song.get("id")
    return str(value) if value is not None and value != "" else None


def _seconds(value: Any) -> float:
    try:
        return max(0.0, float(value or 0))
    except (TypeError, ValueError):
        return 0.0


def _record_pass(song: Any, seconds: float) -> None:
    record_play(song, max(0, round(seconds * 1000)))
    LAST_PLAY_SNAPSHOT["recorded"] = True


def _begin_pass(song: Any, seconds: float) -> None:
    LAST_PLAY_SNAPSHOT["song"] = song
    LAST_PLAY_SNAPSHOT["current_time"] = seconds
    LAST_PLAY_SNAPSHOT["recorded"] = False


def _track_play(status: dict[str, Any]) -> None:
    """根据状态上报推断并落库一次「播放」。覆盖三类此前会漏记的情况：
    切歌、单曲循环/手动重播（进度回退）、队列最后一首自然播完。
    """
    previous_song = LAST_PLAY_SNAPSHOT.get("song")
    previous_id = _song_id(previous_song)
    previous_time = _seconds(LAST_PLAY_SNAPSHOT.get("current_time"))

    current_song = status.get("current_song")
    current_id = _song_id(current_song)
    current_time = _seconds(status.get("current_time"))
    duration = _seconds(status.get("duration"))

    # 切到了另一首：把上一首这一遍（若未记）落库，再为新歌开一遍。
    if current_id != previous_id:
        if previous_id and not LAST_PLAY_SNAPSHOT.get("recorded"):
            _record_pass(previous_song, previous_time)
        _begin_pass(current_song if current_id else None, current_time if current_id else 0.0)
        return

    if not current_id:
        return

    # 同一首但进度明显回退 → 上一遍结束、开始重播：先记上一遍，再开新一遍。
    if current_time + _RESTART_GAP_SECONDS < previous_time:
        if not LAST_PLAY_SNAPSHOT.get("recorded"):
            _record_pass(previous_song or current_song, previous_time)
        _begin_pass(current_song, current_time)
        return

    LAST_PLAY_SNAPSHOT["song"] = current_song
    LAST_PLAY_SNAPSHOT["current_time"] = current_time

    # 自然播放到结尾且尚未记录（队列最后一首没有后续切歌事件来触发）。
    if not LAST_PLAY_SNAPSHOT.get("recorded") and duration > 0 and current_time >= duration - _END_NEAR_SECONDS:
        _record_pass(current_song, current_time)


@router.get("/commands")
async def get_commands(since: int = 0) -> dict[str, Any]:
    return {
        "ok": True,
        "commands": [c for c in COMMANDS if c["id"] > since],
        "latest_id": COMMANDS[-1]["id"] if COMMANDS else since,
    }


@router.get("/status")
async def get_status() -> dict[str, Any]:
    return {"ok": True, "status": STATUS}


@router.post("/status")
async def post_status(request: Request) -> dict[str, Any]:
    body = await _body(request)
    _track_play(body)
    STATUS.clear()
    STATUS.update(body)
    STATUS["connected"] = True
    STATUS["updated_at"] = time.time()
    return {"ok": True, "status": STATUS}


@router.get("/history")
async def get_history(limit: int = 100) -> dict[str, Any]:
    return {"ok": True, "plays": list_plays(limit)}


@router.post("/play_song")
async def play_song(request: Request) -> dict[str, Any]:
    return {"ok": True, "command": _add_command("play_song", await _body(request))}


@router.post("/play_search")
async def play_search(request: Request) -> dict[str, Any]:
    return {"ok": True, "command": _add_command("play_search", await _body(request))}


@router.post("/control")
async def control(request: Request):
    body = await _body(request)
    action = body.get("action")
    if action not in _CONTROL_ACTIONS:
        return JSONResponse({"ok": False, "error": "Unsupported action."}, status_code=400)
    return {"ok": True, "command": _add_command("control", {"action": action})}
