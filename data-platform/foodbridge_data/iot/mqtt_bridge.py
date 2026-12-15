"""MQTT -> FoodBridge bridge for real sensors (ESP32/Tasmota/Shelly…).

Subscribes to foodbridge/sensors/<device_key>/reading and forwards each JSON payload
({"temperature": 4.1, "humidity": 60}) to /api/iot/readings with that device key.
Batches up to 50 readings or 10 s per device to respect the 120 requests/min limit.

    MQTT_URL=mqtt://user:pass@broker:1883 python -m foodbridge_data.iot.mqtt_bridge
"""

from __future__ import annotations

import json
import threading
import time
from collections import defaultdict
from urllib.parse import urlparse

import paho.mqtt.client as mqtt

from ..api import post_readings
from ..config import MQTT_URL

TOPIC = "foodbridge/sensors/+/reading"
buffers: dict[str, list[dict]] = defaultdict(list)
lock = threading.Lock()


def on_message(_client, _userdata, message) -> None:
    device_key = message.topic.split("/")[2]
    if not device_key.startswith("fbd_"):
        return
    try:
        payload = json.loads(message.payload)
        reading = {"temperature": float(payload["temperature"]), "humidity": payload.get("humidity")}
    except (ValueError, KeyError, TypeError):
        return
    with lock:
        buffers[device_key].append(reading)


def flush_forever() -> None:
    while True:
        time.sleep(10)
        with lock:
            pending = {k: v[:50] for k, v in buffers.items() if v}
            for k, v in pending.items():
                del buffers[k][: len(v)]
        for key, readings in pending.items():
            try:
                print(key[:10], post_readings(key, readings))
            except Exception as error:  # keep bridging other devices
                print("forward failed", key[:10], error)


def main() -> None:
    url = urlparse(MQTT_URL)
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="foodbridge-bridge")
    if url.username:
        client.username_pw_set(url.username, url.password)
    client.on_connect = lambda c, *_: c.subscribe(TOPIC, qos=1)
    client.on_message = on_message
    client.connect(url.hostname or "localhost", url.port or 1883)
    threading.Thread(target=flush_forever, daemon=True).start()
    client.loop_forever()


if __name__ == "__main__":
    main()
