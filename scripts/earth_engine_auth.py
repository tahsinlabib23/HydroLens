"""Authenticate the optional Google Earth Engine Python client once per account."""
from __future__ import annotations

import os
import sys


def main() -> int:
    project = os.environ.get("GOOGLE_EE_PROJECT", "").strip()
    if not project:
        print("Set GOOGLE_EE_PROJECT to a Google Cloud project with Earth Engine enabled.", file=sys.stderr)
        return 2
    try:
        import ee
    except ImportError:
        print("Install the optional client with: pip install -r requirements-ee.txt", file=sys.stderr)
        return 2
    ee.Authenticate()
    ee.Initialize(project=project)
    print(f"Earth Engine authentication initialized for Cloud project: {project}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
