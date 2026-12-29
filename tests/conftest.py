"""Test setup: point the app at a throwaway data folder before anything imports it.

Settings read DATA_DIR / DATABASE_URL at import time, so these must be set here, at the top of
conftest, before any `canalwatchai` import. Tests never touch .data/canalwatch.db or the network.
"""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_TMP = Path(tempfile.mkdtemp(prefix="canalwatch-test-"))
os.environ["DATA_DIR"] = str(_TMP)
os.environ["DATABASE_URL"] = f"sqlite:///{(_TMP / 'test.db').as_posix()}"
os.environ["CELERY_BROKER_URL"] = ""
os.environ["PUBLIC_BASE_URL"] = ""
os.environ["PREPARE_FORECASTS"] = "0"  # no background work during tests
os.environ["VERTEX_API_KEY"] = ""  # never call the paid assistant from a test

for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import pytest  # noqa: E402

REAL_MODELS_DIR = ROOT / ".data" / "models"


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from canalwatchai.main import app

    with TestClient(app) as c:  # runs startup (creates tables, seeds pilot regions)
        yield c


@pytest.fixture(autouse=True)
def fresh_limits():
    """Each test starts with its own allowance."""
    from canalwatchai import limits
    limits.reset()


@pytest.fixture(scope="session")
def login_as(client):
    """login_as("agency_admin", "Name") gives the headers of a logged-in official."""
    import secrets

    from canalwatchai import auth

    auth._N = 2 ** 10  # the same hashing with less work, so the tests stay quick

    def make(role: str, name: str = "Officer") -> dict[str, str]:
        user, _ = auth.add(f"t{secrets.token_hex(6)}", name, role, password=secrets.token_urlsafe(16))
        return {"Cookie": f"{auth.COOKIE}={auth.start_session(user['id'])}"}

    return make
