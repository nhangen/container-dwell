// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOverlay, nearestDayIndex } from '../src/ui/overlay.js';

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

describe('nearestDayIndex', () => {
  it('snaps a date the replay skips to the closest replay day', () => {
    expect(replayData.days[1].targetDate).toBe('2026-06-12');
    expect(replayData.days[2].targetDate).toBe('2026-06-15');
    expect(nearestDayIndex(replayData.days, '2026-06-13')).toBe(1);
    expect(nearestDayIndex(replayData.days, '2026-06-14')).toBe(2);
  });

  it('clamps dates outside the window to its first and last day', () => {
    expect(nearestDayIndex(replayData.days, '2025-01-01')).toBe(0);
    expect(nearestDayIndex(replayData.days, '2027-01-01')).toBe(replayData.days.length - 1);
  });

  it('breaks a tie between two replay days toward the earlier one', () => {
    const before = replayData.days.findIndex((d) => d.targetDate === '2026-06-18');
    expect(replayData.days[before + 1].targetDate).toBe('2026-06-22');
    expect(nearestDayIndex(replayData.days, '2026-06-20')).toBe(before);
  });

  it('rejects a cleared date', () => {
    expect(nearestDayIndex(replayData.days, '')).toBe(-1);
  });
});

describe('restart and date picker', () => {
  it('restarts from the first day', () => {
    const { root, handlers } = setup();
    root.querySelector('#restart-btn').click();
    expect(handlers.onSelectDay).toHaveBeenCalledWith(0);
    expect(handlers.onSelectSpeed).not.toHaveBeenCalled();
  });

  it('pauses and jumps to the picked date', () => {
    const { root, handlers } = setup();
    const picker = root.querySelector('#date-picker');
    expect(picker.value).toBe(replayData.days[20].targetDate);
    expect(picker.min).toBe('2026-06-11');
    expect(picker.max).toBe('2026-11-25');
    picker.value = '2026-06-15';
    picker.dispatchEvent(new Event('change'));
    expect(handlers.onSelectSpeed).toHaveBeenCalledWith(0);
    expect(handlers.onSelectDay).toHaveBeenCalledWith(2);
  });

  it('ignores a cleared picker', () => {
    const { root, handlers } = setup();
    const picker = root.querySelector('#date-picker');
    picker.value = '';
    picker.dispatchEvent(new Event('change'));
    expect(handlers.onSelectDay).not.toHaveBeenCalled();
    expect(handlers.onSelectSpeed).not.toHaveBeenCalled();
  });

  it('follows the replay date but leaves the picker alone while it has focus', () => {
    const { root, overlay, state } = setup();
    const picker = root.querySelector('#date-picker');
    overlay.updatePanels({ ...state, dayIndex: 21 });
    expect(picker.value).toBe(replayData.days[21].targetDate);
    picker.focus();
    picker.value = '2026-06-12';
    overlay.updatePanels({ ...state, dayIndex: 22 });
    expect(picker.value).toBe('2026-06-12');
  });

  it('keeps keys typed in the picker away from window shortcuts', () => {
    const { root } = setup();
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    root.querySelector('#date-picker').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    window.removeEventListener('keydown', onWindowKey);
    expect(onWindowKey).not.toHaveBeenCalled();
  });
});

describe('date picker wired to live panel updates', () => {
  function liveSetup() {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const state = { dayIndex: 20, selectedModel: replayData.models[0].id, speed: 3, view: 'harbor' };
    let overlay;
    overlay = createOverlay(root, {
      replayData,
      onSelectModel: () => {},
      onSelectView: () => {},
      onSelectSpeed: (v) => {
        state.speed = v;
        overlay.updatePanels(state);
      },
      onSelectDay: (i) => {
        state.dayIndex = i;
        overlay.updatePanels(state);
      },
    });
    overlay.updatePanels(state);
    return { root, state };
  }

  function pick(picker, value) {
    picker.focus();
    picker.value = value;
    picker.dispatchEvent(new Event('change'));
  }

  it('keeps the typed date while focused, then shows the snapped replay day on blur', () => {
    const { root, state } = liveSetup();
    const picker = root.querySelector('#date-picker');
    pick(picker, '2026-06-13');
    expect(state.dayIndex).toBe(1);
    expect(state.speed).toBe(0);
    expect(picker.value).toBe('2026-06-13');
    picker.blur();
    expect(picker.value).toBe('2026-06-12');
  });

  it('clamps a full date outside the window to its first day and shows it on blur', () => {
    const { root, state } = liveSetup();
    const picker = root.querySelector('#date-picker');
    pick(picker, '2025-01-01');
    expect(state.dayIndex).toBe(0);
    picker.blur();
    expect(picker.value).toBe('2026-06-11');
  });

  it.each(['0002-06-17', '0020-06-17', '0202-06-17'])('waits while the year is half typed (%s)', (partial) => {
    const { root, state } = liveSetup();
    const picker = root.querySelector('#date-picker');
    pick(picker, partial);
    expect(state.dayIndex).toBe(20);
    expect(state.speed).toBe(3);
    expect(picker.value).toBe(partial);
  });
});

describe('surge styling', () => {
  it('marks a surge day in amber, not alarm red', () => {
    const { root, overlay, state } = setup();
    const surgeIdx = replayData.days.findIndex((d) => d.actual > Math.max(...Object.values(d.preds)));
    overlay.updatePanels({ ...state, dayIndex: surgeIdx });
    const banner = root.querySelector('#surge-banner');
    expect(banner.style.display).toBe('block');
    expect(banner.textContent).toContain('SURGE DAY');
    const styles = [banner, root.querySelector('#surge-vignette'), root.querySelector('#berth-card'), root.querySelector('#berth-actual-num')]
      .map((e) => e.getAttribute('style'))
      .join(' ');
    expect(styles).toMatch(/242,\s*179,\s*91|#f2b35b/i);
    expect(root.querySelector('#berth-actual-num').style.color).toMatch(/#f2b35b|242,\s*179,\s*91/i);
    expect(styles).not.toMatch(/ff2e4c|255,\s*46,\s*76|255,\s*20,\s*60/i);
  });
});
