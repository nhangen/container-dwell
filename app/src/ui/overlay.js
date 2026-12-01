import { placeTerminalTags, HARBOR_FALLBACK_POS } from './tags.js';

const FULL_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_DAYS = ['SU', 'M', 'T', 'W', 'TH', 'F', 'S'];

function formatFullDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS[dt.getUTCDay()]}, ${FULL_MONTHS[m - 1]} ${d}, ${y}`;
}

function formatWeekTick(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${SHORT_DAYS[dt.getUTCDay()]} ${d}`;
}

export function nearestDayIndex(days, iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return -1;
  let best = 0;
  days.forEach((d, i) => {
    if (Math.abs(Date.parse(d.targetDate) - t) < Math.abs(Date.parse(days[best].targetDate) - t)) best = i;
  });
  return best;
}

const WARN_AMBER = '#f2b35b';

const SPEED_DEFS = [
  { v: 0, label: 'Pause', text: 'PAUSE', desc: 'Paused' },
  { v: 1, label: 'One day per second', text: '1X', desc: '1 day per second' },
  { v: 3, label: 'Three days per second', text: '3X', desc: '3 days per second' },
  { v: 10, label: 'Ten days per second', text: '10X', desc: '10 days per second' },
];

const VIEW_DEFS = [
  { id: 'harbor', text: 'HARBOR', key: '1' },
  { id: 'quay', text: 'QUAY', key: '2' },
];

function segStyle(full, isGoal, color) {
  let st = 'flex: 1; box-sizing: border-box; ';
  if (full) st += `background: ${color}; border: 1px solid ${color};`;
  else if (isGoal) st += 'border: 1px dashed #ff7a1a;';
  else st += 'border: 1px solid rgba(220,232,245,0.34);';
  if (full && isGoal) st += 'outline: 1px dashed #ff7a1a; outline-offset: 1px;';
  return st;
}

function renderSegs(n, maxV, color, goal) {
  let html = '';
  for (let s = 0; s < maxV; s++) {
    html += `<span style="${segStyle(s < n, s === goal - 1, color)}"></span>`;
  }
  return html;
}

const renderedHtml = new WeakMap();

function setHtml(el, html) {
  if (renderedHtml.get(el) === html) return;
  el.innerHTML = html;
  renderedHtml.set(el, html);
}

// Buttons are reused rather than re-created so a click whose press spans a replay tick,
// and keyboard focus, survive the update.
function syncButtons(container, specs) {
  while (container.children.length > specs.length) container.lastElementChild.remove();
  while (container.children.length < specs.length) {
    const btn = container.ownerDocument.createElement('button');
    btn.type = 'button';
    container.appendChild(btn);
  }
  specs.forEach((spec, i) => {
    const btn = container.children[i];
    for (const [name, value] of Object.entries(spec.attrs)) btn.setAttribute(name, String(value));
    btn.setAttribute('style', spec.style);
    btn.disabled = Boolean(spec.disabled);
    setHtml(btn, spec.html);
  });
}

function onButtonClick(container, attr, handler) {
  container.addEventListener('click', (e) => {
    const btn = e.target.closest(`button[${attr}]`);
    if (!btn || btn.disabled || !container.contains(btn)) return;
    const value = btn.getAttribute(attr);
    if (value !== '') handler(value);
  });
}

