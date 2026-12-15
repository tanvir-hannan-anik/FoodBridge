"""Apache Airflow DAG: FoodBridge daily data pipeline.

    extract/warehouse (DuckDB) ─┐
    lakehouse (Delta)           ├─> train_waste_risk (sklearn) ─┐
    graph sync (Neo4j)          │   train_waste_mlp (PyTorch)   ├─> done
    archive sensors (MongoDB) ──┘   sensor_anomaly (IsolationForest)
                                    forecast_donations (Prophet / statsmodels)

Each training task publishes its model to FoodBridge (/api/v1/ml/models); the app uses the newest
version immediately. Set FOODBRIDGE_URL, FOODBRIDGE_API_TOKEN (admin, ml:publish), DATABASE_URL
(read-only role) and optionally NEO4J_* / MONGO_URI as Airflow variables or worker environment.
Runs at 02:00 Asia/Dhaka, after the day's deliveries are recorded.
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

import pendulum
from airflow.decorators import dag, task

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # data-platform/

SYNTHETIC = os.environ.get("FOODBRIDGE_SYNTHETIC", "false") == "true"


@dag(
    dag_id="foodbridge_data_pipeline",
    schedule="0 2 * * *",
    start_date=pendulum.datetime(2026, 1, 1, tz="Asia/Dhaka"),
    catchup=False,
    default_args={"retries": 2, "retry_delay": timedelta(minutes=10)},
    tags=["foodbridge", "ml", "warehouse"],
)
def foodbridge_data_pipeline():
    @task
    def load_warehouse() -> dict:
        from foodbridge_data.storage.warehouse_duckdb import load

        return load(SYNTHETIC)

    @task
    def load_lakehouse() -> dict:
        from foodbridge_data.storage.lakehouse_delta import run

        return run(SYNTHETIC)

    @task
    def sync_graph() -> int:
        if not os.environ.get("NEO4J_PASSWORD"):
            return 0  # optional store
        from foodbridge_data.storage.graph_neo4j import sync

        return sync()

    @task
    def archive_sensors() -> int:
        if not os.environ.get("MONGO_URI"):
            return 0
        from foodbridge_data.storage.nosql_mongo import archive_sensors as archive

        return archive(SYNTHETIC)

    @task
    def train_waste_risk() -> dict:
        from foodbridge_data.api import publish_model
        from foodbridge_data.ml.train_waste_risk import train

        payload, metrics = train(SYNTHETIC)
        publish_model("waste_risk", datetime.utcnow().strftime("%Y%m%d%H%M"), "scikit-learn LogisticRegression (Airflow)", payload, metrics)
        return metrics

    @task
    def train_waste_mlp() -> dict:
        from foodbridge_data.api import publish_model
        from foodbridge_data.ml.train_waste_mlp import train

        payload, metrics = train(SYNTHETIC)
        publish_model("waste_risk_mlp", datetime.utcnow().strftime("%Y%m%d%H%M"), "PyTorch MLP (Airflow)", payload, metrics)
        return metrics

    @task
    def learn_sensor_bands() -> dict:
        from foodbridge_data.api import publish_model
        from foodbridge_data.ml.sensor_anomaly import learn_bands

        payload, metrics = learn_bands(SYNTHETIC)
        if payload["devices"]:
            publish_model("sensor_anomaly", datetime.utcnow().strftime("%Y%m%d%H%M"), "scikit-learn IsolationForest (Airflow)", payload, metrics)
        return metrics

    @task
    def forecast_donations() -> dict:
        from foodbridge_data.api import publish_model
        from foodbridge_data.ml.forecast_donations import forecast

        payload, metrics, framework = forecast(SYNTHETIC)
        publish_model("donation_forecast", datetime.utcnow().strftime("%Y%m%d%H%M"), framework, payload, metrics)
        return metrics

    stores = [load_warehouse(), load_lakehouse(), sync_graph(), archive_sensors()]
    models = [train_waste_risk(), train_waste_mlp(), learn_sensor_bands(), forecast_donations()]
    for store in stores:
        store >> models


foodbridge_data_pipeline()
