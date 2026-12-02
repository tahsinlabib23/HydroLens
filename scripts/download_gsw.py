"""Download the official JRC Global Surface Water v1.5 2024 reference tiles."""
from __future__ import annotations

import math
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


BASE_URL = "https://s3.waw4-1.cloudferro.com/swift/v1/global-surface-water/download2024/Aggregated/VER1-5"
LAYERS = ("occurrence", "seasonality", "transitions")


def required_tiles() -> list[str]:
    tiles: set[str] = set()
    for region in REGIONS.values():
        west, south, east, north = region["bbox"]
        for lon in range(math.floor(west / 10) * 10, math.floor(east / 10) * 10 + 1, 10):
            for lat in range(math.floor(south / 10) * 10, math.floor(north / 10) * 10 + 1, 10):
                north_edge = lat + 10 if lat >= 0 else lat
                tiles.add(f"{lon}{'E' if lon >= 0 else 'W'}_{abs(north_edge)}{'N' if north_edge >= 0 else 'S'}")
    return sorted(tiles)


def download_one(client: httpx.Client, layer: str, tile: str, out_dir: Path) -> Path:
    filename = f"{layer}_{tile}_v1_5_2024.tif"
    destination = out_dir / filename
    url = f"{BASE_URL}/{layer}/{filename}"
    if destination.exists() and destination.stat().st_size > 8:
        return destination

    partial = destination.with_suffix(destination.suffix + ".part")
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            with client.stream("GET", url) as response:
                response.raise_for_status()
                expected = int(response.headers.get("content-length", "0"))
                received = 0
                with partial.open("wb") as output:
                    for chunk in response.iter_bytes(1024 * 1024):
                        output.write(chunk)
                        received += len(chunk)
                if received < 9 or (expected and received != expected):
                    raise IOError(f"Incomplete download for {filename}: received {received} of {expected or 'unknown'} bytes")
            with partial.open("rb") as source:
                signature = source.read(4)
            if signature[:2] not in (b"II", b"MM"):
                raise IOError(f"Downloaded file is not a TIFF: {filename}")
            partial.replace(destination)
            print(f"Downloaded {filename} ({destination.stat().st_size / 1024 / 1024:.1f} MiB)")
            return destination
        except Exception as exc:  # retry transient CDN errors; the next run can resume from completed files
            last_error = exc
            partial.unlink(missing_ok=True)
            if attempt < 2:
                time.sleep(2 ** attempt)
    raise RuntimeError(f"Could not download {url}: {last_error}") from last_error


def main() -> int:
    output_dir = DATA_DIR / "reference" / "gsw1_5"
    output_dir.mkdir(parents=True, exist_ok=True)
    timeout = httpx.Timeout(connect=30, read=180, write=60, pool=30)
    with httpx.Client(timeout=timeout, follow_redirects=True,
                      headers={"User-Agent": "CanalWatchAI/0.4 (JRC GSW public reference data)"}) as client:
        for tile in required_tiles():
            for layer in LAYERS:
                download_one(client, layer, tile, output_dir)
    print(f"JRC Global Surface Water reference files are ready in {output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
