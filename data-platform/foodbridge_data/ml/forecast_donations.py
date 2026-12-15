"""Forecast daily donations for the next 14 days and publish the forecast.

Prophet (weekly + yearly seasonality) when installed, otherwise statsmodels Holt-Winters
(additive weekly seasonality). The admin "AI & data" page shows the published forecast instead of
the in-app Holt-Winters while it covers future dates.

    python -m foodbridge_data.ml.forecast_donations [--synthetic] [--no-publish]
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from .. import extract
from ..api import publish_model

HORIZON = 14


def prophet_forecast(history: pd.DataFrame) -> tuple[pd.DataFrame, str]:
    from prophet import Prophet

    model = Prophet(weekly_seasonality=True, yearly_seasonality=len(history) > 365, daily_seasonality=False, interval_width=0.95)
    model.fit(history.rename(columns={"day": "ds", "donations": "y"})[["ds", "y"]])
    future = model.make_future_dataframe(periods=HORIZON)
    fc = model.predict(future).tail(HORIZON)
    import prophet

    return pd.DataFrame({"date": fc["ds"], "yhat": fc["yhat"], "lower": fc["yhat_lower"], "upper": fc["yhat_upper"]}), f"Prophet {prophet.__version__}"


def statsmodels_forecast(history: pd.DataFrame) -> tuple[pd.DataFrame, str]:
    import statsmodels
    from statsmodels.tsa.holtwinters import ExponentialSmoothing

    series = history.set_index("day")["donations"].asfreq("D").fillna(0).astype(float)
    fit = ExponentialSmoothing(series, trend="add", seasonal="add", seasonal_periods=7).fit()
    mean = fit.forecast(HORIZON)
    sd = float(np.std(fit.resid))
    h = np.arange(1, HORIZON + 1)
    band = 1.96 * sd * np.sqrt(h)
    return pd.DataFrame({"date": mean.index, "yhat": mean.values, "lower": mean.values - band, "upper": mean.values + band}), f"statsmodels {statsmodels.__version__} Holt-Winters"


def forecast(synthetic: bool) -> tuple[dict, dict[str, float], str]:
    history = extract.synthetic_donations_daily() if synthetic else extract.donations_daily()
    if len(history) < 21:
        raise SystemExit("Need at least 3 weeks of donations. Try --synthetic.")
    # Backtest on the last 14 days for a MAPE-like error.
    train, test = history.iloc[:-HORIZON], history.iloc[-HORIZON:]
    try:
        backtest, _ = prophet_forecast(train)
        fc, framework = prophet_forecast(history)
    except ImportError:
        backtest, _ = statsmodels_forecast(train)
        fc, framework = statsmodels_forecast(history)
    mae = float(np.mean(np.abs(backtest["yhat"].to_numpy() - test["donations"].to_numpy())))
    points = [
        {"date": pd.Timestamp(r.date).strftime("%Y-%m-%d"), "yhat": max(0.0, float(r.yhat)), "lower": max(0.0, float(r.lower)), "upper": max(0.0, float(r.upper))}
        for r in fc.itertuples()
    ]
    return {"type": "forecast", "method": framework.split(" ")[0] + " daily donations, 95% interval", "points": points}, {"backtest_mae": mae, "days": float(len(history))}, framework


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--no-publish", action="store_true")
    args = parser.parse_args()
    payload, metrics, framework = forecast(args.synthetic)
    version = datetime.now(timezone.utc).strftime("%Y%m%d%H%M") + ("-synthetic" if args.synthetic else "")
    print(f"donation_forecast@{version} ({framework})", metrics)
    if not args.no_publish:
        print(publish_model("donation_forecast", version, framework, payload, metrics))


if __name__ == "__main__":
    main()
