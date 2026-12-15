"""Speech-to-text with faster-whisper (local, private). Model size via WHISPER_MODEL (default small)."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def _model():
    from faster_whisper import WhisperModel

    return WhisperModel(os.environ.get("WHISPER_MODEL", "small"), device="auto", compute_type="int8")


def transcribe(path: Path) -> str:
    segments, _info = _model().transcribe(str(path), vad_filter=True)
    return " ".join(segment.text.strip() for segment in segments)
