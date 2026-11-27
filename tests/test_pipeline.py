"""Verification tests for parsers, causal feature alignment, and model baseline."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from src.features import CORE_FEATURES, EXTENDED_FEATURES, build_modeling_dataset
from src.fetch_data import parse_pola_daily_vessels_text, parse_pola_teu_table
from src.train_eval import run_walkforward

DATA_DIR = Path(__file__).resolve().parents[1] / "data"


def test_parse_pola_daily_vessels_handles_asterisks_and_zero_departures() -> None:
    sample = """
        1/2/2026     0    12*    2   3.5   3.5
       11/6/2026     0    14     0   0     0
      11/25/2026     0    16     0   0     0
    """
    df = parse_pola_daily_vessels_text(sample)
    assert len(df) == 3
    assert df.loc[0, "vessels_berth"] == 12
    assert df.loc[1, "vessels_departed"] == 0
    assert df.loc[2, "date"] == pd.Timestamp("2026-11-25")


def test_parse_pola_teu_table_handles_stray_period_and_blank_months() -> None:
    html = """
    <table>
      <tr><th>Month</th><th>LI</th><th>EI</th><th>TI</th><th>LE</th><th>EE</th><th>TE</th><th>Total</th><th>Chg</th></tr>
      <tr><td>November</td><td>460,000.00</td><td>100.00</td><td>460,100.00</td><td>110,000.00</td><td>319,648.15</td><td>429,648.15</td><td>889.,748.15</td><td>10%</td></tr>
      <tr><td>December</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
    </table>
    """
    df = parse_pola_teu_table(html, 2020)
    assert len(df) == 1
    assert df.loc[0, "total_teus"] == 889748.15
    assert df.loc[0, "avail_date"] == pd.Timestamp("2020-12-15")


def test_causal_feature_alignment_has_no_future_leakage() -> None:
    daily = pd.read_csv(DATA_DIR / "pola_daily_vessels.csv")
    teu = pd.read_csv(DATA_DIR / "pola_monthly_teu.csv")
    bts = pd.read_csv(DATA_DIR / "bts_weekly_indicators.csv")

    df = build_modeling_dataset(daily, teu, bts)
    assert (pd.to_datetime(df["teu_avail_date"]) <= pd.to_datetime(df["date"])).all()
    assert (pd.to_datetime(df["target_date"]) > pd.to_datetime(df["date"])).all()
    assert not df[EXTENDED_FEATURES + ["y_next_berth"]].isna().any().any()


def test_walkforward_ridge_beats_persistence_on_cached_data() -> None:
    df = pd.read_csv(DATA_DIR / "modeling_dataset.csv")
    df["date"] = pd.to_datetime(df["date"])
    df["target_date"] = pd.to_datetime(df["target_date"])

    preds, metrics = run_walkforward(df, CORE_FEATURES, min_train_rows=90)
    assert np.isfinite(preds[["Persistence", "DOWMean", "RidgeCV", "HistGBR"]].to_numpy()).all()

    mae_by_model = metrics.set_index("model")["mae"]
    assert mae_by_model["RidgeCV"] < mae_by_model["Persistence"]
    assert mae_by_model["RidgeCV"] < mae_by_model["DOWMean"]
