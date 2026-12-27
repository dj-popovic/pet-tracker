import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { toCss } from './css.ts';
import { dark, light, type Palette } from './index.ts';

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const textColors = [
  'text',
  'textMuted',
  'primary',
  'danger',
  'statusInside',
  'statusChecking',
  'statusOutside',
  'statusWalk',
  'statusOffline',
] as const satisfies (keyof Palette)[];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme', (_, p) => {
  test.each(textColors)('%s is readable as text', (name) => {
    expect(contrast(p[name], p.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p[name], p.background)).toBeGreaterThanOrEqual(4.5);
  });

  test('buttons, errors and control outlines have enough contrast', () => {
    expect(contrast(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.danger, p.dangerSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.controlBorder, p.surface)).toBeGreaterThanOrEqual(3);
  });
});

test('tokens.css is up to date', () => {
  expect(readFileSync(new URL('../tokens.css', import.meta.url), 'utf8')).toBe(toCss());
});
