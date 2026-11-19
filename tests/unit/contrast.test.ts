/**
 * Accessibility: every theme, in light AND dark, must meet WCAG AA contrast (4.5:1) for
 * the text/background pairs the UI actually uses. Parses themes/themes.css directly.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('themes/themes.css', 'utf8');

type Scheme = Record<string, string>;

function parseThemes(): Record<string, { light: Scheme; dark: Scheme }> {
  const out: Record<string, { light: Scheme; dark: Scheme }> = {};
  const block = /:root\[data-theme='([a-z]+)'\]\s*\{([^}]*)\}/g;
  for (const m of css.matchAll(block)) {
    const [, name, body] = m;
    const light: Scheme = {};
    const dark: Scheme = {};
    for (const v of body!.matchAll(
      /--([a-z-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/g,
    )) {
      light[v[1]!] = v[2]!;
      dark[v[1]!] = v[3]!;
    }
    out[name!] = { light, dark };
  }
  return out;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** [foreground, background] pairs used for text in the UI. */
const PAIRS: [string, string][] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'accent-soft'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['accent', 'bg'], // links
  ['accent', 'surface'],
  ['accent-text', 'accent'], // primary buttons
  ['danger', 'surface'],
  ['danger', 'bg'],
];

const themes = parseThemes();

describe('theme contrast (WCAG AA 4.5:1)', () => {
  it('parses all four themes', () => {
    expect(Object.keys(themes).sort()).toEqual(['calm', 'dusk', 'forest', 'paper']);
  });

  for (const [name, schemes] of Object.entries(themes)) {
    for (const mode of ['light', 'dark'] as const) {
      it.each(PAIRS)(`${name}/${mode}: %s on %s`, (fg, bg) => {
        const s = schemes[mode];
        expect(s[fg], `missing --${fg}`).toBeDefined();
        expect(s[bg], `missing --${bg}`).toBeDefined();
        expect(contrast(s[fg]!, s[bg]!)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
