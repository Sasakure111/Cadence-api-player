from typing import Any

import httpx

from config import settings

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

WEATHER_CODES = {
    0: "clear sky",
    1: "mainly clear",
    2: "partly cloudy",
    3: "overcast",
    45: "fog",
    48: "depositing rime fog",
    51: "light drizzle",
    53: "moderate drizzle",
    55: "dense drizzle",
    56: "light freezing drizzle",
    57: "dense freezing drizzle",
    61: "slight rain",
    63: "moderate rain",
    65: "heavy rain",
    66: "light freezing rain",
    67: "heavy freezing rain",
    71: "slight snow fall",
    73: "moderate snow fall",
    75: "heavy snow fall",
    77: "snow grains",
    80: "slight rain showers",
    81: "moderate rain showers",
    82: "violent rain showers",
    85: "slight snow showers",
    86: "heavy snow showers",
    95: "thunderstorm",
    96: "thunderstorm with slight hail",
    99: "thunderstorm with heavy hail",
}


async def get_weather(location: str = "", forecast_days: int = 3) -> dict[str, Any]:
    query = (location or settings.weather_default_location).strip()
    if not query:
        return {
            "ok": False,
            "error": "No location provided. Set WEATHER_DEFAULT_LOCATION or ask with a city name.",
        }
    forecast_days = max(1, min(int(forecast_days or 3), 7))

    async with httpx.AsyncClient(timeout=settings.weather_timeout, trust_env=False) as client:
        try:
            place = await _geocode(client, query)
            if not place:
                return {"ok": False, "error": f"Location not found: {query}"}
            forecast = await _forecast(client, place, forecast_days)
        except Exception as exc:
            return {"ok": False, "error": f"Weather API request failed: {exc}", "location_query": query}
    return {"ok": True, "location": place, **forecast}


async def _geocode(client: httpx.AsyncClient, query: str) -> dict[str, Any] | None:
    response = await client.get(
        GEOCODING_URL,
        params={"name": query, "count": 1, "language": "zh", "format": "json"},
    )
    response.raise_for_status()
    data = response.json()
    results = data.get("results") if isinstance(data, dict) else None
    if not isinstance(results, list) or not results:
        return None
    result = results[0]
    if not isinstance(result, dict):
        return None
    return {
        "name": result.get("name"),
        "country": result.get("country"),
        "admin1": result.get("admin1"),
        "latitude": result.get("latitude"),
        "longitude": result.get("longitude"),
        "timezone": result.get("timezone") or "auto",
    }


async def _forecast(client: httpx.AsyncClient, place: dict[str, Any], forecast_days: int) -> dict[str, Any]:
    response = await client.get(
        FORECAST_URL,
        params={
            "latitude": place["latitude"],
            "longitude": place["longitude"],
            "current": ",".join(
                [
                    "temperature_2m",
                    "relative_humidity_2m",
                    "apparent_temperature",
                    "precipitation",
                    "weather_code",
                    "wind_speed_10m",
                    "wind_direction_10m",
                    "wind_gusts_10m",
                    "is_day",
                ]
            ),
            "daily": ",".join(
                [
                    "weather_code",
                    "temperature_2m_max",
                    "temperature_2m_min",
                    "precipitation_sum",
                    "precipitation_probability_max",
                    "wind_speed_10m_max",
                ]
            ),
            "forecast_days": forecast_days,
            "timezone": "auto",
        },
    )
    response.raise_for_status()
    data = response.json()
    current = data.get("current", {}) if isinstance(data, dict) else {}
    daily = data.get("daily", {}) if isinstance(data, dict) else {}
    return {
        "timezone": data.get("timezone") if isinstance(data, dict) else None,
        "current": _with_description(current),
        "daily": _daily_rows(daily),
        "source": "Open-Meteo",
    }


def _with_description(current: Any) -> dict[str, Any]:
    if not isinstance(current, dict):
        return {}
    result = dict(current)
    code = result.get("weather_code")
    if code is not None:
        result["weather_description"] = WEATHER_CODES.get(int(code), f"weather code {code}")
    return result


def _daily_rows(daily: Any) -> list[dict[str, Any]]:
    if not isinstance(daily, dict):
        return []
    times = daily.get("time") or []
    rows: list[dict[str, Any]] = []
    for index, day in enumerate(times):
        code = _daily_value(daily, "weather_code", index)
        rows.append(
            {
                "date": day,
                "weather_code": code,
                "weather_description": WEATHER_CODES.get(int(code), f"weather code {code}") if code is not None else None,
                "temperature_max_c": _daily_value(daily, "temperature_2m_max", index),
                "temperature_min_c": _daily_value(daily, "temperature_2m_min", index),
                "precipitation_sum_mm": _daily_value(daily, "precipitation_sum", index),
                "precipitation_probability_max_percent": _daily_value(daily, "precipitation_probability_max", index),
                "wind_speed_max_kmh": _daily_value(daily, "wind_speed_10m_max", index),
            }
        )
    return rows


def _daily_value(daily: dict[str, Any], key: str, index: int) -> Any:
    values = daily.get(key)
    if isinstance(values, list) and index < len(values):
        return values[index]
    return None
