"""Canal hand-label kit: labeling page and scoring."""
from __future__ import annotations

import csv
import json
from urllib.parse import parse_qs, urlparse

import pytest

import canal_label_page as clp

FIELDS = ["point_id", "site", "canal_name", "longitude", "latitude", "before_date", "after_date",
          "label", "confidence", "imagery_used", "notes"]


def _write_sheet(path, n=3):
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for i in range(n):
            w.writerow({"point_id": f"p{i}", "site": "s", "canal_name": "</script>", "longitude": 90.4 + i / 100,
                        "latitude": 23.7, "before_date": "2025-12-18", "after_date": "2026-12-01",
                        "label": "", "confidence": "", "imagery_used": "", "notes": ""})


def test_copernicus_url_window_and_location():
    q = parse_qs(urlparse(clp.copernicus_url(23.7, 90.4, "2026-01-05")).query)
    assert q["lat"] == ["23.7"] and q["lng"] == ["90.4"]
    assert q["fromTime"][0].startswith("2025-12-26") and q["toTime"][0].startswith("2026-01-15")
    assert q["datasetId"] == ["S2_L2A_CDAS"]


def test_write_page_embeds_all_rows_safely(tmp_path):
    sheet = tmp_path / "sheet.csv"
    _write_sheet(sheet, n=4)
    html = clp.write_page(sheet, tmp_path / "page.html").read_text(encoding="utf-8")
    assert html.count("</script>") == 1, "embedded data must not close the script tag early"
    rows = json.loads(html.split("const ROWS = ", 1)[1].split(";\n", 1)[0])
    assert [r["point_id"] for r in rows] == ["p0", "p1", "p2", "p3"]
    assert all(r["_before_url"] and r["_after_url"] for r in rows)
    fields = json.loads(html.split("const FIELDS = ", 1)[1].split(";\n", 1)[0])
    assert fields == FIELDS, "export must keep the sheet's columns so the scorer can read it"


def test_score_reads_export_from_another_folder(tmp_path, monkeypatch):
    kit = pytest.importorskip("build_canal_label_kit")
    kit_dir, downloads = tmp_path / "kit", tmp_path / "downloads"
    kit_dir.mkdir(); downloads.mkdir()
    monkeypatch.setattr(kit, "KIT_DIR", kit_dir)
    monkeypatch.setattr(kit, "SCORE_MD", tmp_path / "score.md")
    labels = ["filled"] * 10 + ["clear"] * 12
    with (kit_dir / "canal_label_key.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["point_id", "analysis_id", "sample_stratum", "rule_water_loss", "risk_rank_score"])
        for i, lab in enumerate(labels):
            w.writerow([f"p{i}", "a", "random", int(lab == "filled"), 1.0 if lab == "filled" else 0.0])
    with (downloads / "canal_label_sheet_filled.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for i, lab in enumerate(labels):
            w.writerow({"point_id": f"p{i}", "label": lab})
    kit.score(downloads / "canal_label_sheet_filled.csv")
    out = json.loads((tmp_path / "score.md").read_text(encoding="utf-8").split("```json\n")[1].split("```")[0])
    assert out["labels"] == 22 and out["positives"] == 10
    assert out["rule_precision"] == 1.0 and out["rule_recall"] == 1.0
    assert out["risk rank score"]["auc"] == 1.0


def test_score_refuses_too_few_labels(tmp_path, monkeypatch):
    kit = pytest.importorskip("build_canal_label_kit")
    monkeypatch.setattr(kit, "KIT_DIR", tmp_path)
    (tmp_path / "canal_label_key.csv").write_text("point_id,rule_water_loss,risk_rank_score\n", encoding="utf-8")
    sheet = tmp_path / "s.csv"
    _write_sheet(sheet)
    with pytest.raises(SystemExit):
        kit.score(sheet)
