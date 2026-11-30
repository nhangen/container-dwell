import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '../..');

const MODEL_ROLES = {
  RidgeCV: 'Linear model',
  HistGBR: 'Gradient boosting',
  SARIMAX: 'Seasonal time series',
  RandomForest: 'Random forest',
  Persistence: 'Same as yesterday',
  DOWMean: 'Weekday average',
  ExpandingMean: 'Expanding mean',
};

const DISPLAY_MODELS = ['RidgeCV', 'HistGBR', 'SARIMAX', 'RandomForest', 'Persistence', 'DOWMean'];

function readCsv(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`build-data: missing input ${filePath}`);
  }
  return parseCsv(fs.readFileSync(filePath, 'utf8'));
}

function finiteCell(row, column, filePath) {
  const value = Number(row[column]);
  if (row[column] === undefined || row[column] === '' || !Number.isFinite(value)) {
    throw new Error(`build-data: ${column} is empty or not a number for ${row.date} in ${filePath}`);
  }
  return value;
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).filter(Boolean).map((line) => {
    const cols = line.split(',');
    const row = {};
    for (let i = 0; i < headers.length; i++) {
      row[headers[i]] = (cols[i] ?? '').trim();
    }
    return row;
  });
}

export function buildReplayData(repoRoot = DEFAULT_ROOT) {
  const predPath = path.join(repoRoot, 'artifacts', 'walkforward_predictions.csv');
  const metricsPath = path.join(repoRoot, 'artifacts', 'metrics.csv');
  const vesselsPath = path.join(repoRoot, 'data', 'pola_daily_vessels.csv');
  const datasetPath = path.join(repoRoot, 'data', 'modeling_dataset.csv');

  const predRows = readCsv(predPath);
  const metricRows = readCsv(metricsPath);

  const vesselsByDate = new Map();
  for (const r of readCsv(vesselsPath)) {
    vesselsByDate.set(r.date, r);
  }

  const roll20ByDate = new Map();
  for (const r of readCsv(datasetPath)) {
    roll20ByDate.set(r.date, r);
  }

  const mae = {};
  const metricsByModel = {};
  for (const r of metricRows) {
    const m = r.model;
    const val = Number(r.mae);
    mae[m] = val;
    metricsByModel[m] = {
      id: m,
      role: MODEL_ROLES[m] || m,
      mae: val,
      rmse: Number(r.rmse),
      r2: Number(r.r2),
      bias: Number(r.bias),
    };
  }

  const models = DISPLAY_MODELS
    .filter((id) => metricsByModel[id])
    .map((id) => metricsByModel[id])
    .sort((a, b) => a.mae - b.mae);

  const modelKeys = Object.keys(mae);
  let coveredCount = 0;

  const days = predRows.map((r, index) => {
    const actual = Number(r.actual);
    const preds = {};
    for (const k of modelKeys) {
      if (r[k] !== undefined && r[k] !== '') {
        preds[k] = Number(r[k]);
      }
    }
    for (const m of models) {
      if (!Number.isFinite(preds[m.id])) {
        throw new Error(`build-data: no ${m.id} prediction for ${r.target_date}`);
      }
    }
    const sarimaxLo95 = Number(r.SARIMAX_lo95);
    const sarimaxHi95 = Number(r.SARIMAX_hi95);
    if (!Number.isFinite(sarimaxLo95) || !Number.isFinite(sarimaxHi95)) {
      throw new Error(`build-data: SARIMAX_lo95/SARIMAX_hi95 missing for ${r.target_date}`);
    }
    if (actual >= sarimaxLo95 && actual <= sarimaxHi95) {
      coveredCount += 1;
    }

    const v = vesselsByDate.get(r.target_date);
    const roll20Row = roll20ByDate.get(r.target_date);
    const roll20 = roll20Row && roll20Row.berth_roll20 !== '' ? finiteCell(roll20Row, 'berth_roll20', datasetPath) : null;
    if (!v) {
      throw new Error(`build-data: no pola_daily_vessels row for ${r.target_date}`);
    }

    return {
      index,
      obsDate: r.obs_date,
      targetDate: r.target_date,
      nextDow: Number(r.next_dow),
      actual,
      preds,
      sarimaxLo95,
      sarimaxHi95,
      offshore: finiteCell(v, 'vessels_anchor', vesselsPath),
      departed: finiteCell(v, 'vessels_departed', vesselsPath),
      avgDaysAtBerth: finiteCell(v, 'avg_days_berth', vesselsPath),
      roll20,
    };
  });

  return {
    window: '2026',
    totalDays: days.length,
    maxBerths: 18,
    sarimaxCoverage: days.length ? coveredCount / days.length : 0,
    models,
    mae,
    days,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = buildReplayData(DEFAULT_ROOT);
  const outDir = path.join(DEFAULT_ROOT, 'app', 'public', 'data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'replay.json');
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${data.totalDays} days to ${path.relative(DEFAULT_ROOT, outPath)}`);
}
