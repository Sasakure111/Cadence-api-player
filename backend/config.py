"""后端配置。本地私用，全部从环境变量取，给合理默认值即可。"""
import os
from pathlib import Path


def _load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file(Path(__file__).resolve().parent / ".env")
_load_env_file(Path(__file__).resolve().parents[1] / ".env")
_load_env_file(Path(__file__).resolve().parents[2] / "minecraft-rcon-mcp" / ".env")


class Settings:
    def __init__(self) -> None:
        self.host = os.getenv("PLAYER_BACKEND_HOST", "127.0.0.1")
        # 默认 8848，与原 music-client 一致，MCP 的 nm_client_* 无需改动。
        self.port = int(os.getenv("PLAYER_BACKEND_PORT", "8848"))
        # 底层网易云引擎 api-enhanced。
        self.api_base = os.getenv("NETEASE_API_BASE_URL", "http://127.0.0.1:3000").rstrip("/")
        self.timeout = float(os.getenv("NETEASE_API_TIMEOUT", "12"))
        # 登录态共享文件：与 netease-music-mcp 共用同一份 cookie。
        # backend 位于 worker/api-player/backend，cookie 在 worker/netease-music-mcp/。
        default_cookie = (
            Path(__file__).resolve().parents[2] / "netease-music-mcp" / "netease_cookie.txt"
        )
        self.cookie_file = Path(os.getenv("NETEASE_COOKIE_FILE", str(default_cookie)))
        self.history_db = Path(
            os.getenv("PLAYER_HISTORY_DB", str(Path(__file__).resolve().parent / "player_history.sqlite3"))
        )
        # AI 工具分组开关的持久化文件（前端面板可改，重启后保留）。
        self.ai_tools_file = Path(
            os.getenv("AI_TOOLS_FILE", str(Path(__file__).resolve().parent / "ai_tools.json"))
        )
        self.ai_provider = os.getenv("AI_PROVIDER", "openai-compatible")
        self.ai_base_url = os.getenv("AI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        self.ai_api_key = os.getenv("AI_API_KEY", "")
        self.ai_model = os.getenv("AI_MODEL", "gpt-4.1-mini")
        self.ai_timeout = float(os.getenv("AI_TIMEOUT", "60"))
        self.ai_temperature = float(os.getenv("AI_TEMPERATURE", "0.7"))
        self.ai_max_tokens = int(os.getenv("AI_MAX_TOKENS", "1500"))
        self.mc_rcon_host = os.getenv("MC_RCON_HOST", "127.0.0.1")
        self.mc_rcon_port = int(os.getenv("MC_RCON_PORT", "25575"))
        self.mc_rcon_password = os.getenv("MC_RCON_PASSWORD", "")
        self.mc_rcon_timeout = float(os.getenv("MC_RCON_TIMEOUT", "5"))
        self.mc_rcon_allow_dangerous = os.getenv("MC_RCON_ALLOW_DANGEROUS", "false").lower() in {
            "1",
            "true",
            "yes",
            "on",
        }
        self.weather_default_location = os.getenv("WEATHER_DEFAULT_LOCATION", "")
        self.weather_timeout = float(os.getenv("WEATHER_TIMEOUT", "10"))


settings = Settings()
