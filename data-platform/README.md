# FoodBridge data platform

This package holds the offline Python side of FoodBridge: data ingestion, storage layers, model training and orchestration. The Next.js app stays the system of record and runs inference. This package talks to it only through the REST API v1 (personal API token) or through read-only, PII-free analytics views.

```
data-platform/
  foodbridge_data/
    config.py, api.py, extract.py      settings, REST client, data extraction (+ labelled synthetic demo data)
    ingest/   parsers.py               CSV, TSV, JSON, XML, XLSX, HTML, Markdown, PDF
              ocr.py / speech.py       Tesseract OCR (eng+ben) / faster-whisper speech-to-text
              video.py                 ffmpeg → audio (Whisper) + frames (OCR)
              email_poller.py          IMAP → /api/integrations/email
              cli.py                   batch intake → /api/v1/inventory
    iot/      simulator.py             fridge sensor simulator with excursions
              mqtt_bridge.py           MQTT → /api/iot/readings
    storage/  warehouse_duckdb.py      DuckDB star schema (warehouse)
              lakehouse_delta.py       Delta Lake bronze/silver (lakehouse)
              graph_neo4j.py           Neo4j donation network (graph DB)
              nosql_mongo.py           MongoDB raw-intake and sensor archive (NoSQL)
    ml/       features.py              feature contract shared with src/lib/insights/waste-risk.ts
              train_waste_risk.py      scikit-learn LogisticRegression → "logistic" payload
              train_waste_mlp.py       PyTorch MLP → "mlp" payload
              forecast_donations.py    Prophet (or statsmodels Holt-Winters) → "forecast" payload
              sensor_anomaly.py        IsolationForest per device → "bands" payload
    services/ ocr_stt_service.py       FastAPI: POST /ocr, POST /transcribe (OCR_SERVICE_URL / WHISPER_SERVER_URL)
  airflow/dags/foodbridge_data_pipeline.py   daily DAG: stores → train → publish
```

## Quick start

```bash
cd data-platform
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export FOODBRIDGE_URL=http://localhost:3000 FOODBRIDGE_API_TOKEN=fbk_...   # admin token with ml:publish
export DATABASE_URL=postgresql://readonly:...@host/db                      # optional; without it use --synthetic

python -m foodbridge_data.ml.train_waste_risk --synthetic      # trains and publishes waste_risk
python -m foodbridge_data.ml.train_waste_mlp --synthetic
python -m foodbridge_data.ml.forecast_donations --synthetic
python -m foodbridge_data.ml.sensor_anomaly --synthetic
python -m foodbridge_data.storage.warehouse_duckdb --synthetic
python -m foodbridge_data.storage.lakehouse_delta --synthetic
python -m foodbridge_data.ingest.cli stock.xlsx shelf.jpg note.ogg --dry-run
python -m foodbridge_data.iot.simulator --key fbd_... --count 50
uvicorn foodbridge_data.services.ocr_stt_service:app --port 8090
```

Published models appear on **Admin → AI & data**, and waste-risk scores on **Donor → Inventory** switch to the new version immediately.

`--synthetic` data is generated and labelled as such: model versions get a `-synthetic` suffix. Don't present metrics from synthetic data as real-world results.

## Privacy

Analytics read `analytics_donations_daily` and `analytics_sensor_hourly` (aggregates) and id/category/status columns. Names, phones, emails, addresses and coordinates never leave the app.
