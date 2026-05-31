from typing import Any
import json

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

from ai.provider import AiConfigError, chat_response, public_ai_config, stream_completion
from ai.tools import execute_tool, parse_arguments, tool_result_message
from ai.toolset import enabled_tools, groups_state, set_enabled
from store import conversation

router = APIRouter(prefix="/api/ai")

# 工具循环上限。生成歌单可能需要「搜索 → set_queue」多轮，给足余量。
MAX_TOOL_ROUNDS = 8
_LOOP_LIMIT_NOTICE = "（工具调用次数过多，请把请求拆简单一点再试。）"


@router.get("/config")
async def get_config() -> dict[str, object]:
    return {"ok": True, "config": public_ai_config()}


@router.get("/tools")
async def get_tools() -> dict[str, object]:
    return {"ok": True, "groups": groups_state()}


@router.post("/tools")
async def post_tools(request: Request):
    body = await _body(request)
    enabled = body.get("enabled")
    if not isinstance(enabled, list):
        return JSONResponse({"ok": False, "error": "Field 'enabled' must be a list of group ids."}, status_code=400)
    set_enabled(enabled)
    return {"ok": True, "groups": groups_state()}


@router.post("/chat")
async def post_chat(request: Request):
    body = await _body(request)
    user_message = str(body.get("message") or "").strip()
    if not user_message:
        return JSONResponse({"ok": False, "error": "Message is required."}, status_code=400)

    try:
        reply = await _run_chat(_session_id(body), user_message)
    except AiConfigError as exc:
        return JSONResponse({"ok": False, "error": str(exc), "config": public_ai_config()}, status_code=400)
    except Exception as exc:
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=502)
    return {"ok": True, "reply": reply, "config": public_ai_config()}


@router.post("/chat/stream")
async def post_chat_stream(request: Request):
    body = await _body(request)
    user_message = str(body.get("message") or "").strip()
    if not user_message:
        return JSONResponse({"ok": False, "error": "Message is required."}, status_code=400)
    if not public_ai_config().get("ready"):
        return JSONResponse(
            {"ok": False, "error": "AI is not configured (set AI_API_KEY / AI_BASE_URL / AI_MODEL).", "config": public_ai_config()},
            status_code=400,
        )

    session_id = _session_id(body)

    async def events():
        try:
            async for event in _stream_chat(session_id, user_message):
                yield event
        except AiConfigError as exc:
            yield _sse("error", {"error": str(exc), "config": public_ai_config()})
        except Exception as exc:
            yield _sse("error", {"error": str(exc)})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/reset")
async def post_reset(request: Request) -> dict[str, object]:
    body = await _body(request)
    conversation.reset(_session_id(body))
    return {"ok": True}


async def _body(request: Request) -> dict[str, Any]:
    try:
        data = await request.json()
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


def _session_id(body: dict[str, Any]) -> str:
    return str(body.get("session_id") or "default")


def _system_message() -> dict[str, Any]:
    return {
        "role": "system",
        "content": (
            "You are a concise, helpful music desktop assistant. Reply in the user's language. "
            "This conversation has memory: you can reference earlier search results, songs, lyrics, and actions "
            "from previous turns when the user refers to them (e.g. 'play the second one', 'what does this song mean'). "
            "Use tools when the user asks to play/search/control music, asks what is playing, "
            "asks for song interpretation/lyrics, or asks about listening habits/profile/recommendations. "
            "To build a mood/scene playlist, search for the songs you want, then call set_queue once with "
            "their song_ids (preferred) or search_terms to replace the queue and start playing the first track. "
            "Do not call play_search repeatedly to assemble a playlist. "
            "When the user asks about current time, date, timezone, or schedule context, call nm_system_time. "
            "Use Minecraft tools only when the user explicitly asks about Minecraft, MC, or the game server. "
            "For Minecraft world-changing actions, keep commands small and report the exact result returned by RCON. "
            "When the user asks about weather, call get_weather. If they do not specify a place, use the configured default location if available; otherwise ask for a city. "
            "For listening profile questions, call get_listening_profile before answering and explain that the "
            "profile is based on local play history. After a playback tool succeeds, briefly confirm the action."
        ),
    }


async def _run_chat(session_id: str, user_message: str) -> str:
    """非流式：在会话线程上跑工具循环并返回最终回复，不做多余的二次生成。"""
    thread = conversation.load(session_id)
    thread.append({"role": "user", "content": user_message})
    tools = enabled_tools()
    reply = _LOOP_LIMIT_NOTICE
    for _ in range(MAX_TOOL_ROUNDS):
        response = await chat_response([_system_message(), *thread], tools=tools)
        assistant_message = response.get("choices", [{}])[0].get("message", {})
        if not isinstance(assistant_message, dict):
            reply = ""
            break
        tool_calls = assistant_message.get("tool_calls") or []
        if not tool_calls:
            content = assistant_message.get("content")
            reply = content if isinstance(content, str) else ""
            thread.append({"role": "assistant", "content": reply})
            break
        thread.append(assistant_message)
        await _run_tool_calls(tool_calls, thread)
    else:
        thread.append({"role": "assistant", "content": reply})
    conversation.save(session_id, thread)
    return reply


async def _stream_chat(session_id: str, user_message: str):
    """流式：逐字流式输出最终回复；只在模型确实要调工具时多跑一轮，
    全程不重复生成。结束后把整轮（含工具调用与结果）写回会话记忆。"""
    thread = conversation.load(session_id)
    thread.append({"role": "user", "content": user_message})
    tools = enabled_tools()
    for _ in range(MAX_TOOL_ROUNDS):
        tool_calls: list[dict[str, Any]] = []
        round_text = ""
        async for event in stream_completion([_system_message(), *thread], tools=tools):
            if event["type"] == "content":
                round_text += event["text"]
                yield _sse("delta", {"delta": event["text"]})
            elif event["type"] == "tool_calls":
                tool_calls = event["calls"]
        if not tool_calls:
            thread.append({"role": "assistant", "content": round_text})
            conversation.save(session_id, thread)
            yield _sse("done", {"ok": True})
            return
        thread.append(_assistant_tool_message(tool_calls, round_text))
        await _run_tool_calls(tool_calls, thread)
    thread.append({"role": "assistant", "content": _LOOP_LIMIT_NOTICE})
    conversation.save(session_id, thread)
    yield _sse("delta", {"delta": _LOOP_LIMIT_NOTICE})
    yield _sse("done", {"ok": True})


async def _run_tool_calls(tool_calls: list[Any], messages: list[dict[str, Any]]) -> None:
    """执行一批 tool_calls，把结果作为 tool 消息追加到 messages。"""
    for call in tool_calls:
        if not isinstance(call, dict):
            continue
        function = call.get("function") or {}
        if not isinstance(function, dict):
            continue
        name = str(function.get("name") or "")
        arguments = parse_arguments(function.get("arguments"))
        result = await execute_tool(name, arguments)
        messages.append(tool_result_message(str(call.get("id") or name), name, result))


def _assistant_tool_message(tool_calls: list[dict[str, Any]], content: str = "") -> dict[str, Any]:
    """把流式拼好的 tool_calls 组装成回灌给模型的 assistant 消息。"""
    return {
        "role": "assistant",
        "content": content,
        "tool_calls": [
            {
                "id": call.get("id") or call["function"]["name"],
                "type": "function",
                "function": {
                    "name": call["function"]["name"],
                    "arguments": call["function"]["arguments"],
                },
            }
            for call in tool_calls
        ],
    }


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
