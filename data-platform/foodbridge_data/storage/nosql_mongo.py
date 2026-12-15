"""NoSQL: MongoDB archive for semi-structured data — raw intake documents (as parsed, before
validation) and hourly sensor aggregates, kept for audits and model re-training.

    python -m foodbridge_data.storage.nosql_mongo archive-file stock.xlsx
    python -m foodbridge_data.storage.nosql_mongo archive-sensors [--synthetic]
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from pathlib import Path

from pymongo import MongoClient

from .. import extract
from ..config import MONGO_URI
from ..ingest.parsers import parse_file


def db():
    return MongoClient(MONGO_URI)["foodbridge"]


def archive_file(path: Path) -> str:
    parsed = parse_file(path)
    doc = {"file": path.name, "receivedAt": datetime.now(timezone.utc), "kind": "records" if isinstance(parsed, list) else "text", "content": parsed}
    return str(db().intake_raw.insert_one(doc).inserted_id)


def archive_sensors(synthetic: bool) -> int:
    df = extract.synthetic_sensor_hourly() if synthetic else extract.sensor_hourly()
    collection = db().sensor_hourly
    collection.create_index([("device_id", 1), ("hour", 1)], unique=True)
    for record in df.to_dict("records"):
        collection.update_one({"device_id": record["device_id"], "hour": record["hour"]}, {"$set": record}, upsert=True)
    return len(df)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["archive-file", "archive-sensors"])
    parser.add_argument("path", nargs="?", type=Path)
    parser.add_argument("--synthetic", action="store_true")
    args = parser.parse_args()
    print(archive_file(args.path) if args.command == "archive-file" else archive_sensors(args.synthetic))
