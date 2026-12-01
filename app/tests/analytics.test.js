import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(__dirname, '..');
const REPO_DIR = resolve(APP_DIR, '..');
const NEW_ID = 'G-L0FLF1BM8N';

describe('site analytics and social metadata', () => {
  it('wires only the dedicated GA4 measurement ID in index.html and README.md', () => {
    for (const file of [resolve(APP_DIR, 'index.html'), resolve(REPO_DIR, 'README.md')]) {
      const text = readFileSync(file, 'utf8');
      const ids = new Set(text.match(/G-[A-Z0-9]+/g) ?? []);
      expect([...ids]).toEqual([NEW_ID]);
    }
  });

  it('includes site_click tracker, social meta tags, and public social assets', () => {
    const html = readFileSync(resolve(APP_DIR, 'index.html'), 'utf8');
    expect(html).toContain('https://www.googletagmanager.com/gtag/js?id=G-L0FLF1BM8N');
    expect(html).toContain("window.gtag('event', 'site_click'");
    expect(html).toContain('property="og:image" content="https://container-dwell.pages.dev/demo/og-image.png"');
    expect(html).toContain('name="twitter:image" content="https://container-dwell.pages.dev/demo/og-image.png"');
    expect(html).toContain('rel="canonical" href="https://container-dwell.pages.dev/demo/"');

    expect(existsSync(resolve(APP_DIR, 'public/og-image.png'))).toBe(true);
    expect(existsSync(resolve(APP_DIR, 'public/favicon.svg'))).toBe(true);
    expect(existsSync(resolve(APP_DIR, 'public/apple-touch-icon.png'))).toBe(true);
  });
});
