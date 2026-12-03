"""Cache three fixed Sentinel-1 scenes for the July 2020 Jamuna flood replay."""
from concurrent.futures import ThreadPoolExecutor

import rasterio

from backtest_jamuna_banklines import PILOTS, settings
from cache_jamuna_review_radar import cache_scene
from canalwatchai.catalog import get_item

SCENES = (
    "S1A_IW_GRDH_1SDV_20200526T120448_20200526T120513_032736_03CAC0_rtc",
    "S1A_IW_GRDH_1SDV_20200713T120451_20200713T120516_033436_03DFD8_rtc",
    "S1A_IW_GRDH_1SDV_20200725T120452_20200725T120517_033611_03E538_rtc",
)


def main() -> None:
    items = [get_item("sentinel-1-rtc", scene_id) for scene_id in SCENES]
    reference = settings.DATA_DIR / "reference"
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = []
        for pilot in PILOTS:
            directory = reference / "jamuna_flood_replay_2020" / pilot
            directory.mkdir(parents=True, exist_ok=True)
            with rasterio.open(reference / "sentinel2_multiyr" / pilot / "2022-12-05_water.tif") as source:
                grid = {key: getattr(source, key) for key in ("width", "height", "transform", "crs")}
            jobs.extend((pilot, pool.submit(cache_scene, item, grid, directory)) for item in items)
        for pilot, job in jobs:
            try:
                result = job.result()
            except Exception as exc:
                raise SystemExit(f"Radar retrieval failed for {pilot}: {type(exc).__name__}") from None
            print(pilot, result["date"], result["valid_fraction"], flush=True)


if __name__ == "__main__":
    main()
