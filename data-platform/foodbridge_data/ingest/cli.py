"""Batch intake CLI: parse local stock files in any supported format and send them to FoodBridge.

    python -m foodbridge_data.ingest.cli stock.xlsx shelf-photo.jpg voice-note.ogg [--dry-run]

Tabular files are parsed here and POSTed as items; text from PDFs, images (OCR), audio (Whisper)
and video (ffmpeg -> Whisper + OCR) is uploaded as a .txt file so the app's own extraction
(table detection, then AI extraction) turns it into rows.
"""

from __future__ import annotations

import argparse
import tempfile
from pathlib import Path

from ..api import add_inventory_items, import_inventory_file
from .parsers import normalise, parse_file


def ingest(path: Path, dry_run: bool) -> dict:
    parsed = parse_file(path)
    if isinstance(parsed, list):
        rows = normalise(parsed)
        return {"file": path.name, "rows": len(rows), "preview": rows[:3]} if dry_run else {"file": path.name, **add_inventory_items(rows)}
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as handle:
        handle.write(parsed)
    return {"file": path.name, **import_inventory_file(Path(handle.name), dry_run=dry_run)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    for path in args.files:
        print(ingest(path, args.dry_run))


if __name__ == "__main__":
    main()
