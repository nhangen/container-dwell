"""Causal feature engineering for next-business-day POLA berth congestion."""

from __future__ import annotations

import numpy as np
import pandas as pd

CORE_FEATURES = [
    "vessels_berth",
    "vessels_anchor",
    "vessels_departed",
    "avg_days_berth",
    "berth_lag1",
    "berth_lag2",
    "berth_lag3",
    "berth_lag5",
    "dep_lag1",
    "dep_lag2",
    "berth_roll5",
    "berth_roll20",
    "anchor_roll5",
    "dep_roll5",
    "dwell_roll5",
    "next_gap_days",
    "next_dow_0",
    "next_dow_1",
    "next_dow_2",
    "next_dow_3",
    "next_dow_4",
]

LONGEST_WINDOW = 20

# Largest calendar gap inside a normal reporting week (Fri-Sat-Sun accumulations plus
# 4-day holiday weekends); anything larger is a data-hole boundary (e.g. the 2025
# May-Dec Wayback gap) and starts a new continuous series.
MAX_REPORTING_GAP_DAYS = 6


def _slice_last_continuous_block(df: pd.DataFrame) -> pd.DataFrame:
    """Keep only rows back to the last data-hole boundary.

    Lags and rolling windows spanning a multi-month gap would carry stale values
    (e.g. a 'lag1' from seven months earlier) into the first post-gap rows.
    """
    mask = df["date"].diff().dt.days.gt(MAX_REPORTING_GAP_DAYS)
    if not mask.any():
        return df
    gap_start = mask[mask].index.max()
    return df.loc[gap_start:]

EXTENDED_FEATURES = CORE_FEATURES + [
    "loaded_imports_teu",
    "empty_export_share",
    "us_vessel_teu_cap",
    "barstow_bnsf_dwell_hrs",
    "lalb_ships_awaiting",
]


def _pivot_bts_series(bts_df: pd.DataFrame, series_name: str) -> pd.DataFrame:
    sub = bts_df.loc[bts_df["series_name"] == series_name, ["avail_date", "value"]].copy()
    sub["avail_date"] = pd.to_datetime(sub["avail_date"])
    return (
        sub.rename(columns={"value": series_name})
        .sort_values("avail_date")
        .drop_duplicates("avail_date")
    )


def build_modeling_dataset(
    daily_vessels: pd.DataFrame,
    monthly_teu: pd.DataFrame,
    bts_weekly: pd.DataFrame,
    *,
    continuous_only: bool = True,
    max_structural_drop: int | None = None,
) -> pd.DataFrame:
    """Construct leakage-free features for predicting next-business-day vessels_berth.

    Every exogenous monthly or weekly series is merged strictly backward on its
    estimated public availability date (`avail_date <= observation_date`) so no
    post-report information leaks into training or walk-forward evaluation.

    With `continuous_only=True` (default) the dataset is restricted to the last
    continuous daily series. With `continuous_only=False` all blocks are kept;
    rows whose lag/rolling windows would bridge a data-hole boundary (and the
    row whose target spans one) are masked to NaN and dropped, so a gap never
    carries stale values into features.
    """
    df = daily_vessels.copy()
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values("date").reset_index(drop=True)
    if continuous_only:
        df = _slice_last_continuous_block(df).reset_index(drop=True)

    df["target_date"] = df["date"].shift(-1)
    df["y_next_berth"] = df["vessels_berth"].shift(-1)
    df["next_dow"] = df["target_date"].dt.dayofweek
    df["next_gap_days"] = (df["target_date"] - df["date"]).dt.days

    for k in (1, 2, 3, 5):
        df[f"berth_lag{k}"] = df["vessels_berth"].shift(k)
    for k in (1, 2):
        df[f"dep_lag{k}"] = df["vessels_departed"].shift(k)

    df["berth_roll5"] = df["vessels_berth"].rolling(5).mean()
    df["berth_roll20"] = df["vessels_berth"].rolling(LONGEST_WINDOW).mean()
    df["anchor_roll5"] = df["vessels_anchor"].rolling(5).mean()
    df["dep_roll5"] = df["vessels_departed"].rolling(5).mean()
    # POLA reports avg_days_berth = 0 on zero-departure days; mask those out of rolling turn time.
    df["dwell_roll5"] = (
        df["avg_days_berth"]
        .where(df["vessels_departed"] > 0)
        .rolling(5, min_periods=1)
        .mean()
    )

    for dow_idx in range(5):
        df[f"next_dow_{dow_idx}"] = (df["next_dow"] == dow_idx).astype(int)

    teu = monthly_teu.copy()
    teu["avail_date"] = pd.to_datetime(teu["avail_date"])
    teu["empty_export_share"] = teu["empty_exports_teu"] / teu["total_teus"]
    teu_cols = ["avail_date", "loaded_imports_teu", "total_teus", "empty_export_share"]
    df = pd.merge_asof(
        df.sort_values("date"),
        teu[teu_cols].sort_values("avail_date"),
        left_on="date",
        right_on="avail_date",
        direction="backward",
    ).rename(columns={"avail_date": "teu_avail_date"})

    bts = bts_weekly.copy()
    for s_name in ("us_vessel_teu_cap", "barstow_bnsf_dwell_hrs", "lalb_ships_awaiting"):
        s_df = _pivot_bts_series(bts, s_name)
        df = pd.merge_asof(
            df.sort_values("date"),
            s_df,
            left_on="date",
            right_on="avail_date",
            direction="backward",
        ).drop(columns=["avail_date"])

    n_blocks = 1
    if not continuous_only:
        boundary_rows = df.index[df["date"].diff().dt.days.gt(MAX_REPORTING_GAP_DAYS)]
        n_blocks = len(boundary_rows) + 1
        stale = set()
        for b in boundary_rows:
            stale.update(range(b, min(b + LONGEST_WINDOW, len(df))))
            if b > 0:
                # the row whose next-day target lands in the next block
                df.loc[b - 1, ["y_next_berth", "target_date"]] = np.nan
        if stale:
            df.loc[sorted(stale), EXTENDED_FEATURES] = np.nan

    required = EXTENDED_FEATURES + ["y_next_berth", "target_date"]
    out = df.dropna(subset=required).reset_index(drop=True)
    # Per block: (LONGEST_WINDOW - 1) rolling warm-up rows, LONGEST_WINDOW - 1 rows
    # masked at each gap boundary, plus the final row, which has no next-day target.
    # The extra block's worth of slack absorbs the start-of-coverage rows of the
    # latest-arriving exogenous series (e.g. LA-LB queue from 2021-07).
    structural_drop = (
        max_structural_drop
        if max_structural_drop is not None
        else (
            LONGEST_WINDOW
            if continuous_only
            else LONGEST_WINDOW * (n_blocks + 1)
        )
    )
    n_dropped = len(df) - len(out)
    if n_dropped > structural_drop:
        raise ValueError(
            f"build_modeling_dataset dropped {n_dropped} rows, expected at most "
            f"{structural_drop}; check exogenous coverage for NaNs."
        )
    return out
