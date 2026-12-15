"""Settings from the environment (see data-platform/.env.example)."""

import os
from pathlib import Path

FOODBRIDGE_URL = os.environ.get("FOODBRIDGE_URL", "http://localhost:3000").rstrip("/")
FOODBRIDGE_API_TOKEN = os.environ.get("FOODBRIDGE_API_TOKEN", "")  # admin token with ml:publish to publish models
DATABASE_URL = os.environ.get("DATABASE_URL", "")  # read-only Postgres role for the analytics_* views
DATA_DIR = Path(os.environ.get("FOODBRIDGE_DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
WAREHOUSE_PATH = DATA_DIR / "warehouse.duckdb"
LAKEHOUSE_PATH = DATA_DIR / "lakehouse"
NEO4J_URI = os.environ.get("NEO4J_URI", "bolt://localhost:7687")
NEO4J_USER = os.environ.get("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.environ.get("NEO4J_PASSWORD", "")
MONGO_URI = os.environ.get("MONGO_URI", "mongodb://localhost:27017")
MQTT_URL = os.environ.get("MQTT_URL", "mqtt://localhost:1883")

DATA_DIR.mkdir(parents=True, exist_ok=True)
