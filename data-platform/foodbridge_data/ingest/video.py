"""Video intake: ffmpeg extracts the audio track (-> Whisper) and one frame every 5 s (-> OCR),
e.g. a phone video walking past shelves while reading out stock."""

from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path

from .ocr import ocr_image
from .speech import transcribe


def video_to_text(path: Path, every_seconds: int = 5) -> str:
    with tempfile.TemporaryDirectory() as tmp:
        audio, frames = Path(tmp) / "audio.wav", Path(tmp) / "frame-%03d.png"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "16000", str(audio)], check=True)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-vf", f"fps=1/{every_seconds}", str(frames)], check=True)
        spoken = transcribe(audio)
        seen = [ocr_image(p.read_bytes()).strip() for p in sorted(Path(tmp).glob("frame-*.png"))]
    return "\n".join([spoken, *[s for s in seen if s]])
