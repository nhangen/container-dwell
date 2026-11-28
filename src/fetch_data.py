"""Fetch and parse public Port of LA, BTS, and The Dwell datasets."""

from __future__ import annotations

import gzip
import html
import json
import re
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pandas as pd

USER_AGENT = "Mozilla/5.0 (compatible; container-dwell-baseline/1.0)"

POLA_VESSELS_PDF_URL = (
    "https://www.portoflosangeles.org/getmedia/"
    "d0e1573d-2242-42fe-9d9d-57ea8bf4fb76/container-vessels-in-port"
)
POLA_ROTATIONS_PDF_URL = (
    "https://www.portoflosangeles.org/getmedia/"
    "472ff15d-bea9-48bb-aec9-606257a0aae4/"
    "shipping-line-services-and-port-rotations-by-alliance"
)
# Annual "Container Vessel Activity Summary" PDFs, only reachable via the Internet Archive
# (live kentico URLs are Cloudflare-blocked). Timestamps pin each snapshot.
POLA_ANNUAL_SUMMARY_WAYBACK: dict[int, tuple[str, str]] = {
    2015: ("20220303093135", "79aeef2f-c3e8-4277-82c3-c5eccc2492e2"),
    2016: ("20220302020437", "2d907886-b866-4610-9c62-b4171662ddad"),
    2017: ("20220302020349", "517cbd39-d632-489d-bddf-87750ca1ccb5"),
    2018: ("20220302020347", "1a8f2a5f-8d5f-4262-a1f8-2de701fc1bda"),
    2019: ("20220302123602", "a39485f1-46e4-44cd-98ff-d772cb663174"),
    2020: ("20220303141403", "0d0d0edf-642c-4c36-a19e-17a3ab9f7fbc"),
    2021: ("20220302020829", "ac55745f-1d72-4b4f-b1c3-8984a3bbee48"),
    2022: ("20230126223457", "cc5f5153-37b6-4563-bfa3-2b8b55997758"),
    2023: ("20240807161533", "f936a4b4-7e56-46ad-9c04-b47623eff754"),
    2024: ("20261029084629", "d4f44790-0ed5-49c8-abfb-5c70386d7135"),
}
# Daily container-vessels-in-port PDF snapshotted 2025-05-15 (last Wayback capture of 2025).
POLA_DAILY_PDF_2025_WAYBACK_URL = (
    "https://web.archive.org/web/20250515230949id_/"
    "https://kentico.portoflosangeles.org/getmedia/"
    "d0e1573d-2242-42fe-9d9d-57ea8bf4fb76/container-vessels-in-port"
)
THE_DWELL_BOXDWELL_URL = (
    "https://the-dwell.com/api/v1/series/boxdwell/"
    "los-angeles-import-containers.json"
)
BTS_SODA_BASE = "https://data.transportation.gov/resource/y5ut-ibwt.json"
BTS_ROW_LIMIT = 5000

MONTH_MAP = {
    "January": 1,
    "February": 2,
    "March": 3,
    "April": 4,
    "May": 5,
    "June": 6,
    "July": 7,
    "August": 8,
    "September": 9,
    "October": 10,
    "November": 11,
    "December": 12,
}


