"""End-to-end pipeline: fetch public port data, engineer features, train/eval, chart."""

from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd

from src.features import build_modeling_dataset
from src.fetch_data import fetch_all_data
from src.plot_charts import generate_all_charts, plot_sarimax_intervals
from src.train_eval import train_and_evaluate

ROOT = Path(__file__).resolve().parent


def main() -> None:
    parser = argparse.ArgumentParser(description="POLA berth congestion baseline pipeline")
    parser.add_argument(
        "--skip-fetch",
        action="store_true",
        help="Reuse cached CSVs in data/ instead of downloading live public feeds.",
    )
    parser.add_argument(
        "--multiyear-eval",
        action="store_true",
        help="Also run expanding-window walk-forward across 2021-2026 history "
        "(*_multiyear artifacts). Extended features require BTS rail-dwell and "
        "LA-LB queue coverage, which starts 2021-07.",
    )
    args = parser.parse_args()

    data_dir = ROOT / "data"
    artifacts_dir = ROOT / "artifacts"
    figures_dir = ROOT / "figures"

    if args.skip_fetch:
        daily_vessels = pd.read_csv(data_dir / "pola_daily_vessels.csv")
        monthly_teu = pd.read_csv(data_dir / "pola_monthly_teu.csv")
        bts_weekly = pd.read_csv(data_dir / "bts_weekly_indicators.csv")
        box_dwell = pd.read_csv(data_dir / "pola_daily_box_dwell.csv")
    else:
        pulled = fetch_all_data(data_dir)
        daily_vessels = pulled["pola_daily_vessels"]
        monthly_teu = pulled["pola_monthly_teu"]
        bts_weekly = pulled["bts_weekly_indicators"]
        box_dwell = pulled["pola_daily_box_dwell"]

    modeling_df = build_modeling_dataset(daily_vessels, monthly_teu, bts_weekly)
    modeling_df.to_csv(data_dir / "modeling_dataset.csv", index=False)

    artifacts = train_and_evaluate(modeling_df, artifacts_dir)
    chart_paths = generate_all_charts(
        daily_vessels, monthly_teu, box_dwell, artifacts, figures_dir
    )

    print("=== Walk-Forward Ablation Summary ===")
    print(artifacts["ablation"].to_string(index=False))
    _print_coverage(artifacts["predictions"], "2026 window")
    print("\n=== Paired t-tests on per-day errors (2026 window) ===")
    print(artifacts["significance"].to_string(index=False))
    print("\n=== Target Day-of-Week Error Breakdown ===")
    print(artifacts["dow_breakdown"].to_string(index=False))
    print("\n=== Top RidgeCV Standardized Coefficients ===")
    print(artifacts["coefficients"].head(10).to_string(index=False))
    print("\nGenerated charts:")
    for p in chart_paths:
        print(f"  {p}")

    if args.multiyear_eval:
        hist_daily = daily_vessels[daily_vessels["date"] >= "2021-07-01"].copy()
        hist_daily["date"] = pd.to_datetime(hist_daily["date"])
        multiyear_df = build_modeling_dataset(
            hist_daily, monthly_teu, bts_weekly, continuous_only=False
        )
        multiyear_df.to_csv(data_dir / "modeling_dataset_multiyear.csv", index=False)
        my_artifacts = train_and_evaluate(
            multiyear_df, artifacts_dir, artifact_suffix="_multiyear"
        )
        print(f"\n=== Multi-Year Walk-Forward (2021-2026, {len(multiyear_df)} obs) ===")
        print(my_artifacts["ablation"].to_string(index=False))
        _print_coverage(my_artifacts["predictions"], "multi-year window")
        print("\n=== Paired t-tests on per-day errors (multi-year window) ===")
        print(my_artifacts["significance"].to_string(index=False))
        interval_chart = figures_dir / "04_sarimax_intervals.png"
        plot_sarimax_intervals(my_artifacts["predictions"], interval_chart)
        print(f"\nGenerated interval chart:\n  {interval_chart}")


def _print_coverage(preds: pd.DataFrame, label: str) -> None:
    lo, hi = preds["SARIMAX_lo95"], preds["SARIMAX_hi95"]
    y = preds["actual"]
    inside = ((y >= lo) & (y <= hi)).mean()
    width = (hi - lo).mean()
    not_converged = int((~preds["SARIMAX_converged"].astype(bool)).sum())
    print(
        f"\n=== SARIMAX 95% Prediction Intervals ({label}) ===\n"
        f"  nominal coverage 95%, empirical {inside:.1%}, mean width {width:.2f} vessels\n"
        f"  {not_converged}/{len(preds)} core-feature fits stopped at maxiter without converging"
    )


if __name__ == "__main__":
    main()
