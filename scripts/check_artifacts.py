"""Check regenerated artifacts against the committed copies.

SARIMAX fits stop at maxiter=50 without converging, so their output shifts
with the platform's BLAS and optimizer path. Every other column must match
to float precision; SARIMAX aggregates get a drift tolerance and SARIMAX
per-day predictions are covered by those aggregates instead.
"""

import io
import subprocess
import sys

import numpy as np
import pandas as pd

RTOL = 1e-6
ATOL = 1e-8
SARIMAX_METRIC_ATOL = {
    "mae": 0.01,
    "rmse": 0.01,
    "r2": 0.005,
    "bias": 0.02,
    "p90_abs_err": 0.1,
}
SARIMAX_SIGNIFICANCE_ATOL = 0.1


def committed(path: str) -> pd.DataFrame:
    blob = subprocess.run(
        ["git", "show", f"HEAD:{path}"], check=True, capture_output=True
    ).stdout
    return pd.read_csv(io.BytesIO(blob))


def sarimax_rows(df: pd.DataFrame) -> pd.Series:
    mask = pd.Series(False, index=df.index)
    for col in ("model", "model_a", "model_b"):
        if col in df.columns:
            mask |= df[col].astype(str).eq("SARIMAX")
    return mask


def column_atol(path: str, col: str) -> float | None:
    if "significance" in path:
        return SARIMAX_SIGNIFICANCE_ATOL
    return SARIMAX_METRIC_ATOL.get(col)


def compare(path: str) -> list[str]:
    old, new = committed(path), pd.read_csv(path)
    if list(old.columns) != list(new.columns) or len(old) != len(new):
        return [f"{path}: shape or columns changed ({old.shape} -> {new.shape})"]

    errors = []
    loose = sarimax_rows(old)
    for col in old.columns:
        if col.startswith("SARIMAX"):
            continue
        a, b = old[col], new[col]
        if not (pd.api.types.is_numeric_dtype(a) and pd.api.types.is_numeric_dtype(b)):
            if not a.astype(str).equals(b.astype(str)):
                errors.append(f"{path}: column {col} differs")
            continue
        strict = ~loose
        if not np.allclose(a[strict], b[strict], rtol=RTOL, atol=ATOL, equal_nan=True):
            errors.append(f"{path}: column {col} differs beyond float precision")
        if loose.any() and col != "n" and col != "n_eval":
            atol = column_atol(path, col)
            if atol is None:
                atol = ATOL
            diff = (a[loose] - b[loose]).abs().max()
            if diff > atol:
                errors.append(
                    f"{path}: SARIMAX {col} drifted by {diff:.4g} (limit {atol})"
                )
        elif loose.any() and not a[loose].equals(b[loose]):
            errors.append(f"{path}: SARIMAX {col} differs")
    return errors


def main() -> int:
    paths = subprocess.run(
        ["git", "ls-files", "artifacts/*.csv"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    errors = [e for p in paths for e in compare(p)]
    for e in errors:
        print(e)
    print(f"checked {len(paths)} artifacts, {len(errors)} problem(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
