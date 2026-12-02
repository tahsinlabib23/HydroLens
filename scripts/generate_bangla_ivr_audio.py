from __future__ import annotations

import hashlib
import json
import sys
import wave
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.ivr_prompts import PROMPTS
from canalwatchai.settings import DATA_DIR

RUNTIME_DIR = DATA_DIR / "tts_runtime"
OUTPUT_DIR = DATA_DIR / "telephony_prompts"
MODEL_DIR = OUTPUT_DIR / "model"
MODEL_PATH = MODEL_DIR / "bn_BD-google-medium.onnx"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    if not MODEL_PATH.is_file() or not MODEL_PATH.with_name(MODEL_PATH.name + ".json").is_file():
        raise SystemExit(
            "Bangla voice model is missing. Download bn_BD-google-medium.onnx and its .json "
            "from https://huggingface.co/rhasspy/piper-voices/tree/main/bn/bn_BD/google/medium"
        )

    sys.path.insert(0, str(RUNTIME_DIR))
    try:
        from piper import PiperVoice
    except ImportError as exc:
        raise SystemExit(
            "Optional Piper runtime is missing. Install it with: "
            "python -m pip install --target .data/tts_runtime -r requirements-tts.txt"
        ) from exc

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    voice = PiperVoice.load(str(MODEL_PATH))
    prompt_records = {}
    for prompt_id, text in PROMPTS.items():
        path = OUTPUT_DIR / f"{prompt_id}.wav"
        with wave.open(str(path), "wb") as wav_file:
            voice.synthesize_wav(text, wav_file)
        with wave.open(str(path), "rb") as wav_file:
            audio_metadata = {
                "channels": wav_file.getnchannels(),
                "sample_width_bytes": wav_file.getsampwidth(),
                "sample_rate_hz": wav_file.getframerate(),
                "frames": wav_file.getnframes(),
            }
        prompt_records[prompt_id] = {
            "text_bn": text,
            "file": path.name,
            "size_bytes": path.stat().st_size,
            "sha256": sha256(path),
            **audio_metadata,
        }
        print(f"Generated {path.name} ({path.stat().st_size:,} bytes)")

    manifest = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "locale_claim": "bn-BD model, with bn-IN also listed by the model card",
        "review_status": "machine-generated draft; pronunciation and wording not yet reviewed by a local Bangla speaker",
        "model": "bn_BD-google-medium",
        "model_source": "https://huggingface.co/rhasspy/piper-voices/tree/main/bn/bn_BD/google/medium",
        "model_card": "https://huggingface.co/rhasspy/piper-voices/blob/main/bn/bn_BD/google/medium/MODEL_CARD",
        "model_sha256": sha256(MODEL_PATH),
        "piper_version": "1.8.0",
        "piper_license": "GPL-3.0-or-later",
        "training_data_attribution": [
            "OpenSLR 37; CC BY-SA 4.0; http://www.openslr.org/37/",
            "CMU Indic; license and notices are reproduced in the model card; http://festvox.org/cmu_indic/index.html",
        ],
        "distribution_note": "Keep source attribution and review the model-card terms before distributing generated audio.",
        "prompts": prompt_records,
    }
    (OUTPUT_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Wrote {OUTPUT_DIR / 'manifest.json'}")


if __name__ == "__main__":
    main()
