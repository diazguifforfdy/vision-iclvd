import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { clampTeleprompterFontScale } from '../src/store.js';
import { isFuzzyWordMatch } from '../src/modules/asistente/autoFollowEngine.js';
import { extractSearchHighlightTerms } from '../src/modules/mensajes/MensajesView.jsx';
import { buildMonthGrid, formatLocalDateISO } from '../src/utils/serviceCalendar.js';

describe('v1.0.3', () => {
  it('versión coherente', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    const v = JSON.parse(fs.readFileSync('docs/version.json', 'utf8'));
    expect(v.version).toBe(pkg.version);
    expect(v.downloads.win).toContain(`v${pkg.version}/Vision-ICLVD-Setup-${pkg.version}.exe`);
  });
  it('fontScale acotado', () => {
    expect(clampTeleprompterFontScale(9)).toBe(1.65);
    expect(clampTeleprompterFontScale(0.1)).toBe(0.75);
  });
  it('coincidencia difusa', () => {
    expect(isFuzzyWordMatch('maravilloso', 'maravillosa')).toBe(true);
    expect(isFuzzyWordMatch('maravilloso', 'glorioso')).toBe(false);
  });
  it('términos de búsqueda y calendario', () => {
    expect(extractSearchHighlightTerms('fe y esperanza').length).toBeGreaterThan(0);
    expect((Array.isArray(buildMonthGrid(2026, 11)) ? buildMonthGrid(2026, 11) : buildMonthGrid(2026, 11).cells).length % 7).toBe(0);
    expect(formatLocalDateISO(new Date(2026, 11, 19))).toBe('2026-12-19');
  });
  it('sin modoBilingue huérfano', () => {
    expect(fs.readFileSync('src/modules/asistente/LiveAudioAssistant.jsx', 'utf8')).not.toMatch(/modoBilingue/);
  });
});
