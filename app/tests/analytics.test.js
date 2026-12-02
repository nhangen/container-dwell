import { Window } from 'happy-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_DIR = resolve(APP_DIR, '..');
const html = readFileSync(resolve(APP_DIR, 'index.html'), 'utf8');
const demoUrl = 'https://container-dwell.pages.dev/demo/';
const measurementId = 'G-L0FLF1BM8N';
const windows = [];

function loadAnalytics(url) {
  const window = new Window({
    url,
    settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true },
  });
  windows.push(window);
  const { document, URL, Element, HTMLAnchorElement } = window;
  document.write(html);
  const addListener = vi.spyOn(document, 'addEventListener');
  for (const script of document.querySelectorAll('script:not([src])')) {
    runInNewContext(script.textContent, { window, document, URL, Element, HTMLAnchorElement });
  }
  return { window, addListener };
}

function click(window, selector, type = 'click', button = 0) {
  const target = window.document.querySelector(selector);
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, button });
  event.preventDefault();
  target.dispatchEvent(event);
}

const commands = (window) => (window.dataLayer ?? []).map((args) => Array.from(args));

afterEach(async () => {
  await Promise.all(windows.splice(0).map((window) => window.happyDOM.close()));
});

describe('demo analytics', () => {
  it.each([
    'http://localhost:5173/demo/',
    'https://branch.container-dwell.pages.dev/demo/',
    'https://container-dwell.pages.dev/',
  ])('does not load, configure or collect on %s', (url) => {
    const { window, addListener } = loadAnalytics(url);
    window.document.body.innerHTML = '<button>Replay</button>';
    click(window, 'button');
    expect(window.document.querySelector('script[src*="googletagmanager"]')).toBeNull();
    expect(commands(window)).toEqual([]);
    expect(addListener.mock.calls.filter(([type]) => type === 'click' || type === 'auxclick')).toEqual([]);
  });

  it('loads and configures the dedicated tag on the canonical demo and sends delegated click events', () => {
    const { window } = loadAnalytics(demoUrl);
    const tags = window.document.querySelectorAll('script[src*="googletagmanager"]');
    expect(Array.from(tags, (tag) => tag.src)).toEqual(['https://www.googletagmanager.com/gtag/js?id=' + measurementId]);
    expect(commands(window).filter(([command]) => command === 'config')).toEqual([
      ['config', measurementId, { page_referrer: '' }],
    ]);

    window.document.body.innerHTML = '<footer id="credits"><a href="https://example.com/docs?token=abc#top"><span>Docs</span></a><button aria-label="Return to 3D">Retry</button></footer>';
    click(window, 'a span');
    click(window, 'a span', 'auxclick', 1);
    click(window, 'button');
    click(window, 'a span', 'auxclick', 2);
    click(window, 'button', 'auxclick', 1);

    expect(commands(window).filter(([command]) => command === 'event')).toEqual([
      ['event', 'site_click', { element_type: 'link', element_label: 'Docs', section_id: 'credits', destination: 'example.com/docs' }],
      ['event', 'site_click', { element_type: 'link', element_label: 'Docs', section_id: 'credits', destination: 'example.com/docs' }],
      ['event', 'site_click', { element_type: 'button', element_label: 'Return to 3D', section_id: 'credits' }],
    ]);
  });
});

describe('demo social metadata', () => {
  it('documents only the configured ID and declares assets for /demo/', () => {
    const { window } = loadAnalytics('http://localhost:5173');
    const { document } = window;
    const readme = readFileSync(resolve(REPO_DIR, 'README.md'), 'utf8');
    expect([...new Set(readme.match(/G-[A-Z0-9]+/g))]).toEqual([measurementId]);
    expect(document.querySelector('link[rel="canonical"]').href).toBe(demoUrl);
    expect(document.querySelector('meta[property="og:image"]').content).toBe(demoUrl + 'og-image.png');
    expect(document.querySelector('meta[name="twitter:image"]').content).toBe(demoUrl + 'og-image.png');
    for (const [asset, width, height] of [['og-image.png', 1200, 630], ['apple-touch-icon.png', 180, 180]]) {
      const png = readFileSync(resolve(APP_DIR, 'public', asset));
      expect(png.readUInt32BE(16)).toBe(width);
      expect(png.readUInt32BE(20)).toBe(height);
    }
    expect(existsSync(resolve(APP_DIR, 'public/favicon.svg'))).toBe(true);
  });

  it('gives the bare-domain stub the same social card as the demo and sends people to /demo/', () => {
    const window = new Window();
    windows.push(window);
    const parse = (source) => new window.DOMParser().parseFromString(source, 'text/html');
    const demo = parse(html);
    const stub = parse(readFileSync(resolve(APP_DIR, 'root/index.html'), 'utf8'));
    const cardTags = (doc) =>
      Object.fromEntries(
        [...doc.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]')].map((meta) => [
          meta.getAttribute('property') ?? meta.getAttribute('name'),
          meta.getAttribute('content'),
        ]),
      );
    const stubCard = cardTags(stub);
    expect(stubCard).toEqual(cardTags(demo));
    expect(stubCard['og:image']).toBe(demoUrl + 'og-image.png');
    expect(stubCard['twitter:card']).toBe('summary_large_image');
    expect(stub.title).toBe(demo.title);
    expect(stub.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(demoUrl);
    expect(stub.querySelector('meta[http-equiv="refresh"]').getAttribute('content')).toBe('0;url=/demo/');
    expect(stub.querySelector('body a').getAttribute('href')).toBe('/demo/');
    expect(stub.querySelector('script')).toBeNull();
    expect(stub.querySelector('meta[name="robots"]')).toBeNull();
    const description = (doc) => doc.querySelector('meta[name="description"]').getAttribute('content');
    expect(description(stub)).toBe(description(demo));
    expect(stub.querySelector('link[rel="icon"]').getAttribute('href')).toBe('/demo/favicon.svg');
  });
});
