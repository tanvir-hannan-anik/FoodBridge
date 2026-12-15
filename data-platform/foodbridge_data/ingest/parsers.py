"""Stock-file parsers (Python twin of src/lib/intake/parsers.ts), for offline/batch intake.

Every parser returns a list of dicts (one per row, raw header names). normalise() maps headers to
FoodBridge's inventory fields so rows can be POSTed to /api/v1/inventory, where they are
validated again by inventoryRowSchema.
"""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path

HEADER_ALIASES = {
    "name": "name", "item": "name", "product": "name", "productname": "name", "description": "name", "food": "name", "itemname": "name",
    "sku": "sku", "code": "sku", "barcode": "sku",
    "category": "category", "type": "category", "group": "category",
    "quantity": "quantity", "qty": "quantity", "stock": "quantity", "amount": "quantity", "count": "quantity",
    "unit": "unit", "uom": "unit", "units": "unit",
    "price": "unitPrice", "unitprice": "unitPrice", "mrp": "unitPrice", "cost": "unitPrice",
    "expiry": "expiresAt", "expires": "expiresAt", "expiresat": "expiresAt", "expirydate": "expiresAt", "bestbefore": "expiresAt", "bbd": "expiresAt", "exp": "expiresAt", "useby": "expiresAt",
}


def _key(header: str) -> str | None:
    return HEADER_ALIASES.get("".join(ch for ch in header.lower() if ch.isalnum()))


def normalise(records: list[dict]) -> list[dict]:
    rows = []
    for record in records:
        row: dict = {}
        for header, value in record.items():
            field = _key(str(header))
            if field and field not in row and value not in (None, ""):
                row[field] = value.isoformat() if hasattr(value, "isoformat") else value
        if row.get("name"):
            row.setdefault("category", row["name"])  # the app guesses the category from the name
            rows.append(row)
    return rows


def parse_csv(text: str) -> list[dict]:
    dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    return list(csv.DictReader(io.StringIO(text), dialect=dialect))


def parse_json(text: str) -> list[dict]:
    data = json.loads(text)
    if isinstance(data, dict):
        data = next((v for v in data.values() if isinstance(v, list)), [data])
    return [d for d in data if isinstance(d, dict)]


def parse_xml(text: str) -> list[dict]:
    from xml.etree import ElementTree

    root = ElementTree.fromstring(text)
    parents = [el for el in root.iter() if len(el) and all(len(child) == 0 for child in el)]
    return [{child.tag: (child.text or "").strip() for child in el} | dict(el.attrib) for el in parents]


def parse_xlsx(path: Path) -> list[dict]:
    from openpyxl import load_workbook

    sheet = load_workbook(path, read_only=True, data_only=True).active
    rows = list(sheet.iter_rows(values_only=True))
    header = [str(h or "") for h in rows[0]]
    return [dict(zip(header, r)) for r in rows[1:] if any(c not in (None, "") for c in r)]


def parse_html(text: str) -> list[dict]:
    import pandas as pd

    return pd.read_html(io.StringIO(text))[0].to_dict("records")


def parse_markdown(text: str) -> list[dict]:
    lines = [l.strip().strip("|") for l in text.splitlines() if l.strip().startswith("|")]
    lines = [l for l in lines if not set(l.replace("|", "").strip()) <= set(":- ")]
    cells = [[c.strip() for c in l.split("|")] for l in lines]
    return [dict(zip(cells[0], r)) for r in cells[1:]] if cells else []


def parse_pdf(path: Path) -> str:
    """Text of a PDF (tables inside become text lines; the app's table detection reads them)."""
    from pypdf import PdfReader

    return "\n".join(page.extract_text() or "" for page in PdfReader(str(path)).pages)


def parse_file(path: Path) -> list[dict] | str:
    """Records for tabular formats, plain text for PDFs/images/audio/video (sent to the app)."""
    suffix = path.suffix.lower()
    if suffix in {".csv", ".tsv", ".txt"}:
        return parse_csv(path.read_text(encoding="utf-8-sig"))
    if suffix == ".json":
        return parse_json(path.read_text(encoding="utf-8"))
    if suffix == ".xml":
        return parse_xml(path.read_text(encoding="utf-8"))
    if suffix == ".xlsx":
        return parse_xlsx(path)
    if suffix in {".html", ".htm"}:
        return parse_html(path.read_text(encoding="utf-8"))
    if suffix == ".md":
        return parse_markdown(path.read_text(encoding="utf-8"))
    if suffix == ".pdf":
        return parse_pdf(path)
    if suffix in {".jpg", ".jpeg", ".png", ".webp"}:
        from .ocr import ocr_image

        return ocr_image(path.read_bytes())
    if suffix in {".mp3", ".m4a", ".wav", ".ogg", ".webm"}:
        from .speech import transcribe

        return transcribe(path)
    if suffix in {".mp4", ".mov", ".mkv"}:
        from .video import video_to_text

        return video_to_text(path)
    raise ValueError(f"Unsupported file type: {suffix}")
