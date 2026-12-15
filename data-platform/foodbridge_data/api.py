"""Minimal client for the FoodBridge REST API v1 (Bearer personal API token)."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from .config import FOODBRIDGE_API_TOKEN, FOODBRIDGE_URL


def _client() -> httpx.Client:
    if not FOODBRIDGE_API_TOKEN.startswith("fbk_"):
        raise SystemExit("Set FOODBRIDGE_API_TOKEN (Profile -> API tokens in FoodBridge).")
    return httpx.Client(base_url=FOODBRIDGE_URL, headers={"Authorization": f"Bearer {FOODBRIDGE_API_TOKEN}"}, timeout=60)


def _ok(response: httpx.Response) -> Any:
    if response.status_code >= 400:
        raise RuntimeError(f"FoodBridge API {response.status_code}: {response.text[:400]}")
    return response.json()


def publish_model(name: str, version: str, framework: str, payload: dict, metrics: dict[str, float] | None = None) -> Any:
    """POST /api/v1/ml/models (admin token, scope ml:publish). The app validates the payload and
    uses the newest version for inference straight away."""
    body = {"name": name, "version": version, "framework": framework, "trainedAt": datetime.now(timezone.utc).isoformat(), "metrics": metrics or {}, "payload": payload}
    with _client() as client:
        return _ok(client.post("/api/v1/ml/models", json=body))


def add_inventory_items(items: list[dict]) -> Any:
    """POST /api/v1/inventory {items: [...]} (donor token, scope inventory:write)."""
    with _client() as client:
        return _ok(client.post("/api/v1/inventory", json={"items": items}))


def import_inventory_file(path: Path, dry_run: bool = False) -> Any:
    """POST /api/v1/inventory/import (multipart) — the app parses the file itself."""
    with _client() as client, path.open("rb") as handle:
        return _ok(client.post("/api/v1/inventory/import", params={"dryRun": "1"} if dry_run else None, files={"file": (path.name, handle)}))


def post_readings(device_key: str, readings: list[dict]) -> Any:
    """POST /api/iot/readings with the sensor's own key (X-Device-Key: fbd_...)."""
    response = httpx.post(f"{FOODBRIDGE_URL}/api/iot/readings", headers={"X-Device-Key": device_key}, json={"readings": readings}, timeout=30)
    return _ok(response)
