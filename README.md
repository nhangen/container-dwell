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

**Key Findings from Error Diagnostics:**
1. **Why RidgeCV beats both Persistence (-24.3% MAE) and DOW Mean (-23.6% MAE):** Port of LA berth occupancy follows a strong weekly carrier-alliance wave (Mon/Tue average `~9.1` vessels vs. Wed/Thu/Fri `~11.9–12.7` vessels across 2026), making naive persistence oscillate wildly across Mon/Wed transitions (`MAE = 3.00–3.09`). Meanwhile, `DOWMean` ignores the spring-to-autumn seasonal ramp (`R² = -0.182`, bias `+1.67`). RidgeCV combines `vessels_berth` (`+0.89`), `berth_roll5` (`+0.57`), `dwell_roll5` (`+0.42`), and target day-of-week dummies (`next_dow_0 = -0.79` vs `next_dow_3 = +0.58`) to track both level and weekly phase.
2. **Why exogenous TEU/Rail/Macro features did not help 1-day predictions:** Adding lagged monthly POLA TEUs, national vessel TEU capacity, and weekly rail dwell slightly degraded RMSE (`2.17 -> 2.22` for RidgeCV; `2.24 -> 2.27` for HistGBR). With a ~45-day publication lag, monthly TEUs act as coarse step-functions over a 10-month daily window rather than capturing tomorrow's vessel arrivals.
3. **Where errors remain largest:** Forecast bias is highest on **Fridays** (`MAE = 1.84`, mean underprediction `+1.14` vessels) during the Aug–Nov peak surge, and **Mondays/Wednesdays** (`MAE = 1.92`) when unscheduled early/late vessel arrivals shift across weekend boundaries. Over the 81-day overlap (`Jul 20 – Nov 25`), yard import-container aging (`9+ day dwell share`) has near-zero linear correlation with berth residuals (`r = -0.034`), confirming that terminal yard aging and berth slot occupancy respond to different bottlenecks (inland drayage/rail take-away vs. vessel loop arrival windows).

---

## 4. Limits & Next Steps for Production

1. **No archived forward vessel ETDs:** POLA's PDF exposes today's live 16-vessel berth roster (mean scheduled stay `4.81` days) and ETDs, but does not publish historical snapshots of past schedules. Training only sees realized aggregate counts; archiving daily ETDs or ingesting AIS ETA streams (vessels between origin and 40 NM, currently tracked only as a point-in-time figure in POLA's daily operations PDF) would directly address the `~1.7`-vessel daily arrival surprise.
2. **Reporting-day aggregation artifact:** Wharfinger reports accumulate Friday-evening through Sunday departures into Monday's count (`9–13` departures on Mondays vs. `0–4` midweek), blurring true weekend berth dynamics.
3. **Single-year horizon & berth-agnostic target:** `225` business days (~11 months) cannot separate multi-year seasonality from 2026's specific volume surge, and aggregate port berth counts mask terminal-specific bottlenecks (e.g., APMT Pier 400 vs. TraPac vs. WBCT).
4. **Integer/count calibration & probabilistic intervals:** A regularized linear baseline is a crisp benchmark, but operational berth/yard planning needs calibrated prediction intervals (e.g., quantile GBDTs or conformal residuals) rather than point estimates.

---

## 5. Reproducing Locally

```bash
pip install -r requirements.txt
# Requires poppler (`pdftotext`) for parsing Port of LA PDFs

# Fetch live public data, build causal features, run walk-forward eval, and render charts:
python3 run_pipeline.py

# Or re-run training/evaluation/charts from cached CSVs in data/:
python3 run_pipeline.py --skip-fetch

# Run unit and causal-leakage tests:
pytest -q
```
