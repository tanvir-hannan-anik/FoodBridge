"""Train the waste-risk classifier with scikit-learn and publish it to FoodBridge.

StandardScaler + LogisticRegression (class-balanced); the scaler and coefficients are exported as
a "logistic" payload that src/lib/insights/waste-risk.ts runs in TypeScript.

    python -m foodbridge_data.ml.train_waste_risk [--synthetic] [--no-publish]
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone

from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

from .. import extract
from ..api import publish_model
from .features import FEATURES


def train(synthetic: bool = False) -> tuple[dict, dict[str, float]]:
    df = extract.synthetic_inventory_outcomes() if synthetic else extract.inventory_outcomes()
    if df["wasted"].nunique() < 2 or len(df) < 50:
        raise SystemExit("Not enough labelled stock outcomes yet (need SOLD/DONATED and WASTED). Try --synthetic.")
    X, y = df[FEATURES].to_numpy(dtype=float), df["wasted"].to_numpy()
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.25, random_state=0, stratify=y)
    scaler = StandardScaler().fit(X_train)
    model = LogisticRegression(class_weight="balanced", max_iter=1000).fit(scaler.transform(X_train), y_train)
    proba = model.predict_proba(scaler.transform(X_test))[:, 1]
    metrics = {"roc_auc": float(roc_auc_score(y_test, proba)), "brier": float(brier_score_loss(y_test, proba)), "rows": float(len(df))}
    payload = {
        "type": "logistic",
        "features": FEATURES,
        "coef": [float(c) for c in model.coef_[0]],
        "intercept": float(model.intercept_[0]),
        "scaler": {"mean": [float(m) for m in scaler.mean_], "scale": [float(s) for s in scaler.scale_]},
    }
    return payload, metrics


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--synthetic", action="store_true", help="train on generated demo data")
    parser.add_argument("--no-publish", action="store_true")
    args = parser.parse_args()
    payload, metrics = train(args.synthetic)
    version = datetime.now(timezone.utc).strftime("%Y%m%d%H%M") + ("-synthetic" if args.synthetic else "")
    print(f"waste_risk@{version}", metrics)
    if not args.no_publish:
        import sklearn

        print(publish_model("waste_risk", version, f"scikit-learn {sklearn.__version__} LogisticRegression", payload, metrics))


if __name__ == "__main__":
    main()
