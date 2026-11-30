import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReplayData } from '../scripts/build-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

function parseCsv(filePath) {
  const lines = fs.readFileSync(filePath, 'utf8').trim().split(/\r?\n/);
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(',');
    const row = {};
    headers.forEach((h, i) => {
      row[h] = (cols[i] ?? '').trim();
    });
    return row;
  });
}

describe('build-data', () => {
  const data = buildReplayData(REPO_ROOT);
  const predCsv = parseCsv(path.join(REPO_ROOT, 'artifacts', 'walkforward_predictions.csv'));
  const metricsCsv = parseCsv(path.join(REPO_ROOT, 'artifacts', 'metrics.csv'));

  it('matches the row count and column mapping of walkforward_predictions.csv', () => {
    expect(data.totalDays).toBe(predCsv.length);
    expect(data.days.length).toBe(115);

    const first = data.days[0];
    const firstCsv = predCsv[0];
    expect(first.obsDate).toBe(firstCsv.obs_date);
    expect(first.targetDate).toBe(firstCsv.target_date);
    expect(first.actual).toBe(Number(firstCsv.actual));
    expect(first.sarimaxLo95).toBeCloseTo(Number(firstCsv.SARIMAX_lo95), 6);
    expect(first.sarimaxHi95).toBeCloseTo(Number(firstCsv.SARIMAX_hi95), 6);
    expect(first.preds.RidgeCV).toBeCloseTo(Number(firstCsv.RidgeCV), 6);
    expect(first.preds.HistGBR).toBeCloseTo(Number(firstCsv.HistGBR), 6);
    expect(first.preds.RandomForest).toBeCloseTo(Number(firstCsv.RandomForest), 6);
    expect(first.preds.SARIMAX).toBeCloseTo(Number(firstCsv.SARIMAX), 6);
    expect(first.preds.Persistence).toBeCloseTo(Number(firstCsv.Persistence), 6);
    expect(first.preds.DOWMean).toBeCloseTo(Number(firstCsv.DOWMean), 6);
  });

  it('matches MAE values from artifacts/metrics.csv for the 2026 window', () => {
    for (const row of metricsCsv) {
      expect(data.mae[row.model]).toBeCloseTo(Number(row.mae), 8);
    }
    for (const m of data.models) {
      const csvRow = metricsCsv.find((r) => r.model === m.id);
      expect(csvRow).toBeDefined();
      expect(m.mae).toBeCloseTo(Number(csvRow.mae), 8);
    }
  });
});
