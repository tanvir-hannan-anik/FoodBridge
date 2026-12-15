"""OCR + speech-to-text microservice used by the app (OCR_SERVICE_URL / WHISPER_SERVER_URL).

    POST /ocr         multipart "file" (image)  -> {"text": ...}   Tesseract eng+ben
    POST /transcribe  multipart "file" (audio)  -> {"text": ...}   faster-whisper
    GET  /health

    uvicorn foodbridge_data.services.ocr_stt_service:app --port 8090
Then set OCR_SERVICE_URL=http://localhost:8090 and WHISPER_SERVER_URL=http://localhost:8090/transcribe in the app.
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile

from ..ingest.ocr import ocr_image
from ..ingest.speech import transcribe

MAX_BYTES = 10 * 1024 * 1024
app = FastAPI(title="FoodBridge OCR + speech-to-text")


async def _read(file: UploadFile) -> bytes:
    data = await file.read()
    if not data or len(data) > MAX_BYTES:
        raise HTTPException(413, "File missing or larger than 10 MB.")
    return data


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/ocr")
async def ocr(file: UploadFile = File(...)) -> dict:
    return {"text": ocr_image(await _read(file))}


@app.post("/transcribe")
async def stt(file: UploadFile = File(...)) -> dict:
    data = await _read(file)
    with tempfile.NamedTemporaryFile(suffix=Path(file.filename or "audio").suffix or ".ogg", delete=False) as handle:
        handle.write(data)
    try:
        return {"text": transcribe(Path(handle.name))}
    finally:
        Path(handle.name).unlink(missing_ok=True)
