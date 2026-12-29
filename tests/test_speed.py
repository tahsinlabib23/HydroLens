"""Pages stay quick: replies are packed small, and satellite files that did not change are not read again."""
import numpy as np
import rasterio
from rasterio.transform import from_origin

from canalwatchai import water_history


def test_text_is_packed_and_the_map_file_is_not(client, tmp_path, monkeypatch):
    from canalwatchai import settings
    packed = client.get("/api/v1/providers", headers={"Accept-Encoding": "gzip"})
    assert packed.headers["content-encoding"] == "gzip" and packed.json()
    assert "content-encoding" not in client.get("/api/v1/providers", headers={"Accept-Encoding": "identity"}).headers

    folder = tmp_path / "reference" / "basemap"
    folder.mkdir(parents=True)
    (folder / "bangladesh.pmtiles").write_bytes(b"a" * 5000)
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    url = "/api/v1/reference/basemap/bangladesh.pmtiles"
    assert "content-encoding" not in client.get(url, headers={"Accept-Encoding": "gzip"}).headers
    part = client.get(url, headers={"Accept-Encoding": "gzip", "Range": "bytes=0-1999"})
    assert part.status_code == 206 and len(part.content) == 2000


def _write(path, value, size):
    with rasterio.open(path, "w", driver="GTiff", width=size, height=size, count=1, dtype="uint8", crs="EPSG:4326",
                       transform=from_origin(90, 24, 0.00025, 0.00025)) as out:
        out.write(np.full((size, size), value, dtype="uint8"), 1)


def test_history_file_is_read_once_until_it_changes(tmp_path, monkeypatch):
    path = tmp_path / "1984.tif"
    _write(path, 3, 8)
    first = water_history._summarize(path, annual=True)
    assert first["water_share_of_observed_percent"] == 100

    with monkeypatch.context() as blocked:
        blocked.setattr(water_history.rasterio, "open", lambda *a, **k: 1 / 0)
        assert water_history._summarize(path, annual=True) == first
    _write(path, 1, 9)
    assert water_history._summarize(path, annual=True)["water_share_of_observed_percent"] == 0
    assert water_history._summarize(tmp_path / "missing.tif", annual=True) is None
