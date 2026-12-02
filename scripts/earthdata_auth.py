"""Configure NASA Earthdata Login locally for optional NISAR data access."""
from __future__ import annotations

import sys


def main() -> int:
    try:
        import earthaccess
    except ImportError:
        print("Install the project requirements first: python -m pip install -r requirements.txt", file=sys.stderr)
        return 2
    try:
        earthaccess.login(strategy="interactive", persist=True)
    except Exception as exc:
        print(f"Earthdata Login setup did not complete: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    print("Earthdata Login is configured for this Windows user. Credentials were entered locally, not in CanalWatchAI or chat.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
