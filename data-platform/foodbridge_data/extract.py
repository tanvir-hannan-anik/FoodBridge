"""Reads training/analytics data from FoodBridge's Postgres (read-only, PII-free views/columns).

Without DATABASE_URL (or with --synthetic) a clearly labelled synthetic dataset is generated so
the pipeline can be demonstrated end to end; models trained on it are tagged "synthetic".
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from .config import DATABASE_URL
from .ml.features import CONDITION_SCORE, PERISHABILITY


def _query(sql: str) -> pd.DataFrame:
    import psycopg  # psycopg[binary]

    with psycopg.connect(DATABASE_URL) as conn:
        return pd.read_sql(sql, conn)


def donations_daily() -> pd.DataFrame:
    """Daily donation counts (all categories/statuses) from analytics_donations_daily."""
    if not DATABASE_URL:
        return synthetic_donations_daily()
    df = _query("SELECT day, sum(donations) AS donations, sum(meals_estimate) AS meals FROM analytics_donations_daily GROUP BY day ORDER BY day")
    df["day"] = pd.to_datetime(df["day"])
    return df


def sensor_hourly() -> pd.DataFrame:
    if not DATABASE_URL:
        return synthetic_sensor_hourly()
    return _query("SELECT device_id, kind, hour, avg_temp, max_temp, anomalies FROM analytics_sensor_hourly ORDER BY hour")


def inventory_outcomes() -> pd.DataFrame:
    """Closed stock lines with their outcome (WASTED = 1) — the waste-risk training set.
    Features are rebuilt as of 24 h before expiry, matching src/lib/insights/waste-risk.ts."""
    if not DATABASE_URL:
        return synthetic_inventory_outcomes()
    df = _query(
        """SELECT category, quantity, status, extract(epoch FROM (expires_at - created_at)) / 3600 AS shelf_hours
           FROM inventory_items WHERE status IN ('SOLD', 'DONATED', 'WASTED')"""
    )
    df["wasted"] = (df["status"] == "WASTED").astype(int)
    df["hours_to_expiry"] = df["shelf_hours"].clip(upper=24)
    df["perishability"] = df["category"].map(PERISHABILITY).fillna(0.5)
    df["condition"] = CONDITION_SCORE["good"]
    df["ambient_temp_c"] = 5.0  # typical Dhaka afternoon (30 °C) minus the 25 °C reference
    df["storage_excursion"] = 0.0
    df["log_quantity"] = np.log1p(df["quantity"])
    return df


# ------------------------------------------------------------------------- synthetic (demo) data

def synthetic_inventory_outcomes(n: int = 4000, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    cats = list(PERISHABILITY)
    df = pd.DataFrame({
        "category": rng.choice(cats, n),
        "hours_to_expiry": rng.gamma(2.0, 18.0, n).clip(0.5, 240),
        "condition": rng.choice([0.0, 0.5, 1.0], n, p=[0.4, 0.45, 0.15]),
        "ambient_temp_c": rng.normal(6, 4, n),
        "storage_excursion": rng.beta(0.6, 6, n),
        "quantity": rng.lognormal(2.5, 0.8, n),
    })
    df["perishability"] = df["category"].map(PERISHABILITY)
    df["log_quantity"] = np.log1p(df["quantity"])
    logit = -1.2 - 0.05 * df.hours_to_expiry + 2.1 * df.perishability + 1.0 * df.condition + 0.06 * df.ambient_temp_c + 3.0 * df.storage_excursion + 0.1 * df.log_quantity
    df["wasted"] = (rng.random(n) < 1 / (1 + np.exp(-logit))).astype(int)
    return df


def synthetic_donations_daily(days: int = 180, seed: int = 11) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    day = pd.date_range(end=pd.Timestamp.today().normalize(), periods=days, freq="D")
    weekly = np.array([1.0, 0.9, 0.95, 1.0, 1.35, 1.25, 0.8])[day.dayofweek]  # Thu/Fri events in Bangladesh
    trend = np.linspace(8, 14, days)
    donations = rng.poisson(trend * weekly)
    return pd.DataFrame({"day": day, "donations": donations, "meals": donations * rng.integers(15, 40, days)})


def synthetic_sensor_hourly(devices: int = 4, hours: int = 24 * 14, seed: int = 3) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = []
    for d in range(devices):
        kind, base = ("freezer", -18.0) if d == 3 else ("fridge", 3.5)
        for h, ts in enumerate(pd.date_range(end=pd.Timestamp.now().floor("h"), periods=hours, freq="h")):
            t = base + rng.normal(0, 0.6) + (6 if rng.random() < 0.01 else 0)
            rows.append({"device_id": f"synthetic-{d}", "kind": kind, "hour": ts, "avg_temp": t, "max_temp": t + abs(rng.normal(0, 0.4)), "anomalies": 0})
    return pd.DataFrame(rows)
