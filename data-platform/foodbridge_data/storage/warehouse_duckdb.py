"""Warehouse: load FoodBridge analytics into DuckDB as a small star schema.

    fact_donations_daily(day, category, status, donations, meals_estimate, quantity)
    fact_sensor_hourly(device_id, kind, hour, avg_temp, max_temp, anomalies)
    dim_date(day, year, month, weekday, is_weekend)   -- Friday/Saturday weekend in Bangladesh

    python -m foodbridge_data.storage.warehouse_duckdb [--synthetic]
"""

from __future__ import annotations

import argparse

import duckdb
import pandas as pd

from .. import extract
from ..config import DATABASE_URL, WAREHOUSE_PATH


def load(synthetic: bool = False) -> dict[str, int]:
    con = duckdb.connect(str(WAREHOUSE_PATH))
    if DATABASE_URL and not synthetic:
        # Read the PII-free views straight from Postgres with DuckDB's postgres extension.
        con.execute("INSTALL postgres; LOAD postgres;")
        con.execute(f"ATTACH '{DATABASE_URL}' AS fb (TYPE postgres, READ_ONLY)")
        con.execute("CREATE OR REPLACE TABLE fact_donations_daily AS SELECT * FROM fb.public.analytics_donations_daily")
        con.execute("CREATE OR REPLACE TABLE fact_sensor_hourly AS SELECT * FROM fb.public.analytics_sensor_hourly")
    else:
        daily = extract.synthetic_donations_daily().assign(category="cooked", status="COMPLETED", meals_estimate=lambda d: d.meals, quantity=lambda d: d.donations * 10.0)
        con.register("daily_df", daily[["day", "category", "status", "donations", "meals_estimate", "quantity"]])
        con.execute("CREATE OR REPLACE TABLE fact_donations_daily AS SELECT * FROM daily_df")
        con.register("sensor_df", extract.synthetic_sensor_hourly())
        con.execute("CREATE OR REPLACE TABLE fact_sensor_hourly AS SELECT * FROM sensor_df")
    con.execute(
        """CREATE OR REPLACE TABLE dim_date AS
           SELECT d::DATE AS day, year(d) AS year, month(d) AS month, dayname(d) AS weekday, dayofweek(d) IN (5, 6) AS is_weekend
           FROM range((SELECT min(day) FROM fact_donations_daily)::TIMESTAMP, current_date::TIMESTAMP + INTERVAL 1 DAY, INTERVAL 1 DAY) t(d)"""
    )
    counts = {t: con.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("fact_donations_daily", "fact_sensor_hourly", "dim_date")}
    print(con.execute("SELECT is_weekend, round(avg(donations), 2) AS avg_donations FROM fact_donations_daily f JOIN dim_date USING (day) GROUP BY 1").df())
    con.close()
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--synthetic", action="store_true")
    print(load(parser.parse_args().synthetic))
    _ = pd  # pandas is required by duckdb.register