def _http_get_bytes(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if resp.status != 200:
            raise RuntimeError(f"HTTP {resp.status} fetching {url}")
        return resp.read()


def _wayback_pdf_bytes(url: str, attempts: int = 4) -> bytes:
    """Fetch an archived PDF; Wayback nodes intermittently serve HTML interstitials."""
    last: bytes = b""
    for attempt in range(attempts):
        try:
            raw = _http_get_bytes(url, timeout=120)
        except urllib.error.URLError:
            if attempt == attempts - 1:
                raise
            time.sleep(20 * (attempt + 1))
            continue
        if raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        if raw[:4] == b"%PDF":
            return raw
        last = raw
        time.sleep(10)
    raise RuntimeError(f"Wayback did not return a PDF for {url}; got {len(last)} bytes")


def _pdf_bytes_to_text(pdf_bytes: bytes) -> str:
    with tempfile.NamedTemporaryFile(suffix=".pdf") as tmp:
        tmp.write(pdf_bytes)
        tmp.flush()
        proc = subprocess.run(
            ["pdftotext", "-layout", tmp.name, "-"],
            capture_output=True,
            text=True,
            check=True,
        )
    return proc.stdout


def _parse_loose_float(value: str) -> float:
    # POLA PDFs contain stray double-dot floats (e.g. '6.8.33' for 6.83-ish averages);
    # keep the first dot and drop the rest rather than failing the whole year.
    if value.count(".") > 1:
        head, _, rest = value.partition(".")
        value = f"{head}.{rest.replace('.', '')}"
    return float(value)


def parse_pola_daily_vessels_text(text: str) -> pd.DataFrame:
    """Parse historical daily container vessel activity rows from POLA PDF text."""
    pattern = re.compile(
        r"^\s*(\d{1,2}/\d{1,2}/\d{4})\s+(\d+)\s+(\d+)\*?\s+(\d+)\s+([0-9.]+)\s+([0-9.]+)\s*$"
    )
    dated_line = re.compile(r"^\s*\d{1,2}/\d{1,2}/\d{4}\b")
    rows = []
    unmatched = []
    for line in text.splitlines():
        m = pattern.match(line)
        if not m:
            if dated_line.match(line):
                unmatched.append(line.strip())
            continue
        rows.append(
            {
                "date": pd.to_datetime(m.group(1)),
                "vessels_anchor": int(m.group(2)),
                "vessels_berth": int(m.group(3)),
                "vessels_departed": int(m.group(4)),
                "avg_days_berth": _parse_loose_float(m.group(5)),
                "avg_days_anc_berth": _parse_loose_float(m.group(6)),
            }
        )
    if unmatched:
        raise ValueError(
            f"{len(unmatched)} dated POLA vessel rows failed to parse; first: {unmatched[0]!r}"
        )
    if not rows:
        raise ValueError("No daily vessel activity rows matched in POLA PDF text.")
    return (
        pd.DataFrame(rows)
        .drop_duplicates("date")
        .sort_values("date")
        .reset_index(drop=True)
    )


def parse_pola_live_berth_snapshot(text: str) -> pd.DataFrame:
    """Parse current berth schedule rows from page 1 of POLA vessel activity PDF."""
    date_pat = re.compile(r"DAY/DATE:\s*(.+)")
    report_date = None
    rows = []
    # Match rows with vessel name followed by 2-3 MM/DD/YYYY dates (berth, ops began, est departure).
    row_pat = re.compile(
        r"\b([A-Za-z0-9][A-Za-z0-9 .\-/']+?)\s{2,}"
        r"(\d{1,2}/\d{1,2}/\d{4})\s+(\d{1,2}/\d{1,2}/\d{4})\s+(\d{1,2}/\d{1,2}/\d{4})"
    )
    for line in text.splitlines():
        if report_date is None:
            dm = date_pat.search(line)
            if dm:
                report_date = pd.to_datetime(dm.group(1).strip(), errors="coerce")
        if "HISTORICAL CONTAINER" in line:
            break
        m = row_pat.search(line)
        if m:
            arr_berth = pd.to_datetime(m.group(2))
            ops_began = pd.to_datetime(m.group(3))
            est_dep = pd.to_datetime(m.group(4))
            rows.append(
                {
                    "report_date": report_date,
                    "vessel_name": m.group(1).strip(),
                    "arrival_berth": arr_berth,
                    "ops_began": ops_began,
                    "est_departure": est_dep,
                    "scheduled_stay_days": (est_dep - arr_berth).days,
                }
            )
    return pd.DataFrame(rows)


def _fix_misprinted_year(df: pd.DataFrame, summary_year: int) -> pd.DataFrame:
    # Annual summary PDFs contain a rare misprinted date year (e.g. '6/5/2009' for 6/5/2019);
    # remap rows whose year cannot belong to the summary year to it.
    bad = (df["date"].dt.year < 2015) | (df["date"].dt.year > 2026)
    if bad.any():
        df.loc[bad, "date"] = df.loc[bad, "date"].apply(
            lambda ts: ts.replace(year=summary_year)
        )
    return df


def fetch_pola_historical_vessels() -> pd.DataFrame:
    """Pull 2015-2025 POLA daily berth counts from archived annual summary PDFs.

    Wayback Machine copies are the only stable source: live kentico.portoflosangeles.org
    URLs are Cloudflare-blocked and the current daily PDF resets each January. The
    last available capture of the 2025 daily PDF (May 15, 2025) covers 2025 Jan-May;
    2025 May-Dec has no surviving public snapshot.
    """
    frames = []
    for summary_year, (ts, guid) in POLA_ANNUAL_SUMMARY_WAYBACK.items():
        url = (
            f"https://web.archive.org/web/{ts}id_/"
            f"https://kentico.portoflosangeles.org/getmedia/{guid}/"
            f"Port-of-Los-Angeles-Container-Vessel-Activity-Summary-{summary_year}"
        )
        text = _pdf_bytes_to_text(_wayback_pdf_bytes(url))
        df = _fix_misprinted_year(parse_pola_daily_vessels_text(text), summary_year)
        frames.append(df)
    text_2025 = _pdf_bytes_to_text(_wayback_pdf_bytes(POLA_DAILY_PDF_2025_WAYBACK_URL))
    frames.append(parse_pola_daily_vessels_text(text_2025))
    return (
        pd.concat(frames, ignore_index=True)
        .drop_duplicates("date")
        .sort_values("date")
        .reset_index(drop=True)
    )


def _clean_numeric_cell(raw: str) -> float | None:
    cleaned = html.unescape(re.sub(r"<[^>]+>", " ", raw)).replace("\xa0", "").strip()
    cleaned = re.sub(r"[^0-9.]", "", cleaned)
    # POLA 2020 November Total TEUs contains a stray period typo ('889.,748.15').
    cleaned = re.sub(r"\.(?=.*\.)", "", cleaned)
    if not cleaned:
        return None
    return float(cleaned)


def parse_pola_teu_table(page_html: str, year: int) -> pd.DataFrame:
    """Parse monthly TEU statistics from a Port of LA Historical TEU Statistics page."""
    tables = re.findall(r"<table[^>]*>.*?</table>", page_html, re.S | re.I)
    if not tables:
        raise ValueError(f"No HTML table found for POLA TEU year {year}")
    rows = []
    for tr in re.findall(r"<tr[^>]*>.*?</tr>", tables[-1], re.S | re.I)[1:]:
        raw_cells = re.findall(r"<t[hd][^>]*>.*?</t[hd]>", tr, re.S | re.I)
        if len(raw_cells) < 8:
            continue
        month_name = (
            html.unescape(re.sub(r"<[^>]+>", " ", raw_cells[0]))
            .replace("\xa0", "")
            .strip()
        )
        if month_name not in MONTH_MAP:
            continue
        total_teus = _clean_numeric_cell(raw_cells[7])
        if total_teus is None:
            continue
        month_num = MONTH_MAP[month_name]
        month_start = pd.Timestamp(year=year, month=month_num, day=1)
        # POLA publishes prior-month TEUs mid-month; lag availability to month_end + 15 days.
        avail_date = month_start + pd.offsets.MonthEnd(1) + pd.Timedelta(days=15)
        rows.append(
            {
                "month_date": month_start,
                "avail_date": avail_date,
                "loaded_imports_teu": _clean_numeric_cell(raw_cells[1]),
                "empty_imports_teu": _clean_numeric_cell(raw_cells[2]),
                "total_imports_teu": _clean_numeric_cell(raw_cells[3]),
                "loaded_exports_teu": _clean_numeric_cell(raw_cells[4]),
                "empty_exports_teu": _clean_numeric_cell(raw_cells[5]),
                "total_exports_teu": _clean_numeric_cell(raw_cells[6]),
                "total_teus": total_teus,
            }
        )
    return pd.DataFrame(rows)


def fetch_pola_monthly_teus(start_year: int = 2019, end_year: int = 2026) -> pd.DataFrame:
    """Download and combine Port of LA monthly TEU tables across years."""
    frames = []
    for yr in range(start_year, end_year + 1):
        if yr == 2020:
            url = "https://www.portoflosangeles.org/Business/statistics/container-statistics/Historical-TEU-Statistics-2020"
        else:
            url = f"https://www.portoflosangeles.org/Business/statistics/Container-Statistics/Historical-TEU-Statistics-{yr}"
        page_html = _http_get_bytes(url).decode("utf-8", errors="replace")
        frames.append(parse_pola_teu_table(page_html, yr))
    return (
        pd.concat(frames, ignore_index=True)
        .drop_duplicates("month_date")
        .sort_values("month_date")
        .reset_index(drop=True)
    )


def fetch_bts_series(indicator: str, measure1: str | None = None, col_name: str = "value") -> pd.DataFrame:
    """Query one time series from BTS Supply Chain and Freight Indicators (y5ut-ibwt)."""
    where = f"indicator='{indicator}'"
    if measure1 is not None:
        where += f" AND measure1='{measure1}'"
    url = (
        f"{BTS_SODA_BASE}?$where={urllib.parse.quote(where)}"
        f"&$limit={BTS_ROW_LIMIT}&$order=date%20ASC"
    )
    rows = json.loads(_http_get_bytes(url).decode("utf-8"))
    if not rows:
        raise ValueError(f"BTS query returned no rows: {where}")
    if len(rows) >= BTS_ROW_LIMIT:
        raise ValueError(f"BTS query hit the {BTS_ROW_LIMIT}-row limit and may be truncated: {where}")
    df = pd.DataFrame(rows)
    df["date"] = pd.to_datetime(df["date"])
    df[col_name] = pd.to_numeric(df["value1"], errors="coerce")
    return (
        df[["date", col_name]]
        .dropna()
        .drop_duplicates("date")
        .sort_values("date")
        .reset_index(drop=True)
    )


def fetch_bts_weekly_indicators() -> pd.DataFrame:
    """Pull weekly vessel capacity, anchorage queue, and SoCal rail terminal dwell from BTS."""
    specs = [
        ("Capacity of Containerships Calling at U.S. Ports (in TEUs)", None, "us_vessel_teu_cap", 7),
        ("Number of Containerships Awaiting Berths at all U.S. Ports", "LA-LB", "lalb_ships_awaiting", 3),
        ("Number of Containerships Anchored off U.S. Ports", "West", "west_ships_anchored", 3),
        ("Average Dwell Time at Class I Railroad Terminals", "Barstow, CA", "barstow_bnsf_dwell_hrs", 7),
        ("Average Dwell Time at Class I Railroad Terminals", "West Colton, CA", "wcolton_up_dwell_hrs", 7),
        ("U.S. Class I Rail Intermodal Units", None, "us_rail_intermodal_units", 7),
    ]
    frames = []
    for ind, m1, col, lag_days in specs:
        s = fetch_bts_series(ind, m1, col)
        s["avail_date"] = s["date"] + pd.Timedelta(days=lag_days)
        s["series_name"] = col
        s = s.rename(columns={col: "value"})
        frames.append(s[["date", "avail_date", "series_name", "value"]])
    return pd.concat(frames, ignore_index=True)


def fetch_the_dwell_box_dwell() -> pd.DataFrame:
    """Fetch Port of LA daily import container 9+ day dwell share from The Dwell API."""
    payload = json.loads(_http_get_bytes(THE_DWELL_BOXDWELL_URL).decode("utf-8"))
    pts = payload["series"][0]["points"]
    df = pd.DataFrame(pts)
    df["date"] = pd.to_datetime(df["date"])
    df = df.rename(columns={"value": "import_dwell_9plus_pct"})
    return df[["date", "import_dwell_9plus_pct"]].sort_values("date").reset_index(drop=True)


def fetch_all_data(data_dir: Path) -> dict[str, pd.DataFrame]:
    """Download all public datasets and save parsed CSVs to data_dir."""
    data_dir.mkdir(parents=True, exist_ok=True)

    vessels_text = _pdf_bytes_to_text(_http_get_bytes(POLA_VESSELS_PDF_URL))
    daily_vessels = parse_pola_daily_vessels_text(vessels_text)
    live_berth = parse_pola_live_berth_snapshot(vessels_text)
    historical_vessels = fetch_pola_historical_vessels()
    daily_vessels = (
        pd.concat([historical_vessels, daily_vessels], ignore_index=True)
        .drop_duplicates("date")
        .sort_values("date")
        .reset_index(drop=True)
    )
    monthly_teu = fetch_pola_monthly_teus(2019, 2026)
    bts_weekly = fetch_bts_weekly_indicators()
    box_dwell = fetch_the_dwell_box_dwell()

    rotations_text = _pdf_bytes_to_text(_http_get_bytes(POLA_ROTATIONS_PDF_URL))
    (data_dir / "pola_alliance_rotations.txt").write_text(rotations_text, encoding="utf-8")

    outputs = {
        "pola_daily_vessels": daily_vessels,
        "pola_live_berth_schedule": live_berth,
        "pola_monthly_teu": monthly_teu,
        "bts_weekly_indicators": bts_weekly,
        "pola_daily_box_dwell": box_dwell,
    }
    for name, df in outputs.items():
        df.to_csv(data_dir / f"{name}.csv", index=False)

    return outputs
