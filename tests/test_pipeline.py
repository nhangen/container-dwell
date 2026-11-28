"""Verification tests for parsers, causal feature alignment, and model baseline."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from src import fetch_data, train_eval
from src.features import (
    CORE_FEATURES,
    EXTENDED_FEATURES,
    MAX_REPORTING_GAP_DAYS,
    build_modeling_dataset,
)
from src.fetch_data import (
    _fix_misprinted_year,
    parse_pola_daily_vessels_text,
    parse_pola_teu_table,
)
from src.train_eval import run_walkforward

DATA_DIR = Path(__file__).resolve().parents[1] / "data"

BTS_SERIES = ("us_vessel_teu_cap", "barstow_bnsf_dwell_hrs", "lalb_ships_awaiting")


def _synthetic_inputs(n_days: int = 40) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    dates = pd.bdate_range("2026-03-02", periods=n_days)
    idx = np.arange(n_days)
    daily = pd.DataFrame(
        {
            "date": dates,
            "vessels_anchor": idx % 7,
            "vessels_berth": 10 + idx,
            "vessels_departed": np.where(idx % 4 == 0, 0, 1 + idx % 3),
            "avg_days_berth": np.where(idx % 4 == 0, 0.0, 2.0 + idx / 10),
            "avg_days_anc_berth": 3.0 + idx / 10,
        }
    )
    months = pd.date_range("2025-12-01", "2026-06-01", freq="MS")
    teu = pd.DataFrame(
        {
            "month_date": months,
            "avail_date": months + pd.DateOffset(months=1) + pd.Timedelta(days=14),
            "loaded_imports_teu": 400_000.0 + 1_000 * np.arange(len(months)),
            "total_teus": 800_000.0 + 2_000 * np.arange(len(months)),
            "empty_exports_teu": 200_000.0 + 500 * np.arange(len(months)),
        }
    )
    weeks = pd.date_range("2026-02-02", "2026-06-01", freq="W-MON")
    bts = pd.concat(
        [
            pd.DataFrame(
                {
                    "series_name": name,
                    "date": weeks,
                    "avail_date": weeks + pd.Timedelta(days=3 + k),
                    "value": 100.0 * (k + 1) + np.arange(len(weeks)),
                }
            )
            for k, name in enumerate(BTS_SERIES)
        ],
        ignore_index=True,
    )
    return daily, teu, bts


def test_parse_pola_daily_vessels_handles_asterisk_on_berth_column() -> None:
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


def test_parse_pola_daily_vessels_rejects_unparseable_dated_rows() -> None:
    sample = """
        1/2/2026     0    12     2   3.5   3.5
        1/5/2026     0*   14     2   3.5   3.5
    """
    with pytest.raises(ValueError, match="1/5/2026"):
        parse_pola_daily_vessels_text(sample)


def test_parse_pola_daily_vessels_tolerates_double_dot_float_typo() -> None:
    sample = """
        9/5/2022     0    11     6   6.8    6.83
        9/6/2022     0    11     6   6.8.33 6.833
    """
    df = parse_pola_daily_vessels_text(sample)
    assert df.loc[1, "avg_days_berth"] == pytest.approx(6.833)


def test_fix_misprinted_year_remaps_dates_outside_the_summary_year() -> None:
    df = pd.DataFrame(
        {
            "date": pd.to_datetime(["6/4/2019", "6/5/2009", "6/6/2019"]),
            "vessels_berth": [11, 12, 13],
        }
    )
    fixed = _fix_misprinted_year(df, 2019)
    assert fixed["date"].tolist() == list(pd.to_datetime(["2019-06-04", "2019-06-05", "2019-06-06"]))
    assert fixed["vessels_berth"].tolist() == [11, 12, 13]


def test_fetch_bts_series_names_the_query_when_it_returns_no_rows(monkeypatch) -> None:
    monkeypatch.setattr(fetch_data, "_http_get_bytes", lambda url: b"[]")
    with pytest.raises(ValueError, match="Barstow"):
        fetch_data.fetch_bts_series("Average Dwell Time", "Barstow, CA", "x")


def test_fetch_bts_series_rejects_a_result_at_the_row_limit(monkeypatch) -> None:
    rows = [{"date": "2020-01-01T00:00:00.000", "value1": "1"}] * fetch_data.BTS_ROW_LIMIT
    monkeypatch.setattr(fetch_data, "_http_get_bytes", lambda url: json.dumps(rows).encode())
    with pytest.raises(ValueError, match="row limit"):
        fetch_data.fetch_bts_series("Average Dwell Time", "Barstow, CA", "x")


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


def test_features_align_exactly_with_past_rows_and_next_day_target() -> None:
    daily, teu, bts = _synthetic_inputs()
    shuffled = daily.sample(frac=1.0, random_state=0)
    df = build_modeling_dataset(shuffled, teu, bts)
    raw = daily.set_index("date")
    berth = raw["vessels_berth"]
    dates = list(raw.index)

    assert len(df) > 10
    for _, row in df.iterrows():
        i = dates.index(row["date"])
        assert row["target_date"] == dates[i + 1]
        assert row["y_next_berth"] == berth.iloc[i + 1]
        assert row["berth_lag1"] == berth.iloc[i - 1]
        assert row["berth_lag5"] == berth.iloc[i - 5]
        assert row["berth_roll5"] == pytest.approx(berth.iloc[i - 4 : i + 1].mean())
        assert row["berth_roll20"] == pytest.approx(berth.iloc[i - 19 : i + 1].mean())

        teu_visible = teu[teu["avail_date"] <= row["date"]].sort_values("avail_date").iloc[-1]
        assert row["loaded_imports_teu"] == teu_visible["loaded_imports_teu"]
        for name in BTS_SERIES:
            s = bts[(bts["series_name"] == name) & (bts["avail_date"] <= row["date"])]
            assert row[name] == s.sort_values("avail_date")["value"].iloc[-1]


def test_features_unchanged_when_future_inputs_change() -> None:
    daily, teu, bts = _synthetic_inputs()
    base = build_modeling_dataset(daily, teu, bts)
    cutoff = base["date"].iloc[len(base) // 2]

    d2, t2, b2 = daily.copy(), teu.copy(), bts.copy()
    future_day = d2["date"] > cutoff
    for col in ("vessels_anchor", "vessels_berth", "vessels_departed", "avg_days_berth"):
        d2.loc[future_day, col] = d2.loc[future_day, col] * 3 + 50
    t2.loc[t2["avail_date"] > cutoff, ["loaded_imports_teu", "empty_exports_teu"]] *= 5
    b2.loc[b2["avail_date"] > cutoff, "value"] += 1_000
    perturbed = build_modeling_dataset(d2, t2, b2)

    past = base["date"] <= cutoff
    pd.testing.assert_frame_equal(
        base.loc[past, EXTENDED_FEATURES].reset_index(drop=True),
        perturbed.loc[past, EXTENDED_FEATURES].reset_index(drop=True),
    )
    before_cutoff = base["date"] < cutoff
    pd.testing.assert_series_equal(
        base.loc[before_cutoff, "y_next_berth"].reset_index(drop=True),
        perturbed.loc[before_cutoff, "y_next_berth"].reset_index(drop=True),
    )


def test_berth_turn_time_roll_ignores_zero_departure_days() -> None:
    daily, teu, bts = _synthetic_inputs()
    df = build_modeling_dataset(daily, teu, bts)
    raw = daily.set_index("date")
    dates = list(raw.index)
    for _, row in df.iterrows():
        i = dates.index(row["date"])
        window = raw.iloc[i - 4 : i + 1]
        expected = window.loc[window["vessels_departed"] > 0, "avg_days_berth"].mean()
        assert row["dwell_roll5"] == pytest.approx(expected)


def test_calendar_features_describe_the_target_day() -> None:
    daily, teu, bts = _synthetic_inputs()
    df = build_modeling_dataset(daily, teu, bts)
    friday = df[df["date"].dt.dayofweek == 4].iloc[0]
    assert friday["next_gap_days"] == 3
    assert friday["next_dow_0"] == 1
    assert friday["next_dow_4"] == 0
    tuesday = df[df["date"].dt.dayofweek == 1].iloc[0]
    assert tuesday["next_gap_days"] == 1
    assert tuesday["next_dow_2"] == 1


def test_build_modeling_dataset_rejects_rows_dropped_beyond_warmup() -> None:
    daily, teu, bts = _synthetic_inputs()
    late_start = daily["date"].iloc[30]
    bts = bts[(bts["series_name"] != "lalb_ships_awaiting") | (bts["avail_date"] >= late_start)]
    with pytest.raises(ValueError, match="dropped"):
        build_modeling_dataset(daily, teu, bts)


def test_build_modeling_dataset_rejects_one_row_beyond_warmup() -> None:
    daily, teu, bts = _synthetic_inputs()
    first_kept_date = daily["date"].iloc[19]
    series = bts["series_name"] == "lalb_ships_awaiting"
    late = bts[series & (bts["avail_date"] > first_kept_date)].copy()
    late.loc[late.index[0], "avail_date"] = daily["date"].iloc[20]
    bts = pd.concat([bts[~series], late], ignore_index=True)
    with pytest.raises(ValueError, match="dropped 21 rows"):
        build_modeling_dataset(daily, teu, bts)


def test_build_modeling_dataset_drops_only_warmup_and_final_rows() -> None:
    daily, teu, bts = _synthetic_inputs()
    df = build_modeling_dataset(daily, teu, bts)
    assert len(df) == len(daily) - 20
    assert df["date"].iloc[0] == daily["date"].iloc[19]
    assert df["date"].iloc[-1] == daily["date"].iloc[-2]


def test_build_modeling_dataset_ignores_stale_rows_before_a_data_hole() -> None:
    daily, teu, bts = _synthetic_inputs()
    stale = daily.iloc[:10].copy()
    stale["date"] = stale["date"] - pd.Timedelta(days=120)
    current = daily.iloc[10:]
    merged = pd.concat([stale, current], ignore_index=True)
    df = build_modeling_dataset(merged, teu, bts)

    assert (df["date"] >= current["date"].min()).all()
    assert len(df) == len(current) - 20


def test_build_modeling_dataset_keeps_only_rows_after_the_last_of_several_holes() -> None:
    daily, teu, bts = _synthetic_inputs(n_days=60)
    daily.loc[10:, "date"] = daily.loc[10:, "date"] + pd.Timedelta(days=14)
    daily.loc[20:, "date"] = daily.loc[20:, "date"] + pd.Timedelta(days=14)
    df = build_modeling_dataset(daily, teu, bts)

    assert df["date"].iloc[0] == daily["date"].iloc[20 + 19]
    assert len(df) == 40 - 20


def _two_block_inputs() ->tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    daily, teu, bts = _synthetic_inputs(n_days=80)
    after = daily.index >= 30
    daily.loc[after, "date"] = daily.loc[after, "date"] + pd.Timedelta(days=21)
    return daily, teu, bts


def test_build_modeling_dataset_masks_windows_that_bridge_a_data_hole() -> None:
    daily, teu, bts = _two_block_inputs()
    df = build_modeling_dataset(daily, teu, bts, continuous_only=False)

    # Block A keeps rows 19-28: warm-up before 19, and row 29's target is in block B.
    # Block B keeps rows 50-78: rows 30-49 are masked (row 49's window is already clean).
    expected = pd.concat([daily["date"].iloc[19:29], daily["date"].iloc[50:79]])
    assert df["date"].tolist() == expected.tolist()
    assert (df["target_date"] - df["date"]).dt.days.max() <= MAX_REPORTING_GAP_DAYS


def test_build_modeling_dataset_rejects_unexplained_drops_across_blocks() -> None:
    daily, teu, bts = _two_block_inputs()
    daily.loc[55:74, "avg_days_berth"] = np.nan
    with pytest.raises(ValueError, match="dropped 61 rows"):
        build_modeling_dataset(daily, teu, bts, continuous_only=False)


def _walkforward_frame(n: int = 16) -> pd.DataFrame:
    dates = pd.bdate_range("2026-03-02", periods=n + 1)
    rng = np.random.default_rng(0)
    y = rng.integers(5, 25, size=n + 1).astype(float)
    return pd.DataFrame(
        {
            "date": dates[:-1],
            "target_date": dates[1:],
            "next_dow": dates[1:].dayofweek,
            "vessels_berth": y[:-1],
            "y_next_berth": y[1:],
            "f": np.arange(n, dtype=float),
        }
    )


class _RecordingModel:
    def __init__(self, log: list[dict[str, list[int]]]) -> None:
        self.log = log

    def fit(self, X: pd.DataFrame, y: pd.Series) -> _RecordingModel:
        self.log.append({"train": list(X.index)})
        return self

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        self.log[-1]["test"] = list(X.index)
        return np.zeros(len(X))


class _IntervalModel:
    converged = False

    def fit(self, X: pd.DataFrame, y: pd.Series) -> _IntervalModel:
        return self

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        self.last_ci = np.array([[4.0, 9.0]])
        return np.array([6.0])


@pytest.mark.parametrize("converged", [True, False])
def test_sarimax_model_reports_the_optimizer_convergence_flag(monkeypatch, converged) -> None:
    class _FakeResult:
        mle_retvals = {"converged": converged}

    class _FakeSARIMAX:
        def __init__(self, *args, **kwargs) -> None:
            pass

        def fit(self, **kwargs) -> _FakeResult:
            return _FakeResult()

    monkeypatch.setattr(train_eval, "SARIMAX", _FakeSARIMAX)
    df = _walkforward_frame()
    model = train_eval._SARIMAXModel().fit(df[["f"]], df["y_next_berth"])
    assert model.converged is converged


def test_walkforward_records_interval_bounds_and_convergence(monkeypatch) -> None:
    monkeypatch.setattr(
        train_eval,
        "_make_models",
        lambda: {"RidgeCV": _RecordingModel([]), "SARIMAX": _IntervalModel()},
    )
    monkeypatch.setattr(train_eval, "MODEL_NAMES", ("Persistence", "RidgeCV", "SARIMAX"))
    preds, _ = run_walkforward(_walkforward_frame(), ["f"], min_train_rows=10)

    assert preds["SARIMAX_lo95"].eq(4.0).all()
    assert preds["SARIMAX_hi95"].eq(9.0).all()
    assert not preds["SARIMAX_converged"].any()
    assert "RidgeCV_converged" not in preds.columns


def test_walkforward_trains_only_on_rows_before_the_test_row(monkeypatch) -> None:
    log: list[dict[str, list[int]]] = []
    monkeypatch.setattr(
        train_eval,
        "_make_models",
        lambda: {name: _RecordingModel(log) for name in ("RidgeCV", "HistGBR", "RandomForest", "SARIMAX")},
    )
    df = _walkforward_frame()
    min_train = 10
    preds, metrics = run_walkforward(df, ["f"], min_train_rows=min_train)

    assert len(preds) == len(df) - min_train
    assert (metrics["n_eval"] == len(df) - min_train).all()
    assert len(log) == 4 * (len(df) - min_train)
    for entry in log:
        (test_idx,) = entry["test"]
        assert entry["train"] == list(range(test_idx))
        assert (df.loc[entry["train"], "target_date"] <= df.loc[test_idx, "date"]).all()

    for k, row in preds.iterrows():
        idx = min_train + k
        history = df.iloc[:idx]
        assert row["ExpandingMean"] == pytest.approx(history["y_next_berth"].mean())
        same_dow = history.loc[history["next_dow"] == row["next_dow"], "y_next_berth"]
        assert row["DOWMean"] == pytest.approx(same_dow.mean())
        assert row["Persistence"] == df.loc[idx, "vessels_berth"]


def test_walkforward_requires_more_rows_than_the_training_floor() -> None:
    df = _walkforward_frame(n=10)
    with pytest.raises(ValueError, match="Need > 10 rows"):
        run_walkforward(df, ["f"], min_train_rows=10)


def test_walkforward_ridge_beats_persistence_on_cached_data() -> None:
    daily = pd.read_csv(DATA_DIR / "pola_daily_vessels.csv")
    teu = pd.read_csv(DATA_DIR / "pola_monthly_teu.csv")
    bts = pd.read_csv(DATA_DIR / "bts_weekly_indicators.csv")
    df = build_modeling_dataset(daily, teu, bts)

    preds, metrics = run_walkforward(df, CORE_FEATURES, min_train_rows=90)
    point_cols = ["Persistence", "DOWMean", "RidgeCV", "HistGBR", "SARIMAX"]
    assert np.isfinite(preds[point_cols + ["SARIMAX_lo95", "SARIMAX_hi95"]].to_numpy()).all()
    assert (preds["SARIMAX_lo95"] <= preds["SARIMAX"]).all()
    assert (preds["SARIMAX"] <= preds["SARIMAX_hi95"]).all()

    mae_by_model = metrics.set_index("model")["mae"]
    assert mae_by_model["RidgeCV"] < mae_by_model["Persistence"]
    assert mae_by_model["RidgeCV"] < mae_by_model["DOWMean"]
