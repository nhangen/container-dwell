"""Expanding-window walk-forward training, ablation, and error diagnostics."""

from __future__ import annotations

from pathlib import Path

import warnings

import numpy as np
import pandas as pd
from scipy import stats
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import RidgeCV
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from statsmodels.tsa.statespace.sarimax import SARIMAX

from src.features import CORE_FEATURES, EXTENDED_FEATURES

ARTIFACT_FLOAT_FORMAT = "%.10g"

DOW_LABELS = {0: "Mon", 1: "Tue", 2: "Wed", 3: "Thu", 4: "Fri"}

MODEL_NAMES = (
    "Persistence",
    "ExpandingMean",
    "DOWMean",
    "RidgeCV",
    "HistGBR",
    "RandomForest",
    "SARIMAX",
)


def _evaluate_predictions(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    err = y_true - y_pred
    return {
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "rmse": float(root_mean_squared_error(y_true, y_pred)),
        "r2": float(r2_score(y_true, y_pred)),
        "bias": float(np.mean(err)),
        "p90_abs_err": float(np.percentile(np.abs(err), 90)),
    }


class _SARIMAXModel:
    """statsmodels SARIMAX wrapped in the sklearn fit/predict interface.

    Order (1,0,1) x (1,0,0,5): weekly seasonality on the 5-business-day cycle,
    with the walk-forward feature columns as exogenous regressors.
    """

    def fit(self, X: pd.DataFrame, y: pd.Series) -> _SARIMAXModel:
        # Convergence is recorded per fit and reported by the pipeline, so the
        # per-fit ConvergenceWarning would only repeat it thousands of times.
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            self._res = SARIMAX(
                y.to_numpy(dtype=float),
                exog=X.to_numpy(dtype=float),
                order=(1, 0, 1),
                seasonal_order=(1, 0, 0, 5),
            ).fit(disp=False, maxiter=50)
        self.converged = bool(self._res.mle_retvals.get("converged", False))
        return self

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            fc = self._res.get_forecast(steps=len(X), exog=X.to_numpy(dtype=float))
            self.last_ci = np.asarray(fc.conf_int(alpha=0.05))
            return np.asarray(fc.predicted_mean)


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
            n_jobs=-1,
            random_state=random_state,
        ),
        "SARIMAX": _SARIMAXModel(),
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
            ci = getattr(est, "last_ci", None)
            if ci is not None:
                row_out[f"{name}_lo95"], row_out[f"{name}_hi95"] = ci[0]
            converged = getattr(est, "converged", None)
            if converged is not None:
                row_out[f"{name}_converged"] = converged
        records.append(row_out)

    preds = pd.DataFrame(records)
    y_true = preds["actual"].to_numpy()
    metrics_rows = []
    for name in MODEL_NAMES:
        m = _evaluate_predictions(y_true, preds[name].to_numpy())
        m["model"] = name
        m["n_eval"] = len(preds)
        metrics_rows.append(m)
    metrics = pd.DataFrame(metrics_rows)[
        ["model", "n_eval", "mae", "rmse", "r2", "bias", "p90_abs_err"]
    ]
    return preds, metrics


def model_significance(preds: pd.DataFrame) -> pd.DataFrame:
    """Pair models with paired t-tests on per-day squared and absolute errors.

    Rows are model pairs; each p-value tests whether the pair's mean per-day
    error (loss differential) differs. Requires >= 2 shared eval days.
    """
    models = [c for c in MODEL_NAMES if c in preds.columns]
    actual = preds["actual"].to_numpy(dtype=float)
    rows = []
    for i, a in enumerate(models):
        for b in models[i + 1 :]:
            sq_a = (actual - preds[a].to_numpy(dtype=float)) ** 2
            sq_b = (actual - preds[b].to_numpy(dtype=float)) ** 2
            t_sq, p_sq = stats.ttest_rel(sq_a, sq_b)
            ab_a = np.abs(actual - preds[a].to_numpy(dtype=float))
            ab_b = np.abs(actual - preds[b].to_numpy(dtype=float))
            t_ab, p_ab = stats.ttest_rel(ab_a, ab_b)
            rows.append(
                {
                    "model_a": a,
                    "model_b": b,
                    "mae_a": float(ab_a.mean()),
                    "mae_b": float(ab_b.mean()),
                    "t_sq": float(t_sq),
                    "p_sq": float(p_sq),
                    "t_abs": float(t_ab),
                    "p_abs": float(p_ab),
                    "n": len(preds),
                }
            )
    return pd.DataFrame(rows)


def train_and_evaluate(
    modeling_df: pd.DataFrame,
    artifacts_dir: Path,
    min_train_rows: int = 90,
    artifact_suffix: str = "",
) -> dict[str, pd.DataFrame]:
    """Evaluate core vs extended feature sets and persist metrics, predictions, and diagnostics.

    `artifact_suffix` namespaces the output files (e.g. "_multiyear") so the
    2026-only baseline and a multi-year evaluation can coexist.
    """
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

    significance = model_significance(preds_core)
    significance.to_csv(
        artifacts_dir / f"model_significance{artifact_suffix}.csv",
        index=False,
        float_format=ARTIFACT_FLOAT_FORMAT,
    )

    metrics_core.to_csv(
        artifacts_dir / f"metrics{artifact_suffix}.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT
    )
    ablation.to_csv(
        artifacts_dir / f"ablation{artifact_suffix}.csv", index=False, float_format=ARTIFACT_FLOAT_FORMAT
    )
    preds_core.to_csv(
        artifacts_dir / f"walkforward_predictions{artifact_suffix}.csv",
        index=False,
        float_format=ARTIFACT_FLOAT_FORMAT,
    )
    preds_ext.to_csv(
        artifacts_dir / f"walkforward_predictions_extended{artifact_suffix}.csv",
        index=False,
        float_format=ARTIFACT_FLOAT_FORMAT,
    )
    dow_breakdown.to_csv(
        artifacts_dir / f"dow_error_breakdown{artifact_suffix}.csv",
        index=False,
        float_format=ARTIFACT_FLOAT_FORMAT,
    )
    coef_df.to_csv(
        artifacts_dir / f"ridge_coefficients{artifact_suffix}.csv",
        index=False,
        float_format=ARTIFACT_FLOAT_FORMAT,
    )

    return {
        "metrics": metrics_core,
        "ablation": ablation,
        "predictions": preds_core,
        "dow_breakdown": dow_breakdown,
        "coefficients": coef_df,
        "significance": significance,
    }
