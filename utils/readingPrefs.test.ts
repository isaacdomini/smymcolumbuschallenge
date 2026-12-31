import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FONT_SIZE_STEP,
  MAX_FONT_SIZE_STEP,
  MIN_FONT_SIZE_STEP,
  READING_FONT_STEPS,
  getFontSizeStepInfo,
  parseFontSizeStep,
} from './readingFontSize.ts';
import { getOppositeTheme, parseThemePreference, resolveTheme } from './theme.ts';

describe('reading font size preferences', () => {
  it('provides 5 strictly increasing font sizes', () => {
    assert.equal(READING_FONT_STEPS.length, 5);
    const enSizes = READING_FONT_STEPS.map(s => parseFloat(s.enSize));
    const mlSizes = READING_FONT_STEPS.map(s => parseFloat(s.mlSize));
    for (let i = 1; i < enSizes.length; i++) {
      assert.ok(enSizes[i] > enSizes[i - 1], `EN step ${i} should exceed step ${i - 1}`);
      assert.ok(mlSizes[i] > mlSizes[i - 1], `ML step ${i} should exceed step ${i - 1}`);
    }
  });

  it('clamps and defaults invalid font size steps safely', () => {
    assert.equal(parseFontSizeStep(-2), MIN_FONT_SIZE_STEP);
    assert.equal(parseFontSizeStep(99), MAX_FONT_SIZE_STEP);
    assert.equal(parseFontSizeStep('3'), 3);
    assert.equal(parseFontSizeStep('abc'), DEFAULT_FONT_SIZE_STEP);
    assert.equal(parseFontSizeStep(2.5), DEFAULT_FONT_SIZE_STEP);
    assert.equal(getFontSizeStepInfo(99).step, MAX_FONT_SIZE_STEP);
  });
});

describe('theme preferences', () => {
  it('parses valid theme values and defaults to dark', () => {
    assert.equal(parseThemePreference('light'), 'light');
    assert.equal(parseThemePreference('dark'), 'dark');
    assert.equal(parseThemePreference('system'), 'system');
    assert.equal(parseThemePreference('sepia'), 'dark');
    assert.equal(parseThemePreference(null), 'dark');
  });

  it('resolves system theme against prefers-color-scheme', () => {
    assert.equal(resolveTheme('light', true), 'light');
    assert.equal(resolveTheme('dark', false), 'dark');
    assert.equal(resolveTheme('system', true), 'dark');
    assert.equal(resolveTheme('system', false), 'light');
  });

  it('toggles to the opposite of the resolved theme, including from system', () => {
    assert.equal(getOppositeTheme(resolveTheme('light', true)), 'dark');
    assert.equal(getOppositeTheme(resolveTheme('dark', false)), 'light');
    assert.equal(getOppositeTheme(resolveTheme('system', true)), 'light');
    assert.equal(getOppositeTheme(resolveTheme('system', false)), 'dark');
  });
});
