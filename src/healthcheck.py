"""Lightweight container healthcheck probe targeting /api/livez."""
import os
import sys
import urllib.request


def main() -> int:
    port = os.getenv("PORT", "8000")
    url = f"http://127.0.0.1:{port}/api/livez"
    with urllib.request.urlopen(url, timeout=5) as resp:
        return 0 if resp.status == 200 else 1


if __name__ == "__main__":
    sys.exit(main())
