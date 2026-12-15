"""Superset settings for FoodBridge dashboards (mounted by docker-compose.yml)."""

import os

SECRET_KEY = os.environ["SUPERSET_SECRET_KEY"]
FEATURE_FLAGS = {"DASHBOARD_NATIVE_FILTERS": True, "EMBEDDED_SUPERSET": True}
# Add FoodBridge as a database in the UI with a read-only role, e.g.
#   postgresql://fb_readonly:<password>@host:5432/foodbridge
# and build charts on analytics_donations_daily and analytics_sensor_hourly only.
SQLLAB_CTAS_NO_LIMIT = False
ROW_LIMIT = 50_000
