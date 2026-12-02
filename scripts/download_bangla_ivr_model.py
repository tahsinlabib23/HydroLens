from __future__ import annotations

import hashlib
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.settings import DATA_DIR


MODEL_DIR = DATA_DIR / "telephony_prompts" / "model"
MODEL_FOLDER_URL = "https://huggingface.co/rhasspy/piper-voices/tree/main/bn/bn_BD/google/medium"
FILES = {
    "bn_BD-google-medium.onnx": "https://huggingface.co/rhasspy/piper-voices/resolve/main/bn/bn_BD/google/medium/bn_BD-google-medium.onnx?download=true",
    "bn_BD-google-medium.onnx.json": "https://huggingface.co/rhasspy/piper-voices/resolve/main/bn/bn_BD/google/medium/bn_BD-google-medium.onnx.json?download=true",
    "MODEL_CARD": "https://huggingface.co/rhasspy/piper-voices/resolve/main/bn/bn_BD/google/medium/MODEL_CARD?download=true",
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download_file(name: str, url: str, target: Path) -> None:
    if target.is_file() and target.stat().st_size:
        print(f"Keeping existing {name} ({target.stat().st_size:,} bytes)")
        return

    temporary = target.with_name(target.name + ".download")
    request = urllib.request.Request(url, headers={"User-Agent": "CanalWatchAI/0.1 (local data setup)"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response, temporary.open("wb") as output:
            while chunk := response.read(1024 * 1024):
                output.write(chunk)
        if not temporary.stat().st_size:
            raise RuntimeError(f"Empty download: {name}")
        temporary.replace(target)
    except Exception:
        if temporary.exists():
            temporary.unlink()
        raise
    print(f"Downloaded {name} ({target.stat().st_size:,} bytes)")


def main() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name, url in FILES.items():
        download_file(name, url, MODEL_DIR / name)

    manifest = {
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "model_folder": MODEL_FOLDER_URL,
        "model": "bn_BD-google-medium",
        "model_license_repository_metadata": "MIT",
        "model_card": "MODEL_CARD",
        "dataset_attribution": [
            "OpenSLR 37; CC BY-SA 4.0; http://www.openslr.org/37/",
            "CMU Indic; see terms in MODEL_CARD; http://festvox.org/cmu_indic/index.html",
        ],
        "files": {
            name: {"size_bytes": (MODEL_DIR / name).stat().st_size, "sha256": sha256(MODEL_DIR / name)}
            for name in FILES
        },
    }
    (MODEL_DIR / "source.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote provenance to {MODEL_DIR / 'source.json'}")


if __name__ == "__main__":
    main()
