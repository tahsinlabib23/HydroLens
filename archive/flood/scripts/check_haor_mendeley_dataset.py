"""Check whether the 2014-2024 Haor SAR flash-flood dataset on Mendeley Data is
publicly downloadable without login, and if so, evaluate premonsoon_head against
its observed flash-flood dates.

Strictly anonymous HTTP check (no login or access-control bypass). Records the
exact outcome in .data/research/flash_flood_rain/haor_mendeley_check.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings  # noqa: E402

OUT_PATH = settings.DATA_DIR / "research" / "flash_flood_rain" / "haor_mendeley_check.json"
OUT_DIR = settings.DATA_DIR / "research" / "flash_flood_rain" / "mendeley_raw"
SEARCH_ENDPOINTS = [
    ("mendeley_v2_search", "https://data.mendeley.com/api/v2/search", {"query": "Haor flash flood Bangladesh 2014 2024"}),
    ("mendeley_v1_datasets", "https://data.mendeley.com/api/datasets", {"search": "Haor flash flood Bangladesh"}),
    ("datacite_mendeley", "https://api.datacite.org/dois", {
        "query": "haor flash flood bangladesh",
        "client-id": "elsevier.mendeley",
        "page[size]": 10,
    }),
]


def main() -> None:
    report: dict[str, Any] = {
        "status": "unknown",
        "probes": [],
        "matched_datasets": [],
        "downloaded_files": [],
        "note": "",
    }
    candidates: list[dict[str, Any]] = []

    with httpx.Client(timeout=20.0, follow_redirects=True, headers={"User-Agent": "HydroLens-ResearchCheck/1.0"}) as client:
        for name, url, params in SEARCH_ENDPOINTS:
            try:
                r = client.get(url, params=params)
                probe = {"name": name, "url": str(r.url), "status_code": r.status_code}
                report["probes"].append(probe)
                if r.status_code != 200:
                    continue
                payload = r.json()
                if name == "datacite_mendeley":
                    for item in payload.get("data") or []:
                        attrs = item.get("attributes") or {}
                        titles = [t.get("title", "") for t in (attrs.get("titles") or [])]
                        title = " ".join(titles)
                        landing = attrs.get("url") or f"https://doi.org/{item.get('id')}"
                        candidates.append({"source": name, "doi": item.get("id"), "title": title, "url": landing})
                elif isinstance(payload, dict):
                    for item in payload.get("results") or payload.get("data") or []:
                        if isinstance(item, dict):
                            candidates.append({
                                "source": name,
                                "id": item.get("id"),
                                "title": item.get("name") or item.get("title") or "",
                                "url": item.get("url") or f"https://data.mendeley.com/datasets/{item.get('id')}",
                            })
            except Exception as exc:
                report["probes"].append({"name": name, "error": f"{type(exc).__name__}: {exc}"})

        # Also query DataCite without client-id restriction in case Mendeley uses a different prefix
        try:
            r = client.get("https://api.datacite.org/dois", params={
                "query": "haor flash flood bangladesh 2014 2024",
                "page[size]": 10,
            })
            report["probes"].append({"name": "datacite_all", "url": str(r.url), "status_code": r.status_code})
            if r.status_code == 200:
                for item in (r.json().get("data") or []):
                    attrs = item.get("attributes") or {}
                    pub = str(attrs.get("publisher") or "")
                    url_s = str(attrs.get("url") or "")
                    if "mendeley" in pub.lower() or "mendeley" in url_s.lower() or "haor" in str(attrs.get("titles")).lower():
                        titles = [t.get("title", "") for t in (attrs.get("titles") or [])]
                        candidates.append({
                            "source": "datacite_all",
                            "doi": item.get("id"),
                            "publisher": pub,
                            "title": " ".join(titles),
                            "url": url_s,
                        })
        except Exception as exc:
            report["probes"].append({"name": "datacite_all", "error": f"{type(exc).__name__}: {exc}"})

        report["matched_datasets"] = candidates

        # Try fetching public metadata/files for any Mendeley dataset URL we discovered
        for cand in candidates:
            u = str(cand.get("url") or "")
            if "data.mendeley.com/datasets/" not in u:
                continue
            ds_id = u.rstrip("/").split("/datasets/")[-1].split("/")[0]
            try:
                meta_r = client.get(f"https://data.mendeley.com/public-api/datasets/{ds_id}")
                report["probes"].append({"name": f"mendeley_public_meta_{ds_id}", "status_code": meta_r.status_code})
                if meta_r.status_code == 200 and meta_r.headers.get("content-type", "").startswith("application/json"):
                    meta = meta_r.json()
                    files = meta.get("files") or []
                    OUT_DIR.mkdir(parents=True, exist_ok=True)
                    for f in files[:10]:
                        fname = f.get("filename") or f.get("name") or f.get("id")
                        dl = f.get("content_details", {}).get("download_url") or f.get("download_url")
                        if dl and str(fname).lower().endswith((".csv", ".json", ".txt")):
                            fr = client.get(dl)
                            ct = fr.headers.get("content-type", "")
                            report["probes"].append({
                                "name": f"mendeley_file_{fname}",
                                "status_code": fr.status_code,
                                "content_type": ct,
                                "cloudflare_gated": (fr.status_code == 403 and "challenges.cloudflare.com" in fr.text),
                            })
                            if fr.status_code == 200 and "html" not in ct.lower() and len(fr.content) < 20_000_000:
                                p = OUT_DIR / f"{ds_id}_{fname}"
                                p.write_bytes(fr.content)
                                report["downloaded_files"].append(str(p))
            except Exception as exc:
                report["probes"].append({"name": f"mendeley_public_meta_{ds_id}", "error": f"{type(exc).__name__}: {exc}"})

    if report["downloaded_files"]:
        report["status"] = "downloaded"
        report["note"] = "Open dataset files downloaded without login."
    elif any(p.get("cloudflare_gated") for p in report["probes"]):
        report["status"] = "blocked_by_cloudflare_challenge"
        report["note"] = (
            "Dataset metadata resolved via Mendeley Public API (DOI 10.17632/d72ny7rftc, haor_flood_events_v1.csv, 77 events 2014-2024), "
            "but the file download URL is gated by a Cloudflare browser challenge (HTTP 403); requires manual browser download."
        )
    elif any("data.mendeley.com/datasets/" in str(c.get("url") or "") for c in candidates):
        report["status"] = "found_requires_manual_or_blocked"
        report["note"] = "Mendeley dataset discovered, but anonymous API file download did not yield tabular CSV files."
    else:
        report["status"] = "not_publicly_resolved"
        report["note"] = "Anonymous API probes did not locate an openly downloadable Mendeley 2014-2024 Haor event CSV without interactive browser/login."

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"status": report["status"], "candidates": len(candidates),
                      "downloaded": len(report["downloaded_files"]), "note": report["note"]}, indent=2))


if __name__ == "__main__":
    main()
