import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from config import settings

_LOCK = threading.Lock()


def init_history_db() -> None:
    settings.history_db.parent.mkdir(parents=True, exist_ok=True)
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS plays (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                song_id TEXT NOT NULL,
                name TEXT NOT NULL,
                artists TEXT NOT NULL,
                played_at TEXT NOT NULL,
                ms_played INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_plays_played_at ON plays (played_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_plays_song_id ON plays (song_id)")


def record_play(song: dict[str, Any], ms_played: int) -> dict[str, Any] | None:
    song_id = song.get("id")
    if song_id is None or song_id == "":
        return None

    row = {
        "song_id": str(song_id),
        "name": str(song.get("name") or f"Song {song_id}"),
        "artists": str(song.get("artists") or song.get("artist") or ""),
        "played_at": datetime.now(timezone.utc).isoformat(),
        "ms_played": max(0, int(ms_played or 0)),
    }
    with _LOCK:
        with _connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO plays (song_id, name, artists, played_at, ms_played)
                VALUES (:song_id, :name, :artists, :played_at, :ms_played)
                """,
                row,
            )
            row["id"] = cursor.lastrowid
    return row


def list_plays(limit: int = 100) -> list[dict[str, Any]]:
    limit = max(1, min(int(limit or 100), 500))
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT id, song_id, name, artists, played_at, ms_played
            FROM plays
            ORDER BY played_at DESC, id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_db_path())
    conn.row_factory = sqlite3.Row
    return conn


def _db_path() -> Path:
    return settings.history_db
