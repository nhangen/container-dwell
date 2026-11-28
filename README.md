# Port of LA Vessel Congestion Baseline (NodalAI Application Sample)

[![CI](https://github.com/nhangen/container-dwell/actions/workflows/ci.yml/badge.svg)](https://github.com/nhangen/container-dwell/actions/workflows/ci.yml)

A reproducible, leakage-free baseline predicting **next-business-day container vessels at berth** at the Port of Los Angeles (`vessels_berth`) from public Port of LA operational feeds, container TEU statistics, and Bureau of Transportation Statistics (BTS) freight indicators. See the typeset technical note in [manuscript/paper.pdf](manuscript/paper.pdf) ([LaTeX source](manuscript/paper.tex)).

> **Why berth count instead of offshore anchor queue or road PTI?**  
> Exploratory checks across public San Pedro Bay series showed two structural traps: (1) MARAD/Marine Exchange `LA-LB` ships awaiting berth dropped from 25–106 vessels in 2021–2022 to `0–4` vessels in 2023–2026, making multi-year regression brittle across the post-COVID regime shift; and (2) FHWA's LA–Long Beach truck Planning-Time Index (PTI) and truck speed jumped discontinuously in June 2026 (`4.07 -> 2.25` PTI; `20.6 -> 26.4` mph) due to a baseline/methodology step change. Port of LA's daily Wharfinger berth series provides 225 consistent business-day observations in 2026 (`3–18` vessels at berth, mean `10.98`, std `2.85`).

---

## 1. Public Data Sources & Attribution

| Dataset | Source | Granularity & Window | Role in Repo |
| --- | --- | --- | --- |
| **POLA Daily Container Vessel Activity** (`container-vessels-in-port.pdf`) | [Port of Los Angeles](https://www.portoflosangeles.org/business/supply-chain/ships) (Wharfinger Division) | `225` business days (`2026-01-02` – `2026-11-25`) | Core target (`vessels_berth`), anchor count, departures, avg berth dwell (`days`) + live 16-vessel berth roster |
| **POLA Annual Container Vessel Activity Summaries** (`Activity-Summary-YYYY`, 2015–2024) | [Port of Los Angeles](https://www.portoflosangeles.org/business/supply-chain/ships) — retrieved from Internet Archive snapshots of the port's Kentico CMS | `2,753` total daily rows (`2015-03-17` – `2026-11-25`); annual summaries cover 2015 (from 2015-03-17, the earliest archived rows) through 2024, a 2025-05-15 Wayback capture of the daily PDF covers 2025 Jan–May | Multi-year context for the 2026 target series (e.g. the 2021 congestion peak: mean `16.2` vessels/day, max `22`). The current daily PDF resets each January and live Kentico URLs are Cloudflare-blocked, so historical years are only stably available via `web.archive.org`. **Known gap: 2025-05-16 – 2025-12-31 has no surviving public snapshot.** |
| **POLA Shipping Line Services & Port Rotations** | [Port of Los Angeles](https://www.portoflosangeles.org/business/supply-chain/ships) (Oct 2026 PDF) | Static alliance schedule | Documents weekly carrier-alliance loop cadence driving day-of-week berthing waves |
| **POLA Monthly Container TEU Statistics** | [Port of Los Angeles](https://www.portoflosangeles.org/business/statistics/container-statistics) (2019–2026 HTML) | `94` months (`2019-01` – `2026-10`) | Loaded imports/exports, empty exports, total TEUs (`1,026,872` TEUs in Oct 2026), publication-lagged |
| **BTS Supply Chain & Freight Indicators** (`y5ut-ibwt`) | [BTS / data.transportation.gov](https://data.transportation.gov/d/y5ut-ibwt) (MARAD, STB) | Weekly (`2019-01` – `2026-11`, `264–411` wks) | US calling vessel TEU capacity, LA–LB ships awaiting berth, Barstow (BNSF) & West Colton (UP) rail dwell |
| **POLA Daily Import Box Dwell (9+ Day Share)** | [The Dwell](https://the-dwell.com/boxdwell/los-angeles-import-containers) (POLA Cargo Ops) | `81` business days (`2026-07-20` – `2026-11-25`) | Yard-aging overlay (`9.01%` -> `28.12%` boxes at 9+ days) for residual & congestion cross-checks |

![Port of LA Data Overview](figures/01_data_overview.png)

---

## 2. Features & Causal Alignment

After computing lags and rolling windows, the modeling table contains **`205` observations** (`2026-01-30` – `2026-11-24`, predicting `2026-02-02` – `2026-11-25`). To eliminate lookahead leakage:
- **Monthly TEUs** are aligned via `merge_asof(..., direction="backward")` on `avail_date = month_end + 15 days` (matching POLA's mid-month release cadence).
- **Weekly BTS series** are lagged by `+7 days` (`+3 days` for MARAD queue counts) before backward alignment.
- **Zero-departure masking**: POLA's PDF records `avg_days_berth = 0` on days with `0` vessel departures; `dwell_roll5` masks zero-departure days before taking a 5-day rolling mean.

**Core Feature Set (21 features):**
- **Berth & Queue State:** `vessels_berth`, `vessels_anchor`, `vessels_departed`, `avg_days_berth`
- **Short/Medium Momentum:** `berth_lag{1,2,3,5}`, `dep_lag{1,2}`, `berth_roll5`, `berth_roll20`, `anchor_roll5`, `dep_roll5`, `dwell_roll5`
- **Schedule Calendar:** one-hot target day of week (`next_dow_0..4`) and `next_gap_days` (captures 3-day weekends/holidays when Monday reports absorb weekend departures)

**Extended Feature Set (+5 exogenous macro/inland features):** `loaded_imports_teu`, `empty_export_share`, `us_vessel_teu_cap`, `barstow_bnsf_dwell_hrs`, `lalb_ships_awaiting`.

---

## 3. Baseline Models & Walk-Forward Error Analysis

All models are evaluated strictly out-of-sample using **expanding-window walk-forward validation** over the last **`115` business days** (`2026-06-11` – `2026-11-25`, minimum initial training window = `90` days; `RidgeCV` selects L2 regularization inside each training fold).

| Model | Feature Set | MAE (Vessels) | RMSE (Vessels) | $R^2$ | Mean Bias | P90 Abs Err |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **RidgeCV** | **Core (Vessel + Schedule)** | **1.74** | **2.17** | **0.273** | +0.39 | **3.48** |
| **HistGBR** | Core (Vessel + Schedule) | 1.76 | 2.24 | 0.230 | +0.41 | 3.63 |
| **RandomForest** | Core (Vessel + Schedule) | 1.81 | 2.28 | 0.201 | +0.52 | 3.51 |
| **RidgeCV** | Extended (+TEU +Cap +Rail +Wait) | 1.74 | 2.22 | 0.244 | +0.16 | 3.85 |
| **HistGBR** | Extended (+TEU +Cap +Rail +Wait) | 1.81 | 2.27 | 0.206 | +0.37 | 3.77 |
| **DOW Exp Mean** | Target day-of-week mean | 2.28 | 2.77 | -0.182 | +1.67 | 4.44 |
| **Persistence** | $y_{t+1} = y_t$ | 2.30 | 2.95 | -0.345 | +0.02 | 5.00 |
| **Expanding Mean** | Running historical mean | 2.42 | 3.05 | -0.430 | +1.63 | 5.07 |

![Walk-Forward Predictions and Residuals](figures/02_walkforward_predictions_and_errors.png)

![Error Diagnostics and Drivers](figures/03_error_diagnostics.png)

**Multi-year walk-forward (2021-07 – 2026-11, `1,053` eval days, `1,143` obs; two continuous daily blocks with gap-bridged features masked):**

| Model | Feature Set | MAE | RMSE | $R^2$ | Mean Bias | P90 Abs Err |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **SARIMAX** | **Core (Vessel + Schedule) as exog; (1,0,1)x(1,0,0,5)** | **1.52** | **1.93** | **0.602** | +0.00 | **3.16** |
| RidgeCV | Core (Vessel + Schedule) | 1.53 | 1.94 | 0.599 | -0.06 | 3.18 |
| RandomForest | Core (Vessel + Schedule) | 1.56 | 1.97 | 0.584 | +0.12 | 3.27 |
| HistGBR | Core (Vessel + Schedule) | 1.57 | 1.99 | 0.579 | +0.03 | 3.32 |
| Persistence | $y_{t+1} = y_t$ | 1.78 | 2.32 | 0.427 | +0.00 | 4.00 |
| DOW Exp Mean | Target day-of-week mean | 2.80 | 3.50 | -0.308 | -2.15 | 5.73 |

Across five years the models hold up: SARIMAX (weekly-seasonal ARIMA with the core features as exogenous regressors) edges out RidgeCV and cuts persistence MAE by **-14.6%** at $R^2 = 0.60$, with near-zero bias through both the 2021 congestion peak and the 2023-2025 normalization. The pooled numbers are not a like-for-like gain from history, though: on the 115 2026 eval days scored under both training regimes, multi-year training raises RidgeCV MAE from 1.74 to 1.83 and leaves SARIMAX roughly flat (1.79 → 1.81). What the extra history does buy is calibration: SARIMAX interval coverage on those days rises from 81.7% to 87.0%. The lower pooled error mostly reflects an easier, higher-variance evaluation window. Run it with `python3 run_pipeline.py --multiyear-eval` (artifacts: `*_multiyear.csv`).

**Uncertainty & significance (`*_multiyear` artifacts):**
- **SARIMAX 95% prediction intervals** (native state-space, per eval day in `walkforward_predictions_multiyear.csv`): **90.0% empirical coverage** (nominal 95%), mean width 6.4 vessels. Calibrated on normal days (9–12 ships: 97%) but overconfident on surge days (13–16: 84%; 17+: 82%) — the Gaussian error assumption under-covers fat-tailed congestion peaks. Fits are capped at 50 L-BFGS iterations, and 1,047 of 1,053 core-feature fits (1,051 with extended features, and every 2026-only fit) do not converge; the per-day flag is the `SARIMAX_converged` column. Refitting sampled steps at `maxiter=500` moved point forecasts by up to about 0.3 vessels and most still did not converge, so treat the SARIMAX parameters, and its narrow edge over RidgeCV, as approximate. ![SARIMAX Prediction Intervals](figures/04_sarimax_intervals.png)
- **Paired t-tests on per-day errors** (`model_significance_multiyear.csv`, n=1,053): SARIMAX beats Persistence (p=4e-16) and DOW Mean (p=5e-57) by margins that survive a Bonferroni correction across the 21 model pairs (threshold 0.0024); its edge over HistGBR (p=0.03) does not. **SARIMAX vs RidgeCV is a statistical tie** (p=0.37) — choose SARIMAX for intervals, RidgeCV for speed/exogenous features. These naive paired t-tests treat days as independent, so the p-values are optimistic; a Diebold-Mariano test with HAC errors is the stricter check.

**Key Findings from Error Diagnostics:**
1. **Why RidgeCV beats both Persistence (-24.3% MAE) and DOW Mean (-23.6% MAE):** Port of LA berth occupancy follows a strong weekly carrier-alliance wave (Mon/Tue average `~9.1` vessels vs. Wed/Thu/Fri `~11.9–12.7` vessels across 2026), making naive persistence oscillate wildly across Mon/Wed transitions (`MAE = 3.00–3.09`). Meanwhile, `DOWMean` ignores the spring-to-autumn seasonal ramp (`R² = -0.182`, bias `+1.67`). RidgeCV combines `vessels_berth` (`+0.89`), `berth_roll5` (`+0.57`), `dwell_roll5` (`+0.42`), and target day-of-week dummies (`next_dow_0 = -0.79` vs `next_dow_3 = +0.58`) to track both level and weekly phase.
2. **Why exogenous TEU/Rail/Macro features did not help 1-day predictions:** Adding lagged monthly POLA TEUs, national vessel TEU capacity, and weekly rail dwell slightly degraded RMSE (`2.17 -> 2.22` for RidgeCV; `2.24 -> 2.27` for HistGBR). With a ~45-day publication lag, monthly TEUs act as coarse step-functions over a 10-month daily window rather than capturing tomorrow's vessel arrivals.
3. **Where errors remain largest:** Forecast bias is highest on **Fridays** (`MAE = 1.84`, mean underprediction `+1.14` vessels) during the Aug–Nov peak surge, and **Mondays/Wednesdays** (`MAE = 1.92`) when unscheduled early/late vessel arrivals shift across weekend boundaries. Over the 81-day overlap (`Jul 20 – Nov 25`), yard import-container aging (`9+ day dwell share`) has near-zero linear correlation with berth residuals (`r = -0.034`), confirming that terminal yard aging and berth slot occupancy respond to different bottlenecks (inland drayage/rail take-away vs. vessel loop arrival windows).

---

## 4. Limits & Next Steps for Production

1. **No archived forward vessel ETDs:** POLA's PDF exposes today's live 16-vessel berth roster (mean scheduled stay `4.81` days) and ETDs, but does not publish historical snapshots of past schedules. Training only sees realized aggregate counts; archiving daily ETDs or ingesting AIS ETA streams (vessels between origin and 40 NM, currently tracked only as a point-in-time figure in POLA's daily operations PDF) would directly address the `~1.7`-vessel daily arrival surprise.
2. **Reporting-day aggregation artifact:** Wharfinger reports accumulate Friday-evening through Sunday departures into Monday's count (`9–13` departures on Mondays vs. `0–4` midweek), blurring true weekend berth dynamics.
3. **Modeling horizon & gap handling:** by default `build_modeling_dataset` trains on the last *continuous* daily series (the 2026 block); `--multiyear-eval` keeps every block from 2021-07 and masks rows whose lags or rolling windows would bridge a data hole (§3). SARIMAX is the exception: it fits the training rows as one series, so its AR and seasonal state carries across the 2025 hole into the first few post-gap forecasts. Extending training back to 2015 is future work; the extended features need BTS rail-dwell and LA–LB queue coverage, which starts 2021-07. The `2025-05-16 – 2025-12-31` hole has no public source today; archiving the live daily PDF before year-end prevents a second gap.
4. **Integer/count calibration & probabilistic intervals:** A regularized linear baseline is a crisp benchmark; SARIMAX now supplies native 95% intervals (90% empirical coverage, §3), but surge-day overconfidence calls for conformal or quantile-GBDT calibration rather than point estimates.

---

## 5. Reproducing Locally

```bash
pip install -r requirements.txt
# Requires poppler (`pdftotext`) for parsing Port of LA PDFs

# Fetch live public data, build causal features, run walk-forward eval, and render charts:
python3 run_pipeline.py

# Or re-run training/evaluation/charts from cached CSVs in data/:
python3 run_pipeline.py --skip-fetch

# Also run the 2021-2026 multi-year walk-forward (adds *_multiyear artifacts):
python3 run_pipeline.py --skip-fetch --multiyear-eval

# Run unit and causal-leakage tests:
pytest -q
```
