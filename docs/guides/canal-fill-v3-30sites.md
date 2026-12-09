# Canal Filling v3 (31 Urban Canal Sites + Multi-Year NDBI/NDVI Trends)

Evaluated on **302 confirmed persistent rasters** across **31 Bangladesh sites** (`765,687` sampled pixels, `10.30%` persistent loss rate).

| Run | Sites | Features | LOPO AUC | LOPO Prec@10% | LOPO Brier | LOYO AUC | LOYO Prec@10% | LOYO Brier | Mean AUC |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Previous v2 GBDT ([19-site](file:///c:/Users/LENOVO/OneDrive/Documents/CanalWatchAI/docs/guides/canal-fill-v2-ablation.md)) | 19 | 22f | 0.8725 | 51.9% | 0.0702 | 0.8758 | 50.9% | 0.0737 | 0.8741 |
| Expanded (`v2_22f`) | 31 | 22f | 0.8823 | 51.6% | 0.0669 | 0.8817 | 51.3% | 0.0687 | **0.8820** |
| Expanded (`v3_24f`, +NDBI/NDVI slopes) | 31 | 24f | 0.8805 | 51.3% | 0.0671 | 0.8843 | 52.2% | 0.0676 | **0.8824** |

**Decision:** `use_item4b=True` (`24` features, mean AUC **0.8824**). Saved into `canal_fill_gbdt_v2.joblib`.