export function createOverlay(rootEl, { replayData, onSelectModel, onSelectSpeed, onSelectView, onSelectDay, onRetryScene }) {
  const uiLayer = document.createElement('div');
  uiLayer.className = 'ui-layer';
  rootEl.appendChild(uiLayer);

  uiLayer.innerHTML = `
    <div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: 0; height: 220px; background: linear-gradient(rgba(2,4,7,0.72), rgba(2,4,7,0)); pointer-events: none;"></div>
    <div aria-hidden="true" style="position: absolute; left: 0; right: 0; bottom: 30px; height: 200px; background: linear-gradient(rgba(5,7,10,0), rgba(5,7,10,0.9) 65%); pointer-events: none;"></div>
    <div id="surge-vignette" aria-hidden="true" style="position: absolute; left: 0; top: 0; right: 0; bottom: 30px; box-shadow: inset 0 0 110px rgba(242,179,91,0.14); pointer-events: none; display: none;"></div>

    <div id="tags-layer" style="position: absolute; inset: 0; pointer-events: none;"></div>

    <div style="position: absolute; left: 16px; top: 16px; width: 286px; display: flex; flex-direction: column; gap: 8px;">
      <div style="padding: 8px 14px 9px; border: 1px solid rgba(220,232,245,0.16); backdrop-filter: blur(10px); background: linear-gradient(#ff7a1a, #ff7a1a) left top / 22px 2px no-repeat, linear-gradient(#ff7a1a, #ff7a1a) left top / 2px 22px no-repeat, rgba(6,9,13,0.72);">
        <div style="display: flex; align-items: baseline; justify-content: space-between;">
          <div style="font: 700 21px/1.05 'Saira Condensed', sans-serif; letter-spacing: 0.2em;">BERTH <span style="color: #ff7a1a;">WATCH</span></div>
          <span id="day-counter" style="font: 600 11.5px 'Saira Condensed', sans-serif; letter-spacing: 0.12em; color: #29d9ff;"></span>
        </div>
        <div id="date-subtitle" style="font: 500 13.5px/1.2 'Saira Condensed', sans-serif; letter-spacing: 0.04em; color: #9aa8b5;"></div>
      </div>

      <div style="padding: 8px 10px 9px; border: 1px solid rgba(220,232,245,0.16); backdrop-filter: blur(10px); background: rgba(6,9,13,0.72);">
        <div style="display: flex; justify-content: space-between; font: 700 12px 'Saira Condensed', sans-serif; letter-spacing: 0.16em; color: #9aa8b5;">
          <span><span style="color: #ff7a1a;">//</span> FORECASTS</span>
          <span style="letter-spacing: 0.06em;">ACTUAL <b id="left-actual" style="color: #ff7a1a;"></b></span>
        </div>
        <div id="models-list" style="display: flex; flex-direction: column; gap: 3px; margin-top: 5px;"></div>
        <div id="models-note" style="margin-top: 5px; font-size: 11.5px; color: #9aa8b5;"></div>
      </div>
    </div>

    <div style="position: absolute; left: 0; right: 0; top: 16px; margin: 0 auto; width: 460px; display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none;">
      <div id="surge-banner" style="align-self: stretch; text-align: center; padding: 4px 34px 6px; background: linear-gradient(90deg, rgba(58,40,14,0), rgba(58,40,14,0.82) 14%, rgba(58,40,14,0.82) 86%, rgba(58,40,14,0)); border-top: 1px solid rgba(242,179,91,0.6); border-bottom: 1px solid rgba(242,179,91,0.6); display: none;">
        <div style="font: 700 22px/1.1 'Saira Condensed', sans-serif; letter-spacing: 0.14em; color: #f2b35b;">SURGE DAY</div>
        <div id="surge-sub" style="font-size: 13px; color: #f3e3c8;"></div>
      </div>
      <button type="button" id="retry-3d-btn" aria-label="Try the interactive 3D harbor again" style="display: none; pointer-events: auto; cursor: pointer; padding: 5px 18px; font: 600 13px 'Saira Condensed', sans-serif; letter-spacing: 0.1em; color: #0a0400; background: #29d9ff; border: 1px solid #29d9ff; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%);">RETURN TO 3D</button>
      <div style="display: flex; gap: 12px; font: 600 12px 'Saira Condensed', sans-serif; letter-spacing: 0.08em; text-shadow: 0 1px 6px #000;">
        <span style="display: flex; align-items: center; gap: 5px;"><span style="width: 10px; height: 10px; background: #29d9ff;"></span>EXPECTED BY <span id="legend-model"></span></span>
        <span style="display: flex; align-items: center; gap: 5px;"><span style="width: 10px; height: 10px; background: #f2b35b;"></span>UNEXPECTED</span>
        <span style="display: flex; align-items: center; gap: 5px;"><span style="width: 10px; height: 10px; border: 1px dashed #bcc7d1; box-sizing: border-box;"></span>EMPTY BERTH</span>
      </div>
    </div>

    <div style="position: absolute; right: 16px; top: 16px; width: 262px; display: flex; flex-direction: column; gap: 8px;">
      <div id="berth-card" style="padding: 8px 12px 10px; border: 1px solid rgba(220,232,245,0.16); backdrop-filter: blur(10px); background: rgba(6,9,13,0.72);">
        <div style="display: flex; align-items: center; gap: 12px;">
          <div id="berth-actual-num" style="font: 300 52px/0.9 'Saira Condensed', sans-serif;"></div>
          <div style="flex: 1; min-width: 0;">
            <div style="font: 700 14px 'Saira Condensed', sans-serif; letter-spacing: 0.18em;">SHIPS AT BERTH</div>
            <div id="berth-segs" style="display: flex; gap: 2px; height: 9px; margin-top: 4px; transform: skewX(-18deg);"></div>
            <div id="berth-sub" style="margin-top: 3px; font-size: 11.5px; color: #9aa8b5;"></div>
          </div>
        </div>
        <div style="display: flex; justify-content: space-between; margin-top: 7px; font-size: 11.5px; color: #9aa8b5;">
          <span><b id="stat-offshore" style="font: 500 16px 'Saira Condensed', sans-serif; color: #f5f8fb;"></b> offshore</span>
          <span><b id="stat-dwell" style="font: 500 16px 'Saira Condensed', sans-serif; color: #f5f8fb;"></b> days at berth</span>
          <span><b id="stat-roll20" style="font: 500 16px 'Saira Condensed', sans-serif; color: #f5f8fb;"></b> 20-day avg</span>
        </div>
      </div>

      <div style="padding: 8px 12px 9px; border: 1px solid rgba(220,232,245,0.16); backdrop-filter: blur(10px); background: rgba(6,9,13,0.72);">
        <div style="display: flex; align-items: center; justify-content: space-between;">
          <div style="font: 700 12px 'Saira Condensed', sans-serif; letter-spacing: 0.16em; color: #9aa8b5;"><span style="color: #ff7a1a;">//</span> 95% RANGE · SARIMAX</div>
          <span id="sarimax-badge" style="padding: 0 6px; font: 600 11px 'Saira Condensed', sans-serif; letter-spacing: 0.12em;"></span>
        </div>
        <div style="position: relative; height: 18px; margin-top: 6px;">
          <div style="position: absolute; left: 0; right: 0; top: 7px; height: 4px; background: rgba(220,232,245,0.16);"></div>
          <div id="sarimax-band" style="position: absolute; top: 3px; height: 12px; background: rgba(41,217,255,0.22); border: 1px solid #29d9ff; box-sizing: border-box;"></div>
          <div id="sarimax-marker" style="position: absolute; top: 0; width: 3px; height: 18px; margin-left: -1px;"></div>
        </div>
        <div style="display: flex; justify-content: space-between; font: 600 11px 'Saira Condensed', sans-serif; color: #9aa8b5;">
          <span>0</span><span id="sarimax-range-text"></span><span>18</span>
        </div>
        <div id="sarimax-coverage" style="margin-top: 3px; font-size: 11.5px; color: #c3ced8;"></div>
      </div>
    </div>

    <div style="position: absolute; left: 16px; right: 16px; bottom: 38px; display: grid; grid-template-columns: 330px minmax(0, 1fr) 290px; gap: 12px; align-items: stretch;">
      <div style="padding: 8px 12px; display: flex; flex-direction: column; justify-content: center; gap: 8px; border: 1px solid rgba(220,232,245,0.16); backdrop-filter: blur(10px); background: linear-gradient(#ff7a1a, #ff7a1a) left top / 22px 2px no-repeat, linear-gradient(#ff7a1a, #ff7a1a) left top / 2px 22px no-repeat, rgba(6,9,13,0.72);">
        <div style="display: flex; gap: 6px;">
          <button type="button" id="restart-btn" aria-label="Restart from the first day" title="Restart from the first day">&#x23EE;</button>
          <div id="speed-btns" style="flex: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;"></div>
        </div>
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
          <label style="display: flex; align-items: center; gap: 6px; font: 600 12px 'Saira Condensed', sans-serif; letter-spacing: 0.12em; color: #9aa8b5;">GO TO
            <input type="date" id="date-picker" aria-label="Go to date" style="color-scheme: dark; padding: 2px 4px; font: 500 15px 'Saira Condensed', sans-serif; letter-spacing: 0.04em; color: #f5f8fb; background: rgba(220,232,245,0.05); border: 1px solid rgba(220,232,245,0.16);">
          </label>
          <div id="speed-desc" style="font-size: 12px; color: #9aa8b5;"></div>
        </div>
      </div>

      <div style="padding: 8px 14px 10px; border: 1px solid rgba(220,232,245,0.16); backdrop-filter: blur(10px); background: rgba(6,9,13,0.72);">
        <div style="display: flex; justify-content: space-between; font: 700 12px 'Saira Condensed', sans-serif; letter-spacing: 0.16em; color: #9aa8b5;">
          <span><span style="color: #ff7a1a;">//</span> LAST TWO WEEKS</span>
          <span style="display: flex; gap: 14px; letter-spacing: 0.08em;">
            <span style="display: flex; align-items: center; gap: 5px;"><span style="width: 8px; height: 12px; background: rgba(220,232,245,0.5);"></span>SHIPS DOCKED</span>
            <span style="display: flex; align-items: center; gap: 5px;"><span style="width: 12px; height: 2px; background: #29d9ff;"></span><span id="week-model"></span> FORECAST</span>
          </span>
        </div>
        <div id="week-grid" style="display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 4px; margin-top: 6px;"></div>
      </div>

      <div style="position: relative; display: flex;">
        <div id="camera-hint" style="position: absolute; right: 0; bottom: calc(100% + 6px); white-space: nowrap; pointer-events: none; font: 500 12px/1 'Saira Condensed', sans-serif; letter-spacing: 0.08em; color: #bcc7d1; text-shadow: 0 1px 4px #000;">DRAG ORBIT · RIGHT/SHIFT-DRAG PAN · SCROLL ZOOM</div>
        <div id="view-btns" style="flex: 1; padding: 7px 10px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; border: 1px solid rgba(220,232,245,0.16); backdrop-filter: blur(10px); background: linear-gradient(#f5f8fb, #f5f8fb) right bottom / 14px 1px no-repeat, linear-gradient(#f5f8fb, #f5f8fb) right bottom / 1px 14px no-repeat, rgba(6,9,13,0.72);"></div>
      </div>
    </div>

    <div style="position: absolute; left: 0; right: 0; bottom: 0; min-height: 30px; padding: 3px 14px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 18px; background: #000000; border-top: 1px solid rgba(220,232,245,0.16); font-size: 12px; line-height: 1.25; color: #bcc7d1;">
      <span><span style="color: #29d9ff;">Recorded:</span> ship counts, departures, forecasts, and ranges from the 2026 walk-forward test. <a href="https://github.com/nhangen/container-dwell" target="_blank" rel="noreferrer" style="color: #29d9ff; text-decoration: none;">github.com/nhangen/container-dwell</a></span>
      <span><span style="color: #ff7a1a;">Illustration:</span> harbor layout simplified from the public port map; ship, crane, and truck motion is a looping time-lapse; which terminal each ship uses and which ships count as unexpected are assigned deterministically per day. Containers: <a href="https://sketchfab.com/3d-models/container-pack-0d416a9bcfc14978aa50e80281dfe9a5" target="_blank" rel="noreferrer" style="color: #bcc7d1;">"Container Pack" by drcrazzie</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" style="color: #bcc7d1;">CC BY 4.0</a>, resized. Ships and cranes: "SCS Aberfan" by martyn169, "SY Carola" by ScottishMaritimeMuseum, "Hero prop - Harbour Crane" by assetfactory, and a ship deck crane, from Sketchfab, sliced into parts.</span>
    </div>
  `;

  const el = {
    surgeVignette: uiLayer.querySelector('#surge-vignette'),
    tagsLayer: uiLayer.querySelector('#tags-layer'),
    dayCounter: uiLayer.querySelector('#day-counter'),
    dateSubtitle: uiLayer.querySelector('#date-subtitle'),
    leftActual: uiLayer.querySelector('#left-actual'),
    modelsList: uiLayer.querySelector('#models-list'),
    modelsNote: uiLayer.querySelector('#models-note'),
    surgeBanner: uiLayer.querySelector('#surge-banner'),
    surgeSub: uiLayer.querySelector('#surge-sub'),
    legendModel: uiLayer.querySelector('#legend-model'),
    berthCard: uiLayer.querySelector('#berth-card'),
    berthActualNum: uiLayer.querySelector('#berth-actual-num'),
    berthSegs: uiLayer.querySelector('#berth-segs'),
    berthSub: uiLayer.querySelector('#berth-sub'),
    statOffshore: uiLayer.querySelector('#stat-offshore'),
    statDwell: uiLayer.querySelector('#stat-dwell'),
    statRoll20: uiLayer.querySelector('#stat-roll20'),
    sarimaxBadge: uiLayer.querySelector('#sarimax-badge'),
    sarimaxBand: uiLayer.querySelector('#sarimax-band'),
    sarimaxMarker: uiLayer.querySelector('#sarimax-marker'),
    sarimaxRangeText: uiLayer.querySelector('#sarimax-range-text'),
    sarimaxCoverage: uiLayer.querySelector('#sarimax-coverage'),
    speedBtns: uiLayer.querySelector('#speed-btns'),
    datePicker: uiLayer.querySelector('#date-picker'),
    restartBtn: uiLayer.querySelector('#restart-btn'),
    speedDesc: uiLayer.querySelector('#speed-desc'),
    weekModel: uiLayer.querySelector('#week-model'),
    weekGrid: uiLayer.querySelector('#week-grid'),
    viewBtns: uiLayer.querySelector('#view-btns'),
  };

  const keyBase =
    'min-height: 44px; padding: 0 10px; display: flex; align-items: center; justify-content: center; gap: 7px; cursor: pointer; font: 600 14px Saira Condensed, sans-serif; letter-spacing: 0.07em; white-space: nowrap;';
  const btnOn =
    'background: #ff7a1a; border: 1px solid #ff7a1a; color: #0a0400; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%);';
  const btnOff = 'background: rgba(220,232,245,0.05); border: 1px solid rgba(220,232,245,0.16); color: #f5f8fb;';
  el.restartBtn.setAttribute('style', `${keyBase} min-width: 44px; ${btnOff}`);

  let shownDate = '';

  function updatePanels(state) {
    const day = replayData.days[state.dayIndex];
    const maxV = replayData.maxBerths;
    const selModel = replayData.models.find((m) => m.id === state.selectedModel) || replayData.models[0];
    const actual = day.actual;

    const preds = replayData.models.map((m) => day.preds[m.id]);
    const maxPred = Math.max(...preds);
    const isSurge = actual > maxPred;

    el.dayCounter.textContent = `DAY ${day.index + 1} / ${replayData.totalDays}`;
    el.dateSubtitle.textContent = `Port of Los Angeles · ${formatFullDate(day.targetDate)}`;
    el.leftActual.textContent = String(actual);
    el.modelsNote.textContent = `Ships each model expected today. Pick one to see its misses. Avg miss ${selModel.mae.toFixed(2)} ships a day.`;

    syncButtons(
      el.modelsList,
      replayData.models.map((m) => {
        const pred = day.preds[m.id];
        const a = m.id === selModel.id;
        const diff = pred - actual;
        const err = diff < 0 ? `${(-diff).toFixed(1)} short` : `${diff.toFixed(1)} over`;
        const errColor = diff < 0 ? WARN_AMBER : '#9aa8b5';
        const cardStyle = `display: block; width: 100%; padding: 4px 8px 5px; cursor: pointer; text-align: left; color: #f5f8fb; ${
          a ? 'background: rgba(41,217,255,0.1); border: 1px solid #29d9ff;' : 'background: rgba(220,232,245,0.04); border: 1px solid rgba(220,232,245,0.12);'
        }`;
        const barWrap = a ? 'display: flex; gap: 2px; height: 6px; margin-top: 4px; transform: skewX(-18deg);' : 'display: none;';
        return {
          attrs: { 'data-model': m.id, 'aria-pressed': a, title: m.role },
          style: cardStyle,
          html: `
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="flex: 1; min-width: 0; font: 600 14px/1.1 'Saira Condensed', sans-serif; letter-spacing: 0.05em;">${m.id}</span>
              <span style="font: 600 12px 'Saira Condensed', sans-serif; color: ${errColor};">${err}</span>
              <span style="width: 40px; text-align: right; font: 500 19px/1 'Saira Condensed', sans-serif; color: #29d9ff;">${pred.toFixed(1)}</span>
            </div>
            <div style="${barWrap}">${renderSegs(Math.round(pred), maxV, '#29d9ff', actual)}</div>
          `,
        };
      }),
    );

    el.surgeVignette.style.display = isSurge ? 'block' : 'none';
    el.surgeBanner.style.display = isSurge ? 'block' : 'none';
    uiLayer.querySelector('#retry-3d-btn').style.display = state.useFallbackVideo ? 'block' : 'none';
    if (isSurge) {
      const rounds = preds.map((p) => Math.round(p));
      const minR = Math.min(...rounds);
      const maxR = Math.max(...rounds);
      const rangeStr = minR === maxR ? `${minR}` : maxR - minR === 1 ? `${minR} or ${maxR}` : `${minR} to ${maxR}`;
      el.surgeSub.textContent = `${actual} ships docked, but every model expected ${rangeStr}.`;
    }
    el.legendModel.textContent = selModel.id;

    const accent = isSurge ? WARN_AMBER : '#29d9ff';
    el.berthCard.style.borderColor = isSurge ? 'rgba(242,179,91,0.5)' : 'rgba(220,232,245,0.16)';
    el.berthCard.style.background = isSurge
      ? `linear-gradient(${WARN_AMBER}, ${WARN_AMBER}) left top / 22px 2px no-repeat, linear-gradient(${WARN_AMBER}, ${WARN_AMBER}) left top / 2px 22px no-repeat, rgba(6,9,13,0.72)`
      : 'linear-gradient(#29d9ff, #29d9ff) left top / 22px 2px no-repeat, linear-gradient(#29d9ff, #29d9ff) left top / 2px 22px no-repeat, rgba(6,9,13,0.72)';
    el.berthActualNum.textContent = String(actual);
    el.berthActualNum.style.color = accent;
    el.berthActualNum.style.textShadow = isSurge ? '0 0 12px rgba(242,179,91,0.35)' : '0 0 14px rgba(41,217,255,0.45)';
    el.berthSegs.innerHTML = renderSegs(actual, maxV, accent, 0);
    el.berthSub.textContent = `${actual} of ${maxV} berths · ${day.departed} left today`;
    el.statOffshore.textContent = String(day.offshore);
    el.statDwell.textContent = day.avgDaysAtBerth.toFixed(1);
    el.statRoll20.textContent = day.roll20 === null ? '—' : day.roll20.toFixed(1);

    const lo = Math.max(0, day.sarimaxLo95);
    const hi = Math.min(maxV, day.sarimaxHi95);
    const inRange = actual >= day.sarimaxLo95 && actual <= day.sarimaxHi95;
    el.sarimaxBadge.textContent = inRange ? 'IN RANGE' : 'MISSED';
    el.sarimaxBadge.style.border = `1px solid ${inRange ? '#29d9ff' : WARN_AMBER}`;
    el.sarimaxBadge.style.color = inRange ? '#29d9ff' : WARN_AMBER;
    el.sarimaxBand.style.left = `${(lo / maxV) * 100}%`;
    el.sarimaxBand.style.width = `${Math.max(0, ((hi - lo) / maxV) * 100)}%`;
    el.sarimaxMarker.style.left = `${(actual / maxV) * 100}%`;
    el.sarimaxMarker.style.background = inRange ? '#29d9ff' : WARN_AMBER;
    el.sarimaxMarker.style.boxShadow = inRange ? '0 0 10px #29d9ff' : '0 0 6px rgba(242,179,91,0.5)';
    el.sarimaxRangeText.textContent = `${day.sarimaxLo95.toFixed(1)} to ${day.sarimaxHi95.toFixed(1)}`;
    el.sarimaxCoverage.innerHTML = `Held on <b style="color: #f5f8fb;">${Math.round(replayData.sarimaxCoverage * 100)}%</b> of days, short of its 95% goal.`;

    const curSp = SPEED_DEFS.find((s) => s.v === state.speed) || SPEED_DEFS[1];
    shownDate = day.targetDate;
    if (document.activeElement !== el.datePicker) el.datePicker.value = shownDate;
    el.speedDesc.textContent = curSp.desc;
    syncButtons(
      el.speedBtns,
      SPEED_DEFS.map((s) => {
        const a = state.speed === s.v;
        return {
          attrs: { 'data-speed': s.v, 'aria-label': s.label, 'aria-pressed': a },
          style: `${keyBase} min-width: 0; ${a ? btnOn : btnOff}`,
          html: s.text,
        };
      }),
    );

    el.weekModel.textContent = selModel.id;
    const startIdx = Math.max(0, state.dayIndex - 9);
    const slice = replayData.days.slice(startIdx, state.dayIndex + 1);
    const padCount = 10 - slice.length;
    const padSlot = {
      attrs: { 'data-day': '', title: '', 'aria-hidden': 'true' },
      style: 'background: none; border: none; padding: 0; cursor: default; display: flex; flex-direction: column; gap: 3px; color: inherit;',
      disabled: true,
      html: '<div style="position: relative; height: 58px;"></div><div style="text-align: center; font: 600 11.5px Saira Condensed, sans-serif; color: #556;">—</div>',
    };
    const daySlots = slice.map((d, idx) => {
      const today = idx === slice.length - 1;
      const f = d.preds[selModel.id];
      const barBg = today ? (isSurge ? WARN_AMBER : '#29d9ff') : 'rgba(220,232,245,0.42)';
      const barShadow = today ? (isSurge ? 'box-shadow: 0 0 6px rgba(242,179,91,0.35);' : 'box-shadow: 0 0 8px rgba(41,217,255,0.45);') : '';
      const labelColor = today ? (isSurge ? WARN_AMBER : '#29d9ff') : '#9aa8b5';
      return {
        attrs: {
          'data-day': d.index,
          title: `${formatFullDate(d.targetDate)}: ${d.actual} actual, ${f.toFixed(1)} forecast`,
          'aria-hidden': 'false',
        },
        style: 'background: none; border: none; padding: 0; cursor: pointer; display: flex; flex-direction: column; gap: 3px; color: inherit;',
        html: `
          <div style="position: relative; height: 58px; width: 100%;">
            <div style="position: absolute; left: 22%; right: 22%; bottom: 0; height: ${(d.actual / maxV) * 100}%; background: ${barBg}; ${barShadow}"></div>
            <div style="position: absolute; left: 8%; right: 8%; bottom: ${(f / maxV) * 100}%; height: 2px; background: #29d9ff; box-shadow: 0 0 6px #29d9ff;"></div>
          </div>
          <div style="text-align: center; font: 600 11.5px Saira Condensed, sans-serif; letter-spacing: 0.08em; color: ${labelColor};">${formatWeekTick(d.targetDate)}</div>
        `,
      };
    });
    syncButtons(el.weekGrid, [...Array(padCount).fill(padSlot), ...daySlots]);

    syncButtons(
      el.viewBtns,
      VIEW_DEFS.map((v) => {
        const a = state.view === v.id;
        return {
          attrs: { 'data-view': v.id, 'aria-pressed': a },
          style: `${keyBase} ${a ? btnOn : btnOff}`,
          html: `<span style="font: 700 11px 'Saira Condensed', sans-serif; border: 1px solid currentColor; padding: 0 4px; opacity: 0.72;">${v.key}</span>${v.text}`,
        };
      }),
    );
  }

  function updateTags({ view, berthPositions, rank, expected }) {
    if (view === 'quay') {
      setHtml(el.tagsLayer, '');
      return;
    }
    const positions = berthPositions || HARBOR_FALLBACK_POS;
    const tags = placeTerminalTags({ berthPositions: positions, rank, expected });
    const tagsHtml = tags
      .map((t) => {
        const pipsHtml = t.pips
          .map((p) => {
            const st = !p.isDocked
              ? 'border: 1px dashed rgba(220,232,245,0.6);'
              : p.isMiss
                ? `background: ${WARN_AMBER};`
                : 'background: #29d9ff;';
            return `<span title="${p.title}" style="width: 14px; height: 10px; box-sizing: border-box; pointer-events: auto; ${st}"></span>`;
          })
          .join('');
        const countStr = t.miss ? `${t.miss} UNEXPECTED` : `${t.docked}/${t.n}`;
        const countColor = t.miss ? WARN_AMBER : '#9aa8b5';
        const borderCol = t.miss ? WARN_AMBER : '#29d9ff';
        const stemColor = t.miss ? 'rgba(242,179,91,0.7)' : 'rgba(41,217,255,0.7)';
        const stemMargin = Math.round(2 * (t.ax - (t.x + t.w / 2)));
        return `
          <div style="position: absolute; left: ${t.x}px; top: ${t.up ? t.y : t.ay}px; width: ${t.w}px; display: flex; flex-direction: ${t.up ? 'column' : 'column-reverse'}; align-items: center;">
            <div style="box-sizing: border-box; width: 100%; padding: 5px 8px 6px; background: rgba(5,7,10,0.78); border-left: 2px solid ${borderCol}; color: #e4f2ff;">
              <div style="display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font: 700 13px/1.1 'Saira Condensed', sans-serif; letter-spacing: 0.1em; white-space: nowrap;">${t.name}<span style="font-size: 11.5px; letter-spacing: 0.06em; color: ${countColor};">${countStr}</span></div>
              <div style="display: flex; gap: 3px; margin-top: 4px;">${pipsHtml}</div>
            </div>
            <div aria-hidden="true" style="width: 1px; height: ${t.stem}px; margin-left: ${stemMargin}px; background: ${stemColor};"></div>
          </div>
        `;
      })
      .join('');
    setHtml(el.tagsLayer, tagsHtml);
  }

  onButtonClick(el.modelsList, 'data-model', onSelectModel);
  onButtonClick(el.speedBtns, 'data-speed', (v) => onSelectSpeed(Number(v)));
  onButtonClick(el.weekGrid, 'data-day', (v) => onSelectDay(Number(v)));
  onButtonClick(el.viewBtns, 'data-view', onSelectView);
  el.restartBtn.addEventListener('click', () => onSelectDay(0));
  uiLayer.querySelector('#retry-3d-btn').addEventListener('click', () => onRetryScene());
  el.datePicker.min = replayData.days[0].targetDate;
  el.datePicker.max = replayData.days[replayData.days.length - 1].targetDate;
  // Keeps typed digits and arrows out of the view shortcuts and the camera's arrow-key panning.
  el.datePicker.addEventListener('keydown', (e) => e.stopPropagation());
  el.datePicker.addEventListener('change', () => {
    const picked = el.datePicker.value;
    // Chrome fires change while a year is half typed (0002, 0020, 0202); wait for all four digits.
    if (!picked || Number(picked.slice(0, 4)) < 1000) return;
    const idx = nearestDayIndex(replayData.days, picked);
    if (idx < 0) return;
    onSelectSpeed(0);
    onSelectDay(idx);
  });
  // Writing the snapped date back while the field has focus scrambles Chrome's segment-by-segment typing.
  el.datePicker.addEventListener('blur', () => {
    el.datePicker.value = shownDate;
  });

  return { updatePanels, updateTags };
}
