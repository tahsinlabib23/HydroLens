import threading
import time
from concurrent.futures import ThreadPoolExecutor

import netCDF4
import numpy as np

from canalwatchai import imerg_rainfall


def test_files_are_read_one_at_a_time(tmp_path, monkeypatch):
    """Overlapping netCDF reads crash the process, so requests must take turns from open to close."""
    path = tmp_path / "day.nc4"
    with netCDF4.Dataset(path, "w") as ds:
        for name, start in (("lat", 24.0), ("lon", 89.0)):
            ds.createDimension(name, 10)
            ds.createVariable(name, "f4", (name,))[:] = start + np.arange(10) / 10
        ds.createVariable("precipitation", "f4", ("lat", "lon"))[:] = 5.0

    real, guard = netCDF4.Dataset, threading.Lock()
    now = most = 0

    class Tracked:
        def __init__(self, *args, **kwargs):
            nonlocal now, most
            with guard:
                now += 1
                most = max(most, now)
            time.sleep(0.02)
            self.args, self.kwargs = args, kwargs

        def __enter__(self):
            with guard:  # keeps this test itself safe if the lock is ever removed
                self.ds = real(*self.args, **self.kwargs)
            return self.ds

        def __exit__(self, *exc):
            nonlocal now
            with guard:
                self.ds.close()
                now -= 1

    monkeypatch.setattr(imerg_rainfall.netCDF4, "Dataset", Tracked)
    with ThreadPoolExecutor(6) as pool:
        days = list(pool.map(lambda _: imerg_rainfall._read_day(path, [24.5, 89.5]), range(12)))
    assert most == 1
    assert all(day["center_cell_mm_day"] == 5.0 for day in days)
