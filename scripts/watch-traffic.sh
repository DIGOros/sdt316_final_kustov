#!/usr/bin/env bash
set -euo pipefail

URL="${1:-http://127.0.0.1:8080/api/info}"
INTERVAL="${2:-0.3}"
MAX_COUNT="${3:-0}"

exec python3 - "$URL" "$INTERVAL" "$MAX_COUNT" <<'PY'
import datetime
import json
import signal
import sys
import time
import urllib.error
import urllib.request
from collections import Counter

url = sys.argv[1]
interval = float(sys.argv[2])
max_count = int(sys.argv[3])

total = 0
ok_count = 0
err_count = 0
pod_counts = Counter()
version_counts = Counter()

outage_start = None
max_gap_sec = 0.0
stop_requested = False


def handle_sig(_signum, _frame):
    global stop_requested
    stop_requested = True


signal.signal(signal.SIGINT, handle_sig)
signal.signal(signal.SIGTERM, handle_sig)

while not stop_requested and (max_count == 0 or total < max_count):
    total += 1
    now_mono = time.monotonic()
    stamp = datetime.datetime.now().strftime("%H:%M:%S.%f")[:-3]

    try:
        req = urllib.request.Request(url, headers={"Connection": "close"})
        with urllib.request.urlopen(req, timeout=1.5) as resp:
            status = resp.status
            pod = resp.headers.get("X-Served-By", "unknown")
            header_ver = resp.headers.get("X-App-Version", "?")
            raw = resp.read().decode("utf-8", errors="replace")

            template_info = ""
            try:
                data = json.loads(raw)
                if isinstance(data, dict) and "templateCount" in data:
                    template_info = f" | templates={data['templateCount']}"
            except Exception:
                pass

            if 200 <= status < 300:
                ok_count += 1
                pod_counts[pod] += 1
                version_counts[header_ver] += 1
                if outage_start is not None:
                    gap = now_mono - outage_start
                    if gap > max_gap_sec:
                        max_gap_sec = gap
                    outage_start = None
            else:
                err_count += 1
                if outage_start is None:
                    outage_start = now_mono

            print(f"{stamp} | {status} | {pod} | v{header_ver}{template_info}", flush=True)
    except Exception as exc:
        err_count += 1
        if outage_start is None:
            outage_start = now_mono
        msg = str(exc).replace("\n", " ")[:80]
        print(f"{stamp} | ERR | {msg}", flush=True)

    if max_count == 0 or total < max_count:
        time.sleep(interval)

if outage_start is not None:
    gap = time.monotonic() - outage_start
    if gap > max_gap_sec:
        max_gap_sec = gap

print("\n--- Traffic Summary ---", flush=True)
print(f"Total: {total} | OK: {ok_count} | Errors: {err_count} | Longest outage gap: {max_gap_sec:.2f}s", flush=True)
print(f"Pods: {dict(pod_counts)}", flush=True)
print(f"Versions: {dict(version_counts)}", flush=True)
PY
