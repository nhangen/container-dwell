import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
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

describe('build-data input validation', () => {
  const roots = [];
  afterAll(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

  function makeRoot({ dropFile, editPreds, editVessels } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'berth-replay-'));
    roots.push(root);
    for (const rel of [
      'artifacts/walkforward_predictions.csv',
      'artifacts/metrics.csv',
      'data/pola_daily_vessels.csv',
      'data/modeling_dataset.csv',
    ]) {
      if (rel === dropFile) continue;
      fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
      let text = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      if (editPreds && rel.endsWith('walkforward_predictions.csv')) text = editPreds(text);
      if (editVessels && rel.endsWith('pola_daily_vessels.csv')) text = editVessels(text);
      fs.writeFileSync(path.join(root, rel), text);
    }
    return root;
  }

  it('fails when the vessels CSV is missing instead of reporting zero offshore', () => {
    expect(() => buildReplayData(makeRoot({ dropFile: 'data/pola_daily_vessels.csv' }))).toThrow(/pola_daily_vessels/);
  });

  it('fails when the modeling dataset is missing', () => {
    expect(() => buildReplayData(makeRoot({ dropFile: 'data/modeling_dataset.csv' }))).toThrow(/modeling_dataset/);
  });

  it('fails when a displayed model has no prediction for a day', () => {
    const blankFirstRidge = (text) => {
      const lines = text.split('\n');
      const col = lines[0].split(',').indexOf('RidgeCV');
      const cells = lines[1].split(',');
      cells[col] = '';
      lines[1] = cells.join(',');
      return lines.join('\n');
    };
    expect(() => buildReplayData(makeRoot({ editPreds: blankFirstRidge }))).toThrow(/RidgeCV/);
  });

  it('reports a missing 20-day average as null rather than the day\'s actual count', () => {
    const data = buildReplayData(REPO_ROOT);
    const last = data.days[data.days.length - 1];
    expect(last.targetDate).toBe('2026-11-25');
    expect(last.roll20).toBeNull();
    expect(data.days[0].roll20).toEqual(expect.any(Number));
  });

  it('fails when a vessel row has an empty offshore count', () => {
    const blankLastAnchor = (text) => {
      const lines = text.trimEnd().split('\n');
      const col = lines[0].split(',').indexOf('vessels_anchor');
      const cells = lines[lines.length - 1].split(',');
      cells[col] = '';
      lines[lines.length - 1] = cells.join(',');
      return lines.join('\n') + '\n';
    };
    expect(() => buildReplayData(makeRoot({ editVessels: blankLastAnchor }))).toThrow(/vessels_anchor/);
  });

  it('fails when the SARIMAX interval columns are missing', () => {
    const renameLo = (text) => text.replace('SARIMAX_lo95', 'SARIMAX_low');
    expect(() => buildReplayData(makeRoot({ editPreds: renameLo }))).toThrow(/SARIMAX_lo95/);
  });
});
