---
name: foodbridge-data-platform
description: Use when training, publishing or debugging FoodBridge ML models (waste risk, MLP, donation forecast, sensor bands), or when changing ingestion formats, IoT intake or the warehouse/lakehouse/graph/NoSQL exports.
---

# FoodBridge data platform

- Python package: `data-platform/foodbridge_data`; the layout is in `data-platform/README.md`.
- Inference runs in TypeScript (`src/lib/insights/waste-risk.ts`, `models.ts`). Python trains and publishes with `api.publish_model()`.
- Train on demo data: `python -m foodbridge_data.ml.train_waste_risk --synthetic --no-publish`. Drop `--no-publish` and set an admin `FOODBRIDGE_API_TOKEN` to publish.
- Keep `ml/features.py` in step with `FEATURES` in TypeScript. A mismatch silently breaks scores.
- Ingestion formats must exist in both places: `src/lib/intake/parsers.ts` (app) and `ingest/parsers.py` (batch). Test them with `npm run platform:test`.
- Daily orchestration is in `data-platform/airflow/dags/foodbridge_data_pipeline.py`.
