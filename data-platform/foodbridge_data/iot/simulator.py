"""Cold-chain sensor simulator: sends realistic fridge readings to FoodBridge with a device key,
with an occasional door-left-open excursion, so alerts, the live stream and the anomaly model can
be demonstrated without hardware.

    python -m foodbridge_data.iot.simulator --key fbd_... [--interval 5] [--excursion-every 40]
"""

from __future__ import annotations

import argparse
import random
import time
from datetime import datetime, timezone

from ..api import post_readings


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--key", required=True, help="device key shown when the sensor was added (fbd_...)")
    parser.add_argument("--base", type=float, default=3.5, help="normal temperature °C (fridge 3.5, freezer -18)")
    parser.add_argument("--interval", type=float, default=5.0, help="seconds between readings")
    parser.add_argument("--excursion-every", type=int, default=40, help="one warm spike roughly every N readings")
    parser.add_argument("--count", type=int, default=0, help="stop after N readings (0 = forever)")
    args = parser.parse_args()
    n, warm = 0, 0
    while not args.count or n < args.count:
        if warm == 0 and random.randrange(args.excursion_every) == 0:
            warm = 4  # door left open for ~4 readings
        temperature = args.base + random.gauss(0, 0.3) + (6.5 if warm else 0)
        warm = max(0, warm - 1)
        reading = {"temperature": round(temperature, 2), "humidity": round(random.uniform(55, 75), 1), "recordedAt": datetime.now(timezone.utc).isoformat()}
        print(post_readings(args.key, [reading]))
        n += 1
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
