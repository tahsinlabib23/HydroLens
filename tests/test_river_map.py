import io
from pathlib import Path

import numpy as np
from PIL import Image

import build_bd_basemap as bb
import build_river_map as rm
from canalwatchai import settings


def test_old_river_becomes_land_and_the_new_one_water():
    river = np.zeros((200, 200), dtype=bool)
    river[:, 40:80] = True        # drawn on the street map
    river[:, 150:153] = True      # a narrow river, too thin for the satellite
    seen = np.ones((200, 200), dtype="uint8")
    seen[:, 60:100] = 2           # where the river is now
    seen[10:20, 180:190] = 2      # a pond far from it
    seen[:5] = 0                  # not seen
    out = rm.paint(seen, river)
    assert (out[10:190, 45:59] == 1).all() and (out[10:190, 60:100] == 2).all()
    assert (out[:, 145:] == 0).all() and (out[:5] == 0).all()


def test_ponds_beside_a_steady_river_are_left_out():
    river = np.zeros((200, 200), dtype=bool)
    river[:, 40:80] = True
    seen = np.ones((200, 200), dtype="uint8")
    seen[:, 40:160] = 2
    assert (rm.paint(seen, river)[:, 81:160] == 2).all()
    out = rm.paint(seen, river, steady=True)
    assert (out[:, 40:80] == 2).all() and (out[:, 90:] == 0).all()


def test_tiles_line_up_at_every_zoom():
    classes = np.zeros((rm.BLOCK, rm.BLOCK), dtype="uint8")
    classes[:256, :256] = 2
    tiles = rm.tiles_from([((1533, 877), classes)])
    n = rm.BLOCK // 256
    assert (rm.ZOOM, 1533 * n, 877 * n) in tiles and len([k for k in tiles if k[0] == rm.ZOOM]) == 1
    for z in range(rm.MIN_ZOOM, rm.BLOCK_ZOOM + 1):
        k = 1 << (rm.BLOCK_ZOOM - z)
        assert (z, 1533 // k, 877 // k) in tiles
    top = np.asarray(Image.open(io.BytesIO(tiles[rm.BLOCK_ZOOM, 1533, 877])).convert("RGBA"))
    assert tuple(top[5, 5]) == (*rm.WATER, 255) and top[200, 200, 3] == 0


def test_river_file_reads_back(tmp_path):
    tiles = {(5, 24, 13): b"a", (6, 48, 27): b"bb", (6, 49, 27): b"bb", (13, 6132, 3508): b"ccc"}
    f = tmp_path / "r.pmtiles"
    rm.write_pmtiles(f, tiles, {"name": "x"})
    back = rm.StreetMap(f)
    for (z, x, y), data in tiles.items():
        off, n = back.entries[bb.tile_id(z, x, y)]
        assert back._read(back.head[8] + off, n) == data


def test_rivers_are_served_in_parts(client):
    url = "/api/v1/reference/basemap/rivers.pmtiles"
    path = Path(settings.DATA_DIR) / "reference" / "basemap" / "rivers.pmtiles"
    path.unlink(missing_ok=True)
    assert client.get(url).status_code == 404
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"PMTiles" + bytes(50))
    try:
        assert client.get(url, headers={"Range": "bytes=0-6"}).content == b"PMTiles"
    finally:
        path.unlink()
