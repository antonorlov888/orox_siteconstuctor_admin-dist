/**
 * v0.0.74 — palette pack expansion. Pins:
 *   1. Every name in PRESET_NAMES has a matching THEME_PRESETS entry whose
 *      .preset field equals the name (so round-tripping through JSON keeps
 *      the discriminator intact).
 *   2. Every preset declares the full Theme shape: 6 colors, 2 fonts +
 *      google_import, heading_style + radius + container.
 *   3. Each colour value is a valid CSS hex (#NNN, #NNNN, #NNNNNN, #NNNNNNNN).
 *   4. getPreset() falls back to DEFAULT_THEME on unknown names.
 *
 * The new entries are spot-checked by name so a regression that drops
 * "Sunset Bronze" / etc. fails fast.
 */
import { describe, it, expect } from 'vitest';
import {
  PRESET_NAMES,
  THEME_PRESETS,
  DEFAULT_THEME,
  getPreset,
} from '@shared/theme-presets';

const HEX = /^#[0-9a-fA-F]{3,8}$/;

describe('theme-presets — full pack contract', () => {
  it('PRESET_NAMES and THEME_PRESETS have matching keys', () => {
    for (const n of PRESET_NAMES) {
      const t = THEME_PRESETS[n];
      expect(t).toBeDefined();
      expect(t.preset).toBe(n);
    }
    expect(Object.keys(THEME_PRESETS).sort()).toEqual([...PRESET_NAMES].sort());
  });

  it('each preset declares the full Theme shape', () => {
    for (const n of PRESET_NAMES) {
      const t = THEME_PRESETS[n];
      expect(typeof t.colors.primary).toBe('string');
      expect(typeof t.colors.secondary).toBe('string');
      expect(typeof t.colors.accent).toBe('string');
      expect(typeof t.colors.background).toBe('string');
      expect(typeof t.colors.surface).toBe('string');
      expect(typeof t.colors.text).toBe('string');
      expect(typeof t.fonts.heading_family).toBe('string');
      expect(typeof t.fonts.body_family).toBe('string');
      expect(typeof t.fonts.google_import).toBe('string');
      expect(['serif', 'sans', 'mixed']).toContain(t.heading_style);
      expect(['none', 'subtle', 'rounded']).toContain(t.radius);
      expect(['narrow', 'default', 'wide']).toContain(t.container);
    }
  });

  it('every colour is a valid CSS hex', () => {
    for (const n of PRESET_NAMES) {
      const c = THEME_PRESETS[n].colors;
      for (const [field, value] of Object.entries(c)) {
        if (!HEX.test(value)) {
          throw new Error(`${n}.colors.${field} = ${value} is not a CSS hex`);
        }
      }
    }
  });

  it('v0.0.74 added the six new palettes', () => {
    expect(PRESET_NAMES).toContain('Sunset Bronze');
    expect(PRESET_NAMES).toContain('Ocean Slate');
    expect(PRESET_NAMES).toContain('Forest Sage');
    expect(PRESET_NAMES).toContain('Pastel Calm');
    expect(PRESET_NAMES).toContain('High Contrast');
    expect(PRESET_NAMES).toContain('Brutalist Yellow');
    expect(PRESET_NAMES.length).toBe(11);
  });

  it('getPreset falls back to DEFAULT_THEME on unknown names', () => {
    expect(getPreset('not-a-preset')).toBe(DEFAULT_THEME);
    expect(getPreset(undefined)).toBe(DEFAULT_THEME);
    expect(getPreset('Sunset Bronze').preset).toBe('Sunset Bronze');
  });
});
