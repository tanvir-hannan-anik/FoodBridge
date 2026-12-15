"""Learn per-device normal temperature bands with an IsolationForest and publish them.

For each sensor, IsolationForest (contamination 2%) separates normal hourly readings from
outliers; the band is the min/max of the inliers widened by 0.5 °C. The app judges every new
reading against the learned band (src/lib/iot/service.ts) instead of the preset range.

    python -m foodbridge_data.ml.sensor_anomaly [--synthetic] [--no-publish]
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone

from sklearn.ensemble import IsolationForest

from .. import extract
from ..api import publish_model

MIN_HOURS = 48
MARGIN_C = 0.5


def learn_bands(synthetic: bool) -> tuple[dict, dict[str, float]]:
    df = extract.synthetic_sensor_hourly() if synthetic else extract.sensor_hourly()
    bands, outliers = {}, 0
    for device_id, group in df.groupby("device_id"):
        if len(group) < MIN_HOURS:
            continue
        X = group[["avg_temp", "max_temp"]].to_numpy()
        labels = IsolationForest(contamination=0.02, random_state=0).fit_predict(X)
        inliers = group.loc[labels == 1, "avg_temp"]
        outliers += int((labels == -1).sum())
        bands[str(device_id)] = {"low": round(float(inliers.min()) - MARGIN_C, 2), "high": round(float(inliers.max()) + MARGIN_C, 2)}
    return {"type": "bands", "devices": bands}, {"devices": float(len(bands)), "outlier_hours": float(outliers)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--no-publish", action="store_true")
    args = parser.parse_args()
    payload, metrics = learn_bands(args.synthetic)
    version = datetime.now(timezone.utc).strftime("%Y%m%d%H%M") + ("-synthetic" if args.synthetic else "")
    print(f"sensor_anomaly@{version}", metrics, payload["devices"])
    if not args.no_publish:
        import sklearn

        print(publish_model("sensor_anomaly", version, f"scikit-learn {sklearn.__version__} IsolationForest", payload, metrics))


if __name__ == "__main__":
    main()
