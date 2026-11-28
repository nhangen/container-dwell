"""Generate clean overview, walk-forward prediction, and error diagnostic charts."""

from __future__ import annotations

from pathlib import Path

import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from src.features import MAX_REPORTING_GAP_DAYS

plt.rcParams.update(
    {
        "figure.facecolor": "white",
        "axes.facecolor": "white",
        "axes.edgecolor": "#cbd5e1",
        "axes.grid": True,
        "grid.color": "#e2e8f0",
        "grid.linestyle": "--",
        "grid.alpha": 0.7,
        "font.size": 10,
        "axes.titlesize": 12,
        "axes.titleweight": "bold",
    }
)


def _year_span(dates: pd.Series) -> str:
    first, last = dates.min().year, dates.max().year
    return str(first) if first == last else f"{first}-{last}"


def _month_span(dates: pd.Series) -> str:
    first, last = dates.min(), dates.max()
    if first.year == last.year:
        return f"{first:%b}-{last:%b %Y}"
    return f"{first:%b %Y}-{last:%b %Y}"


def plot_data_overview(
    daily_vessels: pd.DataFrame,
    monthly_teu: pd.DataFrame,
    box_dwell: pd.DataFrame,
    out_path: Path,
) -> None:
    """Plot 2026 daily vessel berth load + box dwell and 2019-2026 monthly POLA TEUs."""
    dv = daily_vessels.copy()
    dv["date"] = pd.to_datetime(dv["date"])
    dv["berth_roll5"] = dv["vessels_berth"].rolling(5).mean()

    bd = box_dwell.copy()
    bd["date"] = pd.to_datetime(bd["date"])

    mt = monthly_teu.copy()
    mt["month_date"] = pd.to_datetime(mt["month_date"])

    fig, axes = plt.subplots(2, 1, figsize=(12, 8), dpi=160)

    ax1 = axes[0]
    ax1.plot(dv["date"], dv["vessels_berth"], color="#94a3b8", lw=1.0, alpha=0.8, label="Daily Vessels at Berth")
    ax1.plot(dv["date"], dv["berth_roll5"], color="#1d4ed8", lw=2.2, label="5-Day Rolling Avg (Berth)")
    ax1.set_ylabel("Container Vessels at Berth", color="#1d4ed8", fontweight="bold")
    ax1.set_title(
        f"Port of Los Angeles {_year_span(dv['date'])} Daily Berth Load & Import Container Aging "
        "(9+ Day Dwell Share)"
    )
    ax1.xaxis.set_major_formatter(mdates.DateFormatter("%b %Y"))

    ax1_r = ax1.twinx()
    ax1_r.grid(False)
    ax1_r.plot(
        bd["date"],
        bd["import_dwell_9plus_pct"],
        color="#dc2626",
        lw=2.0,
        linestyle="-",
        label="Import Boxes 9+ Days (%)",
    )
    ax1_r.set_ylabel("Import Boxes 9+ Days (%)", color="#dc2626", fontweight="bold")

    lines1, labels1 = ax1.get_legend_handles_labels()
    lines2, labels2 = ax1_r.get_legend_handles_labels()
    ax1.legend(lines1 + lines2, labels1 + labels2, loc="upper left", frameon=True, facecolor="white")

    ax2 = axes[1]
    ax2.plot(mt["month_date"], mt["total_teus"] / 1e3, color="#0f172a", lw=2.0, label="Total TEUs")
    ax2.plot(mt["month_date"], mt["loaded_imports_teu"] / 1e3, color="#0284c7", lw=1.8, label="Loaded Imports")
    ax2.plot(mt["month_date"], mt["empty_exports_teu"] / 1e3, color="#f59e0b", lw=1.6, label="Empty Exports")
    ax2.set_ylabel("Thousand TEUs / Month", fontweight="bold")
    ax2.set_title(
        "Port of Los Angeles Monthly Container Volume "
        f"({mt['month_date'].min():%b %Y} - {mt['month_date'].max():%b %Y})"
    )
    ax2.xaxis.set_major_formatter(mdates.DateFormatter("%Y-%m"))
    ax2.legend(loc="upper left", ncol=3, frameon=True, facecolor="white")

    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def plot_walkforward_errors(preds: pd.DataFrame, out_path: Path) -> None:
    """Plot walk-forward predictions vs actuals and rolling error/residuals over time."""
    df = preds.copy()
    df["target_date"] = pd.to_datetime(df["target_date"])
    df["ridge_err"] = df["actual"] - df["RidgeCV"]
    df["ridge_ae_roll10"] = df["ridge_err"].abs().rolling(10).mean()
    df["pers_ae_roll10"] = (df["actual"] - df["Persistence"]).abs().rolling(10).mean()

    fig, axes = plt.subplots(2, 1, figsize=(12, 7.8), dpi=160, sharex=True)

    ax1 = axes[0]
    ax1.plot(df["target_date"], df["actual"], color="#0f172a", lw=1.9, marker="o", markersize=2.8, label="Actual Vessels at Berth")
    ax1.plot(df["target_date"], df["RidgeCV"], color="#2563eb", lw=1.9, label="RidgeCV Prediction")
    ax1.plot(df["target_date"], df["HistGBR"], color="#059669", lw=1.4, alpha=0.8, linestyle="--", label="HistGBR Prediction")
    ax1.set_ylabel("Vessels at Berth")
    ax1.set_title(
        f"Expanding-Window Walk-Forward Predictions (n = {len(df)} Business Days, "
        f"{_month_span(df['target_date'])})"
    )
    ax1.legend(loc="upper left", ncol=3, frameon=True, facecolor="white")

    ax2 = axes[1]
    colors = np.where(df["ridge_err"] >= 0, "#ef4444", "#3b82f6")
    ax2.bar(df["target_date"], df["ridge_err"], width=0.9, color=colors, alpha=0.45, label="RidgeCV Residual (Actual - Pred)")
    ax2.axhline(0.0, color="#334155", lw=1.0)
    ax2.plot(df["target_date"], df["ridge_ae_roll10"], color="#1d4ed8", lw=2.0, label="RidgeCV 10-Day Rolling MAE")
    ax2.plot(df["target_date"], df["pers_ae_roll10"], color="#64748b", lw=1.6, linestyle="--", label="Persistence 10-Day Rolling MAE")
    ax2.set_ylabel("Error (Vessels)")
    ax2.set_title("Signed Forecast Residuals & 10-Day Rolling MAE Over Test Window")
    ax2.set_ylim(df["ridge_err"].min() - 0.75, df["ridge_err"].max() + 1.35)
    ax2.xaxis.set_major_formatter(mdates.DateFormatter("%b %d"))
    ax2.legend(loc="upper left", ncol=3, frameon=True, facecolor="white")

    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def plot_error_diagnostics(
    ablation: pd.DataFrame,
    dow_breakdown: pd.DataFrame,
    coefficients: pd.DataFrame,
    out_path: Path,
) -> None:
    """Plot model comparison, day-of-week error profile, and top Ridge coefficients."""
    fig, axes = plt.subplots(1, 3, figsize=(15.5, 5.2), dpi=160)

    ax1 = axes[0]
    core = ablation[ablation["feature_set"] == "Core (Vessel + Schedule)"].copy()
    core = core.sort_values("mae", ascending=True)
    y_pos = np.arange(len(core))
    bar_colors = ["#1d4ed8" if m == "RidgeCV" else ("#059669" if m in ("HistGBR", "RandomForest") else "#94a3b8") for m in core["model"]]
    ax1.barh(y_pos, core["mae"], color=bar_colors, height=0.6)
    ax1.set_yticks(y_pos)
    ax1.set_yticklabels(core["model"])
    ax1.invert_yaxis()
    ax1.set_xlabel("Walk-Forward MAE (Vessels)")
    ax1.set_title("Baseline vs. Model MAE\n(Core Vessel + Schedule)")
    for idx, val in enumerate(core["mae"]):
        ax1.text(val + 0.04, idx, f"{val:.2f}", va="center", fontsize=9)
    ax1.set_xlim(0, core["mae"].max() + 0.55)

    ax2 = axes[1]
    x = np.arange(len(dow_breakdown))
    w = 0.28
    ax2.bar(x - w, dow_breakdown["persistence_mae"], width=w, color="#94a3b8", label="Persistence")
    ax2.bar(x, dow_breakdown["dow_mean_mae"], width=w, color="#cbd5e1", label="DOW Exp Mean")
    ax2.bar(x + w, dow_breakdown["ridge_mae"], width=w, color="#1d4ed8", label="RidgeCV")
    ax2.set_xticks(x)
    ax2.set_xticklabels(dow_breakdown["dow_label"])
    ax2.set_ylabel("MAE (Vessels)")
    ax2.set_ylim(0, dow_breakdown["persistence_mae"].max() * 1.24)
    ax2.set_title("Walk-Forward MAE by Target Day\n(Schedule Cycle & Friday Surge)")
    ax2.legend(loc="upper right", frameon=True, facecolor="white", fontsize=8.5)

    ax3 = axes[2]
    top_c = coefficients.head(10).iloc[::-1]
    c_colors = ["#1d4ed8" if v >= 0 else "#dc2626" for v in top_c["std_coef"]]
    ax3.barh(top_c["feature"], top_c["std_coef"], color=c_colors, height=0.62)
    ax3.axvline(0.0, color="#334155", lw=1.0)
    ax3.set_xlabel("Standardized Coefficient")
    ax3.set_title("Top 10 RidgeCV Drivers\n(Final Core Fit)")

    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def plot_sarimax_intervals(preds: pd.DataFrame, out_path: Path) -> None:
    """Plot SARIMAX 95% walk-forward intervals plus coverage by year and congestion level."""
    df = preds.copy()
    df["target_date"] = pd.to_datetime(df["target_date"])
    df["inside"] = (df["actual"] >= df["SARIMAX_lo95"]) & (df["actual"] <= df["SARIMAX_hi95"])
    df["year"] = df["target_date"].dt.year
    coverage_year = df.groupby("year")["inside"].mean() * 100
    levels = pd.cut(
        df["actual"], [0, 8, 12, 16, 100], labels=["<=8", "9-12", "13-16", "17+"]
    )
    coverage_level = df.groupby(levels, observed=True)["inside"].mean() * 100

    fig = plt.figure(figsize=(12.5, 8.2), dpi=160)
    gs = fig.add_gridspec(2, 2, height_ratios=[1.7, 1.0])

    ax1 = fig.add_subplot(gs[0, :])
    # Break the series at data-hole boundaries so the 2025 gap is not interpolated.
    brk = df["target_date"].diff().dt.days.gt(MAX_REPORTING_GAP_DAYS).to_numpy().nonzero()[0]
    starts = np.concatenate(([0], brk))
    ends = np.concatenate((brk, [len(df)]))
    for s, e in zip(starts, ends):
        seg = df.iloc[s:e]
        ax1.fill_between(
            seg["target_date"],
            seg["SARIMAX_lo95"],
            seg["SARIMAX_hi95"],
            color="#93c5fd",
            alpha=0.5,
            lw=0,
            label="SARIMAX 95% Interval" if s == 0 else None,
        )
        ax1.plot(
            seg["target_date"], seg["actual"], color="#0f172a", lw=1.1,
            label="Actual Vessels at Berth" if s == 0 else None,
        )
        ax1.plot(
            seg["target_date"], seg["SARIMAX"], color="#1d4ed8", lw=1.1,
            label="SARIMAX Forecast" if s == 0 else None,
        )
    cov = df["inside"].mean() * 100
    ax1.set_title(
        f"SARIMAX Walk-Forward Forecasts with 95% Prediction Intervals "
        f"({_month_span(df['target_date'])}, coverage {cov:.0f}%)"
    )
    ax1.set_ylabel("Vessels at Berth")
    ax1.xaxis.set_major_formatter(mdates.DateFormatter("%b %y"))
    ax1.legend(loc="upper left", ncol=3, frameon=True, facecolor="white")

    ax2 = fig.add_subplot(gs[1, 0])
    bars = ax2.bar(coverage_year.index.astype(str), coverage_year.values, color="#1d4ed8", width=0.6)
    ax2.axhline(95.0, color="#dc2626", lw=1.4, linestyle="--", label="Nominal 95%")
    ax2.set_ylabel("Interval Coverage (%)")
    ax2.set_title("Coverage by Year")
    ax2.set_ylim(0, 105)
    ax2.legend(loc="lower right", frameon=True, facecolor="white", fontsize=8.5)
    for bar, val in zip(bars, coverage_year.values):
        ax2.text(bar.get_x() + bar.get_width() / 2, val + 2, f"{val:.0f}", ha="center", fontsize=8.5)

    ax3 = fig.add_subplot(gs[1, 1])
    n_level = df.groupby(levels, observed=True).size()
    bars = ax3.bar(coverage_level.index.astype(str), coverage_level.values, color="#059669", width=0.6)
    ax3.axhline(95.0, color="#dc2626", lw=1.4, linestyle="--", label="Nominal 95%")
    ax3.set_ylabel("Interval Coverage (%)")
    ax3.set_title("Coverage by Congestion Level (n = level days)")
    ax3.set_ylim(0, 105)
    ax3.legend(loc="lower right", frameon=True, facecolor="white", fontsize=8.5)
    for bar, val, n in zip(bars, coverage_level.values, n_level.values):
        ax3.text(bar.get_x() + bar.get_width() / 2, val + 2, f"{val:.0f} (n={n})", ha="center", fontsize=8)

    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def generate_all_charts(
    daily_vessels: pd.DataFrame,
    monthly_teu: pd.DataFrame,
    box_dwell: pd.DataFrame,
    artifacts: dict[str, pd.DataFrame],
    figures_dir: Path,
) -> list[Path]:
    """Create all PNG diagnostic charts under figures_dir."""
    figures_dir.mkdir(parents=True, exist_ok=True)
    paths = [
        figures_dir / "01_data_overview.png",
        figures_dir / "02_walkforward_predictions_and_errors.png",
        figures_dir / "03_error_diagnostics.png",
    ]
    plot_data_overview(daily_vessels, monthly_teu, box_dwell, paths[0])
    plot_walkforward_errors(artifacts["predictions"], paths[1])
    plot_error_diagnostics(
        artifacts["ablation"],
        artifacts["dow_breakdown"],
        artifacts["coefficients"],
        paths[2],
    )
    return paths
