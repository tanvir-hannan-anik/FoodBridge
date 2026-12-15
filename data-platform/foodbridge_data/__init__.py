"""FoodBridge data platform: ingestion, storage, ML training and publishing for the FoodBridge app.

The web app (TypeScript) stays the system of record and runs inference; this package does the
heavy, offline work and talks to the app only through its REST API v1 (personal API token) or,
for analytics, read-only PII-free views in Postgres. See data-platform/README.md.
"""
