# 2D JamUNet Scale-Up: 2 Training Reaches -> 12 Training Reaches

*Generated 2026-12-08T02:01:38.356807+00:00 by `scripts/run_jamunet_scaleup.py`.*

Trained on **12 reaches** (202 sequences, targets ≤ 2014): `sariakandi`, `kazipur`, `jamuna_chilmari`, `jamuna_gaibandha`, `jamuna_bahadurabad`, `jamuna_chouhali`, `jamuna_bera`, `padma_rajbari`, `padma_munshiganj`, `padma_shariatpur`, `meghna_char_bhairabi`, `meghna_bhola_east`.
Evaluated apples-to-apples on the exact same 4 unseen reaches and 2 time-held-out reaches as `jamunet-stage2.md`.

| Reach | Role | Pixel AUC: Stage-2 (2 reaches) | Stage-2 (Scaled) | DeepUNet (Scaled) | Bank Error (Half-Trend / S2-Scaled / Deep-Scaled) |
|---|---|---:|---:|---:|---|
| `jamuna_sirajganj_hotspots` | held-out reach (never trained on) | 0.914 | **0.922** | **0.925** | 76.0 m / 70.1 m / 71.6 m |
| `chandpur_meghna` | held-out reach (never trained on) | 0.908 | **0.905** | **0.915** | 25.9 m / 29.1 m / 28.2 m |
| `padma_23p62_90p04` | held-out reach (never trained on) | 0.919 | **0.92** | **0.928** | 27.1 m / 30.8 m / 30.4 m |
| `haimchar_meghna` | held-out reach (never trained on) | 0.913 | **0.925** | **0.926** | 35.1 m / 35.4 m / 36.6 m |
| `sariakandi` | training reach, test years 2015-2025 | 0.933 | **0.932** | **0.934** | 30.5 m / 42.3 m / 40.7 m |
| `kazipur` | training reach, test years 2015-2025 | 0.9 | **0.902** | **0.904** | 49.9 m / 45.9 m / 48.7 m |
