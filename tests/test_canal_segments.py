import sys
from pathlib import Path

import numpy as np
from shapely.geometry import LineString

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))


def test_cut_line_into_about_100m_pieces():
    from canal_segment_test import cut_line

    pieces = cut_line(LineString([(0, 0), (1000, 0)]))
    assert len(pieces) == 10
    assert all(abs(p.length - 100) < 1e-6 for p in pieces)
    assert len(cut_line(LineString([(0, 0), (120, 0)]))) == 1


def test_cell_keys_are_stable_and_neighbours_adjacent():
    from canal_segment_test import cell_key, cell_nbrs

    k = cell_key(250.0, 950.0)
    assert k == cell_key(299.9, 900.1)
    assert cell_key(350.0, 950.0) in cell_nbrs(k)
    assert len(cell_nbrs(k)) == 8


def test_detector_picks_strongest_spaced_points():
    from canal_detector_sample import pick_candidates

    loss = np.zeros((20, 20))
    loss[5, 5], loss[5, 6], loss[15, 15] = 0.9, 0.8, 0.7
    picks = pick_candidates(loss, loss >= 0.4, per_pair=3)
    assert picks == [(5, 5), (15, 15)]  # (5,6) is too close to (5,5)
