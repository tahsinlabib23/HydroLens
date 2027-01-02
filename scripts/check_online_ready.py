"""Is the site safe to show to the public? Only looks; changes nothing.

  python scripts/check_online_ready.py                          the settings and data of this copy of the app
  python scripts/check_online_ready.py https://the-site.org     also looks at the running site from outside

Ends with 1 if something must be fixed first.
"""
from __future__ import annotations

import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import requests  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from canalwatchai import database, ops_health, settings  # noqa: E402

Result = tuple[bool, str]
CLOSED = ("/api/v1/ops/field-checks", "/api/v1/health/ops", "/.env", "/.data/canalwatch.db")


def settings_checks() -> list[Result]:
    with database.engine.connect() as conn:
        admins = conn.execute(select(func.count()).select_from(database.users).where(
            database.users.c.role == "agency_admin", database.users.c.active.is_(True))).scalar_one()
    backup = ops_health.last_backup()
    return [
        (database.engine.dialect.name == "postgresql", "The database is PostgreSQL (scripts/copy_database.py moves the data)"),
        (settings.PUBLIC_BASE_URL.startswith("https://"), "PUBLIC_BASE_URL is the site's https:// address"),
        (bool(settings.PRIVACY_CONTACT), "PRIVACY_CONTACT says where people can ask about their information"),
        (admins > 0, "There is an active admin account (scripts/manage_accounts.py add-admin)"),
        (backup is not None and not ops_health._older_than(backup["at"], ops_health.BACKUP_MAX_DAYS),
         f"There is a database backup from the last {ops_health.BACKUP_MAX_DAYS} days (scripts/backup_db.py)"),
    ]


def site_checks(url: str) -> list[Result]:
    base, host = url.rstrip("/"), urlsplit(url).netloc
    get = lambda path, **kw: requests.get(base + path, timeout=30, allow_redirects=False, **kw)  # noqa: E731
    home = get("/")
    headers = home.headers
    out = [
        (home.status_code == 200, "The first page opens"),
        ("content-security-policy" in headers and headers.get("x-content-type-options") == "nosniff", "The browser safety rules are sent"),
        (get("/api/v1/health").json().get("database") == "ok", "The database answers"),
        (requests.post(f"{base}/api/v1/auth/logout", timeout=30, headers={"Origin": "https://another-site.example"}).status_code == 403,
         "A request sent from another website is refused"),
    ]
    out += [(get(path).status_code in (401, 403, 404), f"{path} is closed to visitors") for path in CLOSED]
    if url.startswith("https://"):
        plain = requests.get(f"http://{host}/", timeout=30, allow_redirects=False)
        out.append((plain.status_code in (301, 302, 307, 308) and plain.headers.get("location", "").startswith("https://"),
                    "The http:// address sends people to https://"))
    else:
        out.append((False, "The address starts with https://"))
    return out


def main(args: list[str]) -> int:
    results = settings_checks()
    if args:
        try:
            results += site_checks(args[0])
        except (requests.RequestException, ValueError) as exc:
            results.append((False, f"The site could be read ({type(exc).__name__})"))
    for ok, text in results:
        print("ok      " if ok else "TO FIX  ", text)
    left = sum(not ok for ok, _ in results)
    print(f"\n{left} to fix." if left else "\nAll checks passed. Also ask someone else to test the security.")
    return 1 if left else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
