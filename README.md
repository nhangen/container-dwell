# Port of LA Vessel Congestion Baseline

[![CI](https://github.com/nhangen/container-dwell/actions/workflows/ci.yml/badge.svg)](https://github.com/nhangen/container-dwell/actions/workflows/ci.yml)

This repo forecasts how many container vessels will sit at berth at the Port of Los Angeles on the next business day (`vessels_berth`). It uses only public feeds: Port of LA operational reports, monthly TEU statistics, and Bureau of Transportation Statistics (BTS) freight indicators. The pipeline lags each feature to the date its source publishes it, so the walk-forward test sees no future data.

**Read more:** [technical note (PDF)](manuscript/paper.pdf) · [LaTeX source](manuscript/paper.tex) · [result CSVs](artifacts/)

## Results at a glance

| Test window | Best model | MAE (vessels) | Compared with persistence |
| --- | --- | ---: | --- |
| 2026, 115 business days | RidgeCV | 1.74 | 24.3% lower (2.30) |
| 2021–2026, 1,053 days | SARIMAX, core features | 1.52 | 14.6% lower (1.78) |

- **The weekly carrier-alliance cycle drives accuracy.** Mondays and Tuesdays averaged about 9.1 vessels at berth in 2026, and Wednesday through Friday averaged 11.9 to 12.7. Persistence swings badly across those turns, and RidgeCV tracks both the level and the weekly phase.
- **Macro and inland feeds add nothing at a one-day horizon.** Lagged monthly TEUs, national vessel capacity, and rail dwell raise RidgeCV RMSE from 2.17 to 2.22. Their publication lag turns them into step functions.
- **SARIMAX and RidgeCV tie over five years** (paired t-test, p = 0.37), so choose SARIMAX for intervals and RidgeCV for speed. SARIMAX adds 95% prediction intervals, which cover 90.0% of days. Coverage is 97% on days with 9 to 12 vessels but only 82% at 17 or more.
- **Fridays carry the largest bias.** Friday forecasts run 1.14 vessels low across the June to November test window.
- **Yard congestion is a separate problem.** The share of import boxes dwelling 9+ days barely correlates with berth residuals (r = −0.034 over 81 days).

> [!NOTE]
> The multi-year MAE is not a like-for-like gain from extra history. RidgeCV scores 1.83 on the same 115 days of 2026 when trained on multi-year data, against 1.74 when trained on 2026 alone. The extra history mainly improves SARIMAX interval coverage on those days (81.7% to 87.0%). See [Caveats](#caveats).

![Daily vessels at berth, yard dwell, and monthly TEUs](figures/01_data_overview.png)

## Quick start

```bash
pip install -r requirements.txt   # a live refetch also needs poppler (pdftotext)

python3 run_pipeline.py --skip-fetch                  # reproduce the results below from cached data/
python3 run_pipeline.py --skip-fetch --multiyear-eval # add the 2021–2026 run (long; *_multiyear artifacts)
python3 run_pipeline.py                               # refetch live feeds; overwrites data/ and artifacts/
pytest -q                                             # unit and leakage tests
```

## Repository layout

| Path | Contents |
| --- | --- |
| `src/fetch_data.py` | Downloads and parses the public feeds |
| `src/features.py` | Builds causal lags, rolling windows, and calendar flags |
| `src/train_eval.py` | Runs walk-forward validation and significance tests |
| `src/plot_charts.py` | Renders the charts in `figures/` |
| `data/` | Cached source data and modeling tables |
| `artifacts/` | Metrics, predictions, coefficients, and ablations |
| `manuscript/` | Technical note |
| `app/` | Berth Watch interactive 3D replay (Vite + Three.js) |

## Interactive replay

An interactive 3D Three.js time-lapse of the Port of Los Angeles (`app/`) replays the 115-day 2026 walk-forward test, comparing each forecast model side by side against the actual number of vessels at berth.

```bash
cd app
npm ci
npm run dev     # start local Vite dev server (regenerates public/data/replay.json)
npm test        # run Vitest unit tests
npm run build   # production bundle in app/dist/
```

The harbor view opens centered on the main container quay. Drag to orbit, right-drag (or Shift-drag) to pan, scroll to zoom toward the cursor (out to 15 km, far enough to see the whole port), and use the arrow keys to pan. Use `1` (`HARBOR`) and `2` (`QUAY`) to reset to either camera view, `PAUSE` / `1X` / `3X` / `10X` to control replay speed, the restart button to go back to the first day, **Go to** to pause on any date in the window (a date the replay skips snaps to the nearest replay day), and click any model card or bar in **Last Two Weeks** to inspect its misses. If WebGL2 is unavailable or the frame rate stays below 20 fps for 3 seconds while the scene starts, the view swaps to the pre-rendered looping video while keeping all UI controls active.

- **Recorded:** ship counts, departures, offshore counts, average days at berth, 20-day rolling averages, forecasts, and SARIMAX 95% prediction intervals from the 2026 walk-forward test (`artifacts/walkforward_predictions.csv`, `artifacts/metrics.csv`, `data/pola_daily_vessels.csv`, and `data/modeling_dataset.csv`).
- **Illustration:** the 3D harbor layout is simplified from the public port map; ship, crane, RTG, and truck motion is a looping time-lapse; which terminal each ship uses and which ships count as unexpected are assigned deterministically per day.
- **3D model credits:** Containers: ["Container Pack" by drcrazzie](https://sketchfab.com/3d-models/container-pack-0d416a9bcfc14978aa50e80281dfe9a5) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), resized. Ships and cranes: "SCS Aberfan" by martyn169, "SY Carola" by ScottishMaritimeMuseum, "Hero prop - Harbour Crane" by assetfactory, and a ship deck crane, from Sketchfab, sliced into parts.
- **Analytics:** `app/index.html` loads Google Analytics 4 (`googletagmanager.com/gtag/js`) for property `Berth Watch (container-dwell.pages.dev)` (`G-L0FLF1BM8N`) and tracks link/button clicks via `site_click`. The tag loads only on the canonical demo, so local and preview builds do not send events to this property.
- **Deploy layout:** the Cloudflare Pages upload puts `app/dist/` under `demo/` and `app/root/index.html` at the site root. The root page carries the same social card as the demo, so links to the bare domain unfurl, and it redirects visitors to `/demo/`.

## Why berth count

Two common congestion proxies broke during the study window, but berth count did not.

- **Anchorage queue:** LA–Long Beach ships awaiting berth fell from 25–106 in 2021–2022 to 0–4 in 2023–2026. A model trained across that shift is brittle.
- **Truck travel index:** the FHWA LA–Long Beach truck Planning Time Index dropped from 4.07 to 2.25 in June 2026 after a methodology change, and truck speed jumped from 20.6 to 26.4 mph.
- **Vessels at berth:** the Port of LA Wharfinger series has 225 consistent business days in 2026, ranging from 3 to 18 vessels (mean 10.98, standard deviation 2.85).

## Data sources

| Dataset | Window | Use |
| --- | --- | --- |
| [POLA daily container vessel activity](https://www.portoflosangeles.org/business/supply-chain/ships) | 225 business days, 2026-01-02 to 2026-11-25 | Target, anchor count, departures, berth dwell, live 16-vessel roster |
| [POLA annual activity summaries](https://www.portoflosangeles.org/business/supply-chain/ships), via Internet Archive | 2015-03-17 to 2025-05-15 (2,753 daily rows with the live 2026 PDF) | Multi-year history (2021 peak: mean 16.2, max 22) |
| [POLA shipping line rotations](https://www.portoflosangeles.org/business/supply-chain/ships) | October 2026 schedule | Explains the weekly alliance cycle |
| [POLA monthly TEU statistics](https://www.portoflosangeles.org/business/statistics/container-statistics) | 94 months, 2019-01 to 2026-10 | Loaded imports and exports, empty exports, total TEUs |
| [BTS supply chain indicators](https://data.transportation.gov/d/y5ut-ibwt) | Weekly, 2019-01 to 2026-11 | Vessel TEU capacity, ships awaiting berth, Barstow and West Colton rail dwell |
| [The Dwell import box dwell](https://the-dwell.com/boxdwell/los-angeles-import-containers) | 81 business days, 2026-07-20 to 2026-11-25 | Share of boxes at 9+ days, used to check residuals |

The current daily PDF resets each January, and the port's live site blocks automated requests, so earlier years come from `web.archive.org`. No public snapshot covers 2025-05-16 to 2025-12-31.

## Method

The modeling table holds 205 days (features from 2026-01-30 to 2026-11-24, targets from 2026-02-02 to 2026-11-25). Three rules keep it causal:

- **Monthly TEUs** join backward on `month_end + 15 days`, which matches the port's mid-month release.
- **Weekly BTS series** carry a 7-day lag (3 days for MARAD queue counts) before the backward join.
- **Zero-departure days** report `avg_days_berth = 0`, so `dwell_roll5` masks them before averaging.

The **core set** has 21 features: current berth, anchor, departure, and dwell values; berth lags 1, 2, 3, and 5; departure lags 1 and 2; 5-day rolling means of berth, anchor, departure, and dwell, plus a 20-day berth mean; and target weekday flags plus `next_gap_days` for Monday reports that absorb weekend departures. The **extended set** adds `loaded_imports_teu`, `empty_export_share`, `us_vessel_teu_cap`, `barstow_bnsf_dwell_hrs`, and `lalb_ships_awaiting`.

Validation uses an expanding window with a 90-day minimum and scores the last 115 business days (2026-06-11 to 2026-11-25). RidgeCV picks its L2 penalty inside each training fold.

## Full results

<details>
<summary>2026 walk-forward, 115 evaluation days</summary>

| Model | Features | MAE | RMSE | R² | Bias | P90 abs. error |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **RidgeCV** | **Core** | **1.74** | **2.17** | **0.273** | +0.39 | **3.48** |
| HistGBR | Core | 1.76 | 2.24 | 0.230 | +0.41 | 3.63 |
| RandomForest | Core | 1.81 | 2.28 | 0.201 | +0.52 | 3.51 |
| RidgeCV | Extended | 1.74 | 2.22 | 0.244 | +0.16 | 3.85 |
| HistGBR | Extended | 1.81 | 2.27 | 0.206 | +0.37 | 3.77 |
| Day-of-week mean | Baseline | 2.28 | 2.77 | −0.182 | +1.67 | 4.44 |
| Persistence | Baseline | 2.30 | 2.95 | −0.345 | +0.02 | 5.00 |
| Expanding mean | Baseline | 2.42 | 3.05 | −0.430 | +1.63 | 5.07 |
| SARIMAX | Core | 1.79 | 2.26 | 0.212 | +0.50 | 3.96 |

</details>

<details>
<summary>2021–2026 walk-forward, 1,053 evaluation days</summary>

The run spans 1,143 observations in two continuous daily blocks. Rows whose lags would bridge a data gap are masked. The 2026 run uses only the last continuous block (`continuous_only=True`), and lag construction trims its 225 days to 205 rows.

| Model | Features | MAE | RMSE | R² | Bias | P90 abs. error |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **SARIMAX (1,0,1)×(1,0,0,5)** | **Core as exogenous** | **1.52** | **1.93** | **0.602** | +0.00 | **3.16** |
| RidgeCV | Core | 1.53 | 1.94 | 0.599 | −0.06 | 3.18 |
| RandomForest | Core | 1.56 | 1.97 | 0.584 | +0.12 | 3.27 |
| HistGBR | Core | 1.57 | 1.99 | 0.579 | +0.03 | 3.32 |
| Persistence | Baseline | 1.78 | 2.32 | 0.427 | +0.00 | 4.00 |
| Day-of-week mean | Baseline | 2.80 | 3.50 | −0.308 | −2.15 | 5.73 |

</details>

![Walk-forward predictions and residuals](figures/02_walkforward_predictions_and_errors.png)

![Model MAE, MAE by weekday, and top RidgeCV coefficients](figures/03_error_diagnostics.png)

![SARIMAX 95% intervals and coverage](figures/04_sarimax_intervals.png)

## Caveats

- **Pooled multi-year error flatters history.** Trained on multi-year data, RidgeCV MAE on the 2026 test days rises from 1.74 to 1.83, and SARIMAX holds roughly flat (1.79 to 1.80). The lower pooled MAE mostly reflects an easier, higher-variance window.
- **Most SARIMAX fits do not converge.** Fits are capped at 50 L-BFGS iterations, and 1,047 of 1,053 core-feature fits do not converge (see the `SARIMAX_converged` column). The extended-feature run does not converge on 1,051 of 1,053, and no 2026-only fit converges. Refits at 500 iterations moved forecasts by up to about 0.3 vessels, and most still did not converge. Treat its parameters and its narrow edge over RidgeCV as approximate.
- **The p-values are optimistic.** The paired t-tests treat days as independent. SARIMAX still beats persistence (p = 4e-16) and the day-of-week mean (p = 5e-57) after a Bonferroni correction across 21 pairs, but its edge over HistGBR (p = 0.03) does not survive. A Diebold-Mariano test with HAC errors is the stricter check.
- **Intervals under-cover both tails.** Coverage is 97% on days with 9 to 12 vessels. It falls to 85% on quiet days of 8 or fewer, 84% at 13 to 16, and 82% at 17 or more, because Gaussian errors miss fat tails.
- **SARIMAX state crosses the 2025 gap.** It fits the training rows as one series, so its AR and seasonal state carries into the first few forecasts after the hole.

## Next steps

1. **Archive vessel departure schedules.** The daily PDF shows a live roster (mean scheduled stay 4.81 days) but keeps no history. Daily archiving, or inbound AIS arrival data out to 40 nautical miles, would target the remaining 1.7-vessel arrival error.
2. **Model the Monday batch.** Wharfinger reports fold Friday-evening through Sunday departures into Monday (9 to 13 departures against 0 to 4 midweek).
3. **Extend training to 2015.** The extended features need BTS rail and queue data, which starts in July 2021. Archiving the live PDF before each year-end prevents another gap.
4. **Calibrate intervals by regime.** Conformal or quantile-GBDT intervals would fix surge-day overconfidence.
