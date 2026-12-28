# SceneAI detector baseline v1

From the repository root on Windows, run this in PowerShell with the existing server environment and local weights.

```powershell
Set-Location server; .\.venv\Scripts\python.exe -m benchmark.run
```

From server on other platforms run `python -m benchmark.run` in the activated environment. The script prints the report and replaces only benchmark/latest.json. Compare it with baseline-v1.json. Inputs are checksum locked. Never replace the baseline for a changed fixture or annotation. Increment the suite version instead.

## Scope

Two installed Ultralytics sample photos (bus.jpg and zidane.jpg), manually marked for visible foreground people and buses only. Eight cases cover the originals, dimming, Gaussian blur, a miniature inset, a synthetic 2 by 2 crowd mosaic and two negative queries. These correlated cases catch regressions. They cannot estimate general accuracy, calibrate classes or stand in for real crowds. No images or weights are included. See the [model documentation](https://docs.ultralytics.com/models/yolo26/), [package release](https://pypi.org/project/ultralytics/8.4.244/) and [AGPL-3.0 and enterprise terms](https://www.ultralytics.com/license).

Calls the existing ModelManager.detect on CPU with requested confidence 0.15 (currently raised to 0.20 internally). Only the two labeled classes are scored. Any returned box for an absent query counts against the requested class. Precision, recall and F1 use IoU 0.50. Confidence-ranked predictions match at most one unused truth per frame. AP interpolates precision at 101 recall points. mAP averages both classes, with ten IoU thresholds from 0.50 to 0.95 for mAP50-95. These are threshold-limited application metrics. Latency times one detect call per case after one warm-up, excluding decoding and HTTP. Timing varies with hardware and load.

## Phase 0 audit

Base commit baf1b5e. Intel i7-13650HX, 23.71 GiB usable RAM, Intel UHD and RTX 4050 Laptop (6141 MiB VRAM). Both runs reproduced the same mAP. The small case matched 1 of 5 and blur matched 2 of 5. Both negative queries returned zero boxes.

Original server tests 9 passed, then 11 passed including metric tests, one warning. Web unit tests 9 passed. Browser tests 8 passed including Expo, accounts, team edits and video. Web and mobile TypeScript checks and web production build passed. Web lint had 19 warnings and zero errors. No deployment in scope.

## Phase 1 and local Auto experiment

Run the same benchmark command to also produce thresholds.json. This sweep filters the returned scores, so it only covers cutoffs at or above the inference threshold. Candidate thresholds maximize F1 with ties favoring 0.20. The sample is too small to promote person 0.20 and bus 0.50 as calibrated production settings. Explicit request thresholds take precedence.

From server, run python -m benchmark.ablation to reproduce ablation.json with the installed YOLO26n segmentation checkpoint. The script checks the hash before inference. It tests the same eight images with a second full-frame pass triggered by any detection below 0.50. Matching uses class equality, one-to-one IoU of at least 0.50 and equal coordinate weights. The reported score is always from the primary detector. Agreement between related models can still be wrong.

| CPU run | mAP50 | mAP50-95 | Median ms |
| --- | ---: | ---: | ---: |
| Original | 0.5541 | 0.4121 | 361 |
| Phase 1 | 0.7964 | 0.6410 | 298 |
| Optional verification | 0.8131 | 0.6819 | 439 |

Timing varies. A repeat of Phase 1 took 356 ms median. In Analysis, Auto requires both local checkpoints. A box with no supporting match is uncertain, including when verification is skipped. Colour queries cannot be confirmed by geometry alone. This experiment does not measure open-vocabulary performance.
