import { describe, it, expect } from 'vitest';
import {
  APP_MODES,
  SERMON_PACK_FORMAT,
  buildSermonPack,
  parseSermonPack,
} from '../src/utils/appMode.js';

describe('Visión Grey (Modo Pastor) y paquetes de sermón', () => {
  it('define los dos modos válidos (cabina y grey)', () => {
    expect(APP_MODES.CABINA).toBe('cabina');
    expect(APP_MODES.GREY).toBe('grey');
  });

  it('serializa y reimporta un orden de sermón/culto (.vision-culto.json)', () => {
    const items = [
      { id: '1', tipo: 'biblia', titulo: 'Juan 3:16', texto: 'Porque de tal manera amó Dios...' },
      { id: '2', tipo: 'mensaje', titulo: 'A Donde Estamos Parados (Párr. 138)', texto: '...' },
    ];
    const pack = buildSermonPack(items, {
      titulo: 'Fe Perfecta',
      predicador: 'Pastor',
      fecha: '2026-12-29',
    });

    expect(pack.format).toBe(SERMON_PACK_FORMAT);
    expect(pack.source).toBe('Visión Grey');

    const parsed = parseSermonPack(JSON.stringify(pack));
    expect(parsed.ok).toBe(true);
    expect(parsed.titulo).toBe('Fe Perfecta');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[1].tipo).toBe('mensaje');
  });

  it('rechaza archivos inválidos o vacíos', () => {
    expect(parseSermonPack('{no json').ok).toBe(false);
    expect(parseSermonPack({}).ok).toBe(false);
    expect(parseSermonPack({ items: [] }).ok).toBe(false);
  });
});
