"""BPM 缓存：每首歌的全曲平均 BPM 只算一次，结果存这里永久复用。
分析在前端浏览器做（decodeAudioData 解码 + Worker 算），后端只当 key-value 仓库，
所以这里不引 numpy/librosa，保持后端轻量。表与听歌历史共用同一个 sqlite 文件。"""
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from config import settings

_LOCK = threading.Lock()


def init_bpm_db() -> None:
    settings.history_db.parent.mkdir(parents=True, exist_ok=True)
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS bpm_cache (
                song_id TEXT PRIMARY KEY,
                bpm REAL NOT NULL,
                beat_offset REAL NOT NULL DEFAULT 0,
                confidence REAL NOT NULL DEFAULT 0,
                computed_at TEXT NOT NULL
            )
            """
        )


def get_bpm(song_id: str) -> dict[str, Any] | None:
    if not song_id:
        return None
    with _connect() as conn:
        row = conn.execute(
            "SELECT song_id, bpm, beat_offset, confidence, computed_at FROM bpm_cache WHERE song_id = ?",
            (str(song_id),),
        ).fetchone()
    return dict(row) if row else None


def put_bpm(song_id: str, bpm: float, beat_offset: float, confidence: float) -> None:
    if not song_id or not bpm or bpm <= 0:
        return
    row = {
        "song_id": str(song_id),
        "bpm": float(bpm),
        "beat_offset": float(beat_offset or 0),
        "confidence": float(confidence or 0),
        "computed_at": datetime.now(timezone.utc).isoformat(),
    }
    with _LOCK:
        with _connect() as conn:
            # 覆盖写：换了更高质量的算法/重算时直接更新。
            conn.execute(
                """
                INSERT INTO bpm_cache (song_id, bpm, beat_offset, confidence, computed_at)
                VALUES (:song_id, :bpm, :beat_offset, :confidence, :computed_at)
                ON CONFLICT(song_id) DO UPDATE SET
                    bpm = excluded.bpm,
                    beat_offset = excluded.beat_offset,
                    confidence = excluded.confidence,
                    computed_at = excluded.computed_at
                """,
                row,
            )


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_db_path())
    conn.row_factory = sqlite3.Row
    return conn


def _db_path() -> Path:
    return settings.history_db
