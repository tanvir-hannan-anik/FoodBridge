"""Feature definitions shared with the app. MUST match src/lib/insights/waste-risk.ts
(FEATURES order, PERISHABILITY, CONDITION_SCORE, ambient temperature centred on 25 °C)."""

FEATURES = ["hours_to_expiry", "perishability", "condition", "ambient_temp_c", "storage_excursion", "log_quantity"]

PERISHABILITY = {"cooked": 1.0, "dairy": 0.9, "raw": 0.85, "fruits_veg": 0.7, "bakery": 0.5, "other": 0.5, "packaged": 0.2}
CONDITION_SCORE = {"fresh": 0.0, "good": 0.5, "consume_soon": 1.0}
