import random
from pathlib import Path

import build_bd_basemap as bb
from canalwatchai import settings


def test_tile_ids_match_the_pmtiles_spec():
    # examples from the PMTiles v3 specification
    assert [bb.tile_id(*t) for t in ((0, 0, 0), (1, 0, 0), (1, 0, 1), (1, 1, 1), (1, 1, 0), (2, 0, 0))] == [0, 1, 2, 3, 4, 5]
    assert bb.tile_id(12, 3423, 1763) == 19078479


def test_directories_survive_a_round_trip():
    rnd, t, o, entries = random.Random(1), 0, 0, []
    for _ in range(40_000):
        t += rnd.randint(1, 9)
        n = rnd.randint(1, 5000)
        entries.append((t, 1, n, o))
        o += n
    root, leaves = bb.directories(entries)
    assert len(root) <= bb.ROOT_LIMIT and leaves
    back = [e for _, run, n, off in bb.decode_dir(root) for e in bb.decode_dir(leaves[off:off + n])]
    assert back == entries


def test_chunks_cover_every_blob_once():
    blobs = [(0, 10), (20, 5), (10_000_000, 7), (10_000_100, 9)]
    chunks = bb.plan_chunks(blobs)
    assert [b for _, _, inside in chunks for b in inside] == blobs and len(chunks) == 2
    assert all(s <= o and o + n <= e for s, e, inside in chunks for o, n in inside)


def test_street_map_is_served_in_parts(client):
    url = "/api/v1/reference/basemap/bangladesh.pmtiles"
    path = Path(settings.DATA_DIR) / "reference" / "basemap" / "bangladesh.pmtiles"
    path.unlink(missing_ok=True)
    assert client.get(url).status_code == 404  # the page then falls back to the simple background
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"PMTiles" + bytes(range(100)))
    try:
        r = client.get(url, headers={"Range": "bytes=0-6"})
        assert r.status_code == 206 and r.content == b"PMTiles"
        assert client.get(url, headers={"Range": "bytes=7-9"}).content == bytes([0, 1, 2])
    finally:
        path.unlink()
