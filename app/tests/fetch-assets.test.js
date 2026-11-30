import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchGlbBuffer } from '../src/scene/glb.js';
import { loadReplayData } from '../src/data.js';

function stubFetch(response) {
  vi.stubGlobal('fetch', vi.fn(async () => response));
}

function glbBytes() {
  const buf = new ArrayBuffer(12);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, 12, true);
  return buf;
}

afterEach(() => vi.unstubAllGlobals());

describe('fetchGlbBuffer', () => {
  it('rejects with the URL and status when the asset is missing', async () => {
    stubFetch({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
    await expect(fetchGlbBuffer('/models/glb/x.glb')).rejects.toThrow(/\/models\/glb\/x\.glb.*404/);
  });

  it('rejects a 200 response that is not a GLB, such as an HTML fallback page', async () => {
    const html = new TextEncoder().encode('<!doctype html><html></html>').buffer;
    stubFetch({ ok: true, status: 200, arrayBuffer: async () => html });
    await expect(fetchGlbBuffer('/models/glb/x.glb')).rejects.toThrow(/not a GLB/);
  });

  it('returns the buffer for a GLB response', async () => {
    const buf = glbBytes();
    stubFetch({ ok: true, status: 200, arrayBuffer: async () => buf });
    await expect(fetchGlbBuffer('/models/glb/x.glb')).resolves.toBe(buf);
  });
});

describe('loadReplayData', () => {
  it('rejects with the status when replay.json is missing', async () => {
    stubFetch({ ok: false, status: 404, json: async () => ({}) });
    await expect(loadReplayData('/data/replay.json')).rejects.toThrow(/replay\.json.*404/);
  });

  it('returns the parsed replay data', async () => {
    stubFetch({ ok: true, status: 200, json: async () => ({ totalDays: 3 }) });
    await expect(loadReplayData('/data/replay.json')).resolves.toEqual({ totalDays: 3 });
  });
});
