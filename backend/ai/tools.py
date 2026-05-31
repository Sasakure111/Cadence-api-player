import json
from collections import Counter
from datetime import datetime, timezone
import time
from typing import Any

from ai.minecraft import command_result
from ai.weather import get_weather as fetch_weather
from routers import client as client_bridge
from store.history import list_plays
from upstream import ncm_get

TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_songs",
            "description": "Search NetEase Cloud Music songs by keywords.",
            "parameters": {
                "type": "object",
                "properties": {
                    "keywords": {"type": "string"},
                    "limit": {"type": "integer", "minimum": 1, "maximum": 10, "default": 5},
                },
                "required": ["keywords"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "play_search",
            "description": "Search for a song and enqueue the best match for playback.",
            "parameters": {
                "type": "object",
                "properties": {
                    "keywords": {"type": "string"},
                    "pick_index": {"type": "integer", "minimum": 0, "maximum": 9, "default": 0},
                },
                "required": ["keywords"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "set_queue",
            "description": (
                "Replace the whole play queue with multiple songs and start playing the first one. "
                "Use this for mood/scene playlists instead of calling play_search repeatedly. "
                "Provide song_ids (preferred, taken from search_songs results) or search_terms "
                "(one keyword string per song, each resolved to its best match)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "song_ids": {
                        "type": "array",
                        "items": {"type": ["integer", "string"]},
                        "description": "NetEase song ids, in the desired play order.",
                    },
                    "search_terms": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Fallback when ids are unknown: one search keyword per song.",
                    },
                    "start_playing": {"type": "boolean", "default": True},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "control_playback",
            "description": "Control the desktop player.",
            "parameters": {
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": ["play_pause", "pause", "play", "next", "previous", "clear"],
                    }
                },
                "required": ["action"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_now_playing",
            "description": "Get current desktop player status and the current song.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_lyric",
            "description": "Get lyrics for a song. If song_id is omitted, use the current song.",
            "parameters": {
                "type": "object",
                "properties": {"song_id": {"type": "string"}},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_play_history",
            "description": "Read recent local play history from SQLite for listening analysis.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "minimum": 1, "maximum": 200, "default": 80},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_listening_profile",
            "description": "Compute a compact listening profile from local play history: favorite artists, repeated songs, total plays, and listening time.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "minimum": 20, "maximum": 300, "default": 120},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "nm_system_time",
            "description": "Read the real local system time and timezone, matching the NetEase Music MCP nm_system_time tool shape.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_test_connection",
            "description": "Check whether the Minecraft RCON connection works.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_command",
            "description": "Run a Minecraft server command through RCON. Use only for explicit Minecraft requests.",
            "parameters": {
                "type": "object",
                "properties": {"command": {"type": "string"}},
                "required": ["command"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_say",
            "description": "Send a server chat message visible in Minecraft.",
            "parameters": {
                "type": "object",
                "properties": {"message": {"type": "string"}},
                "required": ["message"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_list",
            "description": "List online Minecraft players.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_time_set",
            "description": "Set Minecraft world time, e.g. day, night, noon, midnight, or a tick value.",
            "parameters": {
                "type": "object",
                "properties": {"value": {"type": "string", "default": "day"}},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_weather",
            "description": "Set Minecraft weather to clear, rain, or thunder.",
            "parameters": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "enum": ["clear", "rain", "thunder"], "default": "clear"},
                    "duration_seconds": {"type": "integer"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_give",
            "description": "Give an item to a Minecraft player, e.g. item=minecraft:diamond.",
            "parameters": {
                "type": "object",
                "properties": {
                    "player": {"type": "string"},
                    "item": {"type": "string"},
                    "count": {"type": "integer", "minimum": 1, "maximum": 6400, "default": 1},
                },
                "required": ["player", "item"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_tp",
            "description": "Teleport a Minecraft player to absolute coordinates.",
            "parameters": {
                "type": "object",
                "properties": {
                    "player": {"type": "string"},
                    "x": {"type": "number"},
                    "y": {"type": "number"},
                    "z": {"type": "number"},
                },
                "required": ["player", "x", "y", "z"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_setblock",
            "description": "Place one Minecraft block at absolute coordinates.",
            "parameters": {
                "type": "object",
                "properties": {
                    "x": {"type": "integer"},
                    "y": {"type": "integer"},
                    "z": {"type": "integer"},
                    "block": {"type": "string", "default": "minecraft:stone"},
                },
                "required": ["x", "y", "z"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "mc_fill",
            "description": "Fill a small rectangular Minecraft region with one block type.",
            "parameters": {
                "type": "object",
                "properties": {
                    "x1": {"type": "integer"},
                    "y1": {"type": "integer"},
                    "z1": {"type": "integer"},
                    "x2": {"type": "integer"},
                    "y2": {"type": "integer"},
                    "z2": {"type": "integer"},
                    "block": {"type": "string", "default": "minecraft:glass"},
                },
                "required": ["x1", "y1", "z1", "x2", "y2", "z2"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_weather",
            "description": "Get current weather and a short forecast for a city or configured default location using Open-Meteo.",
            "parameters": {
                "type": "object",
                "properties": {
                    "location": {
                        "type": "string",
                        "description": "City or place name, e.g. Shanghai, Beijing, New York. Leave empty only if default location is configured.",
                    },
                    "forecast_days": {"type": "integer", "minimum": 1, "maximum": 7, "default": 3},
                },
            },
        },
    },
]


async def execute_tool(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    if name == "search_songs":
        return {"ok": True, "songs": await search_songs(str(arguments.get("keywords") or ""), int(arguments.get("limit") or 5))}
    if name == "play_search":
        return await play_search(str(arguments.get("keywords") or ""), int(arguments.get("pick_index") or 0))
    if name == "set_queue":
        return await set_queue(
            arguments.get("song_ids"),
            arguments.get("search_terms"),
            bool(arguments.get("start_playing", True)),
        )
    if name == "control_playback":
        action = str(arguments.get("action") or "")
        if action not in client_bridge._CONTROL_ACTIONS:
            return {"ok": False, "error": f"Unsupported action: {action}"}
        command = client_bridge._add_command("control", {"action": action})
        return {"ok": True, "command": command}
    if name == "get_now_playing":
        return {"ok": True, "status": client_bridge.STATUS}
    if name == "get_lyric":
        return await get_lyric(arguments.get("song_id"))
    if name == "get_play_history":
        return get_play_history(int(arguments.get("limit") or 80))
    if name == "get_listening_profile":
        return get_listening_profile(int(arguments.get("limit") or 120))
    if name == "nm_system_time":
        return nm_system_time()
    if name.startswith("mc_"):
        return execute_minecraft_tool(name, arguments)
    if name == "get_weather":
        return await fetch_weather(str(arguments.get("location") or ""), int(arguments.get("forecast_days") or 3))
    return {"ok": False, "error": f"Unknown tool: {name}"}


async def search_songs(keywords: str, limit: int = 5) -> list[dict[str, Any]]:
    keywords = keywords.strip()
    if not keywords:
        return []
    limit = max(1, min(limit, 10))
    response = await ncm_get("/search", {"keywords": keywords, "limit": limit, "type": 1})
    data = response.json()
    songs = data.get("result", {}).get("songs", []) if isinstance(data, dict) else []
    return [_compact_song(song) for song in songs[:limit] if isinstance(song, dict)]


async def play_search(keywords: str, pick_index: int = 0) -> dict[str, Any]:
    songs = await search_songs(keywords, limit=max(5, pick_index + 1))
    if not songs:
        return {"ok": False, "error": f"No songs found for {keywords}."}
    index = max(0, min(pick_index, len(songs) - 1))
    song = songs[index]
    command = client_bridge._add_command("play_song", song)
    return {"ok": True, "song": song, "command": command}


async def set_queue(song_ids: Any = None, search_terms: Any = None, start_playing: bool = True) -> dict[str, Any]:
    songs: list[dict[str, Any]] = []

    if isinstance(song_ids, list) and song_ids:
        ids = [str(value).strip() for value in song_ids if str(value).strip()][:50]
        if ids:
            response = await ncm_get("/song/detail", {"ids": ",".join(ids)})
            data = response.json()
            raw = data.get("songs", []) if isinstance(data, dict) else []
            by_id = {
                str(song.get("id")): _compact_song(song)
                for song in raw
                if isinstance(song, dict) and song.get("id") is not None
            }
            songs = [by_id[song_id] for song_id in ids if song_id in by_id]

    if not songs and isinstance(search_terms, list):
        for term in list(search_terms)[:50]:
            found = await search_songs(str(term), limit=1)
            if found:
                songs.append(found[0])

    if not songs:
        return {"ok": False, "error": "No songs could be resolved for the queue."}

    command = client_bridge._add_command("set_queue", {"songs": songs, "start_playing": bool(start_playing)})
    return {"ok": True, "count": len(songs), "songs": songs, "command": command}


async def get_lyric(song_id: Any = None) -> dict[str, Any]:
    target_id = song_id
    if not target_id:
        current_song = client_bridge.STATUS.get("current_song")
        if isinstance(current_song, dict):
            target_id = current_song.get("id")
    if not target_id:
        return {"ok": False, "error": "No current song."}
    response = await ncm_get("/lyric", {"id": target_id})
    data = response.json()
    lyric = ""
    translation = ""
    if isinstance(data, dict):
        lyric = data.get("lrc", {}).get("lyric") or data.get("yrc", {}).get("lyric") or ""
        translation = data.get("tlyric", {}).get("lyric") or ""
    return {
        "ok": True,
        "song_id": str(target_id),
        "lyric": lyric or "No lyric available.",
        # 中文翻译（如有），供「歌曲解读」时对照原词。
        "translation": translation,
    }


def get_play_history(limit: int = 80) -> dict[str, Any]:
    limit = max(1, min(limit, 200))
    plays = list_plays(limit)
    return {"ok": True, "count": len(plays), "plays": plays}


def get_listening_profile(limit: int = 120) -> dict[str, Any]:
    limit = max(20, min(limit, 300))
    plays = list_plays(limit)
    if not plays:
        return {
            "ok": True,
            "count": 0,
            "summary": "No local play history yet.",
            "top_artists": [],
            "top_songs": [],
            "recent": [],
            "total_ms_played": 0,
        }

    artist_counter: Counter[str] = Counter()
    song_counter: Counter[str] = Counter()
    song_meta: dict[str, dict[str, Any]] = {}
    total_ms = 0
    skipped = 0

    for play in plays:
        ms_played = int(play.get("ms_played") or 0)
        total_ms += ms_played
        if ms_played < 30_000:
            skipped += 1

        song_id = str(play.get("song_id") or "")
        song_key = song_id or f"{play.get('name')}::{play.get('artists')}"
        song_counter[song_key] += 1
        song_meta[song_key] = {
            "song_id": song_id,
            "name": play.get("name"),
            "artists": play.get("artists"),
        }
        for artist in _split_artists(str(play.get("artists") or "")):
            artist_counter[artist] += 1

    top_songs = [
        {**song_meta[key], "plays": count}
        for key, count in song_counter.most_common(10)
    ]
    top_artists = [
        {"name": artist, "plays": count}
        for artist, count in artist_counter.most_common(10)
    ]
    recent = [
        {
            "song_id": play.get("song_id"),
            "name": play.get("name"),
            "artists": play.get("artists"),
            "played_at": play.get("played_at"),
            "ms_played": play.get("ms_played"),
        }
        for play in plays[:12]
    ]

    return {
        "ok": True,
        "count": len(plays),
        "total_ms_played": total_ms,
        "approx_minutes_played": round(total_ms / 60_000, 1),
        "short_play_count": skipped,
        "completion_signal": "plays under 30 seconds are counted as likely skips",
        "top_artists": top_artists,
        "top_songs": top_songs,
        "recent": recent,
    }


def nm_system_time() -> dict[str, Any]:
    local_now = datetime.now().astimezone()
    utc_now = local_now.astimezone(timezone.utc)
    return {
        "ok": True,
        "local_iso": local_now.isoformat(),
        "utc_iso": utc_now.isoformat(),
        "timezone_name": local_now.tzname() or time.tzname[0],
        "utc_offset_seconds": int((local_now.utcoffset() or timezone.utc.utcoffset(local_now)).total_seconds()),
        "unix_timestamp": local_now.timestamp(),
    }


def execute_minecraft_tool(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    if name == "mc_test_connection":
        return command_result("list")
    if name == "mc_command":
        return command_result(str(arguments.get("command") or ""))
    if name == "mc_say":
        return command_result(f"say {arguments.get('message') or ''}")
    if name == "mc_list":
        return command_result("list")
    if name == "mc_time_set":
        return command_result(f"time set {arguments.get('value') or 'day'}")
    if name == "mc_weather":
        kind = str(arguments.get("kind") or "clear")
        if kind not in {"clear", "rain", "thunder"}:
            return {"ok": False, "error": "kind must be one of: clear, rain, thunder"}
        duration = arguments.get("duration_seconds")
        suffix = f" {int(duration)}" if duration is not None else ""
        return command_result(f"weather {kind}{suffix}")
    if name == "mc_give":
        count = max(1, min(int(arguments.get("count") or 1), 6400))
        return command_result(f"give {arguments.get('player') or ''} {arguments.get('item') or ''} {count}")
    if name == "mc_tp":
        return command_result(
            f"tp {arguments.get('player') or ''} "
            f"{float(arguments.get('x') or 0):g} {float(arguments.get('y') or 0):g} {float(arguments.get('z') or 0):g}"
        )
    if name == "mc_setblock":
        return command_result(
            f"setblock {int(arguments.get('x') or 0)} {int(arguments.get('y') or 0)} "
            f"{int(arguments.get('z') or 0)} {arguments.get('block') or 'minecraft:stone'}"
        )
    if name == "mc_fill":
        x1 = int(arguments.get("x1") or 0)
        y1 = int(arguments.get("y1") or 0)
        z1 = int(arguments.get("z1") or 0)
        x2 = int(arguments.get("x2") or 0)
        y2 = int(arguments.get("y2") or 0)
        z2 = int(arguments.get("z2") or 0)
        volume = (abs(x2 - x1) + 1) * (abs(y2 - y1) + 1) * (abs(z2 - z1) + 1)
        if volume > 4096:
            return {"ok": False, "error": "Refusing to fill more than 4096 blocks from AI tool call.", "volume": volume}
        return command_result(f"fill {x1} {y1} {z1} {x2} {y2} {z2} {arguments.get('block') or 'minecraft:glass'}")
    return {"ok": False, "error": f"Unknown Minecraft tool: {name}"}


def tool_result_message(tool_call_id: str, name: str, result: dict[str, Any]) -> dict[str, str]:
    return {
        "role": "tool",
        "tool_call_id": tool_call_id,
        "name": name,
        "content": json.dumps(result, ensure_ascii=False),
    }


def parse_arguments(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if not isinstance(raw, str) or not raw.strip():
        return {}
    try:
        value = json.loads(raw)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def _compact_song(song: dict[str, Any]) -> dict[str, Any]:
    album = song.get("album") or song.get("al") or {}
    artists = song.get("artists") or song.get("ar") or []
    artist_names = " / ".join(str(artist.get("name")) for artist in artists if isinstance(artist, dict) and artist.get("name"))
    return {
        "id": song.get("id"),
        "name": song.get("name") or "",
        "artists": artist_names or "Unknown artist",
        "album": album.get("name") if isinstance(album, dict) else "Unknown album",
        "picUrl": album.get("picUrl") if isinstance(album, dict) else None,
        "durationMs": song.get("duration") or song.get("dt"),
    }


def _split_artists(value: str) -> list[str]:
    names: list[str] = []
    for chunk in value.replace("、", "/").replace(",", "/").split("/"):
        name = chunk.strip()
        if name:
            names.append(name)
    return names or ["Unknown artist"]
