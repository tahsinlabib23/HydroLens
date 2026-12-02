"""Build and cache the compact self-hosted Bangladesh vector basemap."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai.basemap import BASEMAP_PATH, build_basemap


def main() -> None:
    payload = build_basemap(BASEMAP_PATH)
    size_kb = BASEMAP_PATH.stat().st_size / 1024
    print(
        f"Built {BASEMAP_PATH} ({size_kb:.1f} KiB): "
        f"{len(payload['regions']['features'])} ADM3 regions, "
        f"{len(payload['rivers']['features'])} major river reaches, "
        f"{len(payload['canals']['features'])} pilot canal/waterway lines."
    )


if __name__ == "__main__":
    main()
