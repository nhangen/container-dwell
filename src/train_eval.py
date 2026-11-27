"""Expanding-window walk-forward training, ablation, and error diagnostics."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import RidgeCV
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from src.features import CORE_FEATURES, EXTENDED_FEATURES

ARTIFACT_FLOAT_FORMAT = "%.10g"

DOW_LABELS = {0: "Mon", 1: "Tue", 2: "Wed", 3: "Thu", 4: "Fri"}


def _evaluate_predictions(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    err = y_true - y_pred
    return {
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "rmse": float(root_mean_squared_error(y_true, y_pred)),
        "r2": float(r2_score(y_true, y_pred)),
        "bias": float(np.mean(err)),
        "p90_abs_err": float(np.percentile(np.abs(err), 90)),
    }


def _make_models(random_state: int = 42) -> dict[str, object]:
    alphas = np.logspace(0, 3, 25)
    return {
        "RidgeCV": make_pipeline(StandardScaler(), RidgeCV(alphas=alphas)),
        "HistGBR": HistGradientBoostingRegressor(
            max_depth=3,
            learning_rate=0.05,
            max_iter=80,
            min_samples_leaf=10,
            random_state=random_state,
        ),
        "RandomForest": RandomForestRegressor(
            n_estimators=150,
            max_depth=5,
            min_samples_leaf=5,
            random_state=random_state,
        ),
    }


def run_walkforward(
    df: pd.DataFrame,
    feature_cols: list[str],
    min_train_rows: int = 90,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Run expanding-window 1-step-ahead walk-forward evaluation."""
    if len(df) <= min_train_rows:
        raise ValueError(f"Need > {min_train_rows} rows for walk-forward, got {len(df)}")

    records = []
    for idx in range(min_train_rows, len(df)):
        train_df = df.iloc[:idx]
        test_row = df.iloc[idx : idx + 1]
        target_dow = int(test_row["next_dow"].iloc[0])

        row_out = {
            "obs_date": test_row["date"].iloc[0],
            "target_date": test_row["target_date"].iloc[0],
            "next_dow": target_dow,
            "actual": float(test_row["y_next_berth"].iloc[0]),
            "Persistence": float(test_row["vessels_berth"].iloc[0]),
            "ExpandingMean": float(train_df["y_next_berth"].mean()),
            "DOWMean": float(
                train_df.loc[train_df["next_dow"] == target_dow, "y_next_berth"].mean()
            ),
        }
        for name, est in _make_models().items():
            est.fit(train_df[feature_cols], train_df["y_next_berth"])
            row_out[name] = float(est.predict(test_row[feature_cols])[0])
        records.append(row_out)

    preds = pd.DataFrame(records)
    model_names = ["Persistence", "ExpandingMean", "DOWMean", "RidgeCV", "HistGBR", "RandomForest"]
    y_true = preds["actual"].to_numpy()
    metrics_rows = []
    for name in model_names:
        m = _evaluate_predictions(y_true, preds[name].to_numpy())
        m["model"] = name
        m["n_eval"] = len(preds)
        metrics_rows.append(m)
    metrics = pd.DataFrame(metrics_rows)[
        ["model", "n_eval", "mae", "rmse", "r2", "bias", "p90_abs_err"]
    ]
    return preds, metrics


def train_and_evaluate(
    modeling_df: pd.DataFrame,
    artifacts_dir: Path,
    min_train_rows: int = 90,
) -> dict[str, pd.DataFrame]:
    """Evaluate core vs extended feature sets and persist metrics, predictions, and diagnostics."""
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    preds_core, metrics_core = run_walkforward(modeling_df, CORE_FEATURES, min_train_rows)
    metrics_core["feature_set"] = "Core (Vessel + Schedule)"

    preds_ext, metrics_ext = run_walkforward(modeling_df, EXTENDED_FEATURES, min_train_rows)
    metrics_ext["feature_set"] = "Extended (+TEU +Cap +Rail +Wait)"

    ablation = pd.concat([metrics_core, metrics_ext], ignore_index=True)

    dow_rows = []
    for dow_idx, grp in preds_core.groupby("next_dow"):
        y = grp["actual"].to_numpy()
        dow_rows.append(
            {
                "next_dow": int(dow_idx),
                "dow_label": DOW_LABELS[int(dow_idx)],
                "n_days": len(grp),
                "actual_mean": float(np.mean(y)),
                "ridge_pred_mean": float(grp["RidgeCV"].mean()),
                "persistence_mae": float(mean_absolute_error(y, grp["Persistence"])),
                "dow_mean_mae": float(mean_absolute_error(y, grp["DOWMean"])),
                "ridge_mae": float(mean_absolute_error(y, grp["RidgeCV"])),
                "ridge_bias": float(np.mean(y - grp["RidgeCV"])),
                "histgbr_mae": float(mean_absolute_error(y, grp["HistGBR"])),
            }
        )
    dow_breakdown = pd.DataFrame(dow_rows).sort_values("next_dow").reset_index(drop=True)

    final_ridge = _make_models()["RidgeCV"]
    final_ridge.fit(modeling_df[CORE_FEATURES], modeling_df["y_next_berth"])
    ridge_est = final_ridge.named_steps["ridgecv"]
    coef_df = (
        pd.DataFrame(
            {
                "feature": CORE_FEATURES,
                "std_coef": ridge_est.coef_,
                "abs_std_coef": np.abs(ridge_est.coef_),
                "selected_alpha": float(ridge_est.alpha_),
            }
        )
        .sort_values("abs_std_coef", ascending=False)
        .reset_index(drop=True)
    )

    metrics_core.to_csv(artifacts_dir / "metrics.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT)
    ablation.to_csv(artifacts_dir / "ablation.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT)
    preds_core.to_csv(artifacts_dir / "walkforward_predictions.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT)
    preds_ext.to_csv(artifacts_dir / "walkforward_predictions_extended.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT)
    dow_breakdown.to_csv(artifacts_dir / "dow_error_breakdown.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT)
    coef_df.to_csv(artifacts_dir / "ridge_coefficients.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT)

    return {
        "metrics": metrics_core,
        "ablation": ablation,
        "predictions": preds_core,
        "dow_breakdown": dow_breakdown,
        "coefficients": coef_df,
    }
