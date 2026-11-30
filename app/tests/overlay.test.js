// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOverlay } from '../src/ui/overlay.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const replayData = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/replay.json'), 'utf8'));

function setup() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const handlers = {
    onSelectModel: vi.fn(),
    onSelectSpeed: vi.fn(),
    onSelectView: vi.fn(),
    onSelectDay: vi.fn(),
  };
  const overlay = createOverlay(root, { replayData, ...handlers });
  const state = { dayIndex: 20, selectedModel: replayData.models[0].id, speed: 10, view: 'harbor' };
  overlay.updatePanels(state);
  return { root, overlay, state, handlers };
}

const CONTROLS = ['button[data-speed]', 'button[data-view]', 'button[data-model]', 'button[data-day]'];

describe('overlay controls across day ticks', () => {
  it('keeps the same button elements when the replay advances a day', () => {
    const { root, overlay, state } = setup();
    const before = CONTROLS.map((sel) => [...root.querySelectorAll(sel)]);
    overlay.updatePanels({ ...state, dayIndex: state.dayIndex + 1 });
    const after = CONTROLS.map((sel) => [...root.querySelectorAll(sel)]);
    after.forEach((els, i) => {
      expect(els.length).toBe(before[i].length);
      els.forEach((el, j) => expect(el).toBe(before[i][j]));
    });
  });

  it('keeps keyboard focus on a speed button across a day tick', () => {
    const { root, overlay, state } = setup();
    root.querySelector('button[data-speed="0"]').focus();
    overlay.updatePanels({ ...state, dayIndex: state.dayIndex + 1 });
    expect(document.activeElement).toBe(root.querySelector('button[data-speed="0"]'));
  });

  it('delivers a click on a button that was updated after the press began', () => {
    const { root, overlay, state, handlers } = setup();
    const pause = root.querySelector('button[data-speed="0"]');
    overlay.updatePanels({ ...state, dayIndex: state.dayIndex + 1 });
    pause.click();
    expect(handlers.onSelectSpeed).toHaveBeenCalledWith(0);
    root.querySelector('button[data-view="quay"]').click();
    expect(handlers.onSelectView).toHaveBeenCalledWith('quay');
    root.querySelector(`button[data-model="${replayData.models[1].id}"]`).click();
    expect(handlers.onSelectModel).toHaveBeenCalledWith(replayData.models[1].id);
    root.querySelector(`button[data-day="${state.dayIndex - 2}"]`).click();
    expect(handlers.onSelectDay).toHaveBeenCalledWith(state.dayIndex - 2);
  });

  it('does not fire a day click for padding slots before the first day', () => {
    const { root, overlay, state, handlers } = setup();
    overlay.updatePanels({ ...state, dayIndex: 2 });
    const slots = root.querySelectorAll('#week-grid > *');
    expect(slots.length).toBe(10);
    expect(slots[0].getAttribute('aria-hidden')).toBe('true');
    slots[0].click();
    expect(handlers.onSelectDay).not.toHaveBeenCalled();
    overlay.updatePanels({ ...state, dayIndex: 20 });
    expect(slots[0].getAttribute('aria-hidden')).toBe('false');
    expect(slots[0].disabled).toBe(false);
  });

  it('leaves the tag layer untouched when nothing about the tags changed', () => {
    const { root, overlay } = setup();
    const args = { view: 'harbor', berthPositions: null, rank: { 1: 0 }, expected: 3 };
    overlay.updateTags(args);
    const first = root.querySelector('#tags-layer').firstElementChild;
    overlay.updateTags({ ...args });
    expect(root.querySelector('#tags-layer').firstElementChild).toBe(first);
  });
});
