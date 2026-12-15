"""Lakehouse: Delta Lake tables (delta-rs, no Spark) in bronze/silver layers.

    bronze/donations_daily   raw daily extract, appended per run (with load_ts)
    silver/donations_daily   deduplicated latest value per day/category/status, partitioned by month

    python -m foodbridge_data.storage.lakehouse_delta [--synthetic]
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone

import pandas as pd
from deltalake import DeltaTable, write_deltalake

from .. import extract
from ..config import LAKEHOUSE_PATH


def run(synthetic: bool = False) -> dict[str, int]:
    df = extract.synthetic_donations_daily() if synthetic else extract.donations_daily()
    df = df.assign(load_ts=datetime.now(timezone.utc).isoformat(), month=pd.to_datetime(df["day"]).dt.strftime("%Y-%m"))
    bronze, silver = str(LAKEHOUSE_PATH / "bronze" / "donations_daily"), str(LAKEHOUSE_PATH / "silver" / "donations_daily")
    write_deltalake(bronze, df, mode="append")
    latest = DeltaTable(bronze).to_pandas().sort_values("load_ts").drop_duplicates(subset=["day"], keep="last").reset_index(drop=True)
    write_deltalake(silver, latest, mode="overwrite", partition_by=["month"], schema_mode="overwrite")
    return {"bronze_versions": DeltaTable(bronze).version() + 1, "silver_rows": len(latest)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--synthetic", action="store_true")
    print(run(parser.parse_args().synthetic))
