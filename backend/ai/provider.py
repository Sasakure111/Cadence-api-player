from dataclasses import dataclass
from typing import Any, AsyncIterator

import json

import httpx

from config import settings


@dataclass(frozen=True)
class AiRuntimeConfig:
    provider: str
    base_url: str
    model: str
    timeout: float
    temperature: float
    max_tokens: int
    has_api_key: bool


def get_ai_config() -> AiRuntimeConfig:
    return AiRuntimeConfig(
        provider=settings.ai_provider,
        base_url=settings.ai_base_url,
        model=settings.ai_model,
        timeout=settings.ai_timeout,
        temperature=settings.ai_temperature,
        max_tokens=settings.ai_max_tokens,
        has_api_key=bool(settings.ai_api_key),
    )


def public_ai_config() -> dict[str, Any]:
    config = get_ai_config()
    return {
        "provider": config.provider,
        "base_url": config.base_url,
        "model": config.model,
        "timeout": config.timeout,
        "temperature": config.temperature,
        "max_tokens": config.max_tokens,
        "has_api_key": config.has_api_key,
        "ready": config.has_api_key and bool(config.base_url and config.model),
    }


class AiConfigError(RuntimeError):
    pass


async def chat_response(messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    config = _require_config()
    payload = _chat_payload(messages, stream=False)
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    async with httpx.AsyncClient(timeout=config.timeout) as client:
        response = await client.post(f"{config.base_url}/chat/completions", json=payload, headers=_headers())

    try:
        data = response.json()
    except ValueError as exc:
        raise RuntimeError(response.text[:500] or f"AI provider returned HTTP {response.status_code}.") from exc

    if response.status_code >= 400:
        message = _provider_error_message(data) or f"AI provider returned HTTP {response.status_code}."
        raise RuntimeError(message)
    return data


async def stream_completion(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]] | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """流式跑一次 completion。实时 yield 文本增量；若模型决定调工具，
    把流式拼接好的 tool_calls 在末尾一次性 yield 出来，由调用方执行后再续。

    事件形如 ``{"type": "content", "text": ...}`` 或 ``{"type": "tool_calls", "calls": [...]}``。
    """
    config = _require_config()
    payload = _chat_payload(messages, stream=True)
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"

    tool_calls: dict[int, dict[str, Any]] = {}
    async with httpx.AsyncClient(timeout=config.timeout) as client:
        async with client.stream(
            "POST",
            f"{config.base_url}/chat/completions",
            json=payload,
            headers=_headers(),
        ) as response:
            if response.status_code >= 400:
                text = await response.aread()
                try:
                    data = json.loads(text.decode("utf-8", errors="ignore"))
                    message = _provider_error_message(data)
                except ValueError:
                    message = text.decode("utf-8", errors="ignore")[:500]
                raise RuntimeError(message or f"AI provider returned HTTP {response.status_code}.")

            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line.removeprefix("data:").strip()
                if not data or data == "[DONE]":
                    continue
                try:
                    chunk = json.loads(data)
                except ValueError:
                    continue
                if not isinstance(chunk, dict):
                    continue
                choices = chunk.get("choices")
                if not isinstance(choices, list) or not choices:
                    continue
                delta = choices[0].get("delta") if isinstance(choices[0], dict) else None
                if not isinstance(delta, dict):
                    continue
                content = delta.get("content")
                if isinstance(content, str) and content:
                    yield {"type": "content", "text": content}
                for raw_call in delta.get("tool_calls") or []:
                    _merge_tool_call(tool_calls, raw_call)

    if tool_calls:
        calls = [tool_calls[index] for index in sorted(tool_calls)]
        yield {"type": "tool_calls", "calls": calls}


def _merge_tool_call(acc: dict[int, dict[str, Any]], raw_call: Any) -> None:
    """把分片到达的 tool_call delta 按 index 拼接成完整调用。"""
    if not isinstance(raw_call, dict):
        return
    index = raw_call.get("index") or 0
    entry = acc.setdefault(
        index,
        {"id": None, "type": "function", "function": {"name": "", "arguments": ""}},
    )
    if raw_call.get("id"):
        entry["id"] = raw_call["id"]
    function = raw_call.get("function")
    if isinstance(function, dict):
        if function.get("name"):
            entry["function"]["name"] += function["name"]
        if function.get("arguments"):
            entry["function"]["arguments"] += function["arguments"]


def _require_config() -> AiRuntimeConfig:
    config = get_ai_config()
    if not config.has_api_key:
        raise AiConfigError("AI_API_KEY is not configured.")
    if not config.base_url or not config.model:
        raise AiConfigError("AI_BASE_URL or AI_MODEL is not configured.")
    return config


def _chat_payload(messages: list[dict[str, Any]], stream: bool) -> dict[str, Any]:
    config = get_ai_config()
    return {
        "model": config.model,
        "messages": messages,
        "temperature": config.temperature,
        "max_tokens": config.max_tokens,
        "stream": stream,
    }


def _headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.ai_api_key}",
        "Content-Type": "application/json",
    }


def _provider_error_message(data: Any) -> str:
    if isinstance(data, dict):
        error = data.get("error")
        if isinstance(error, dict):
            message = error.get("message")
            if message:
                return str(message)
        for key in ("message", "msg", "error"):
            value = data.get(key)
            if isinstance(value, str) and value:
                return value
    return ""
