import { describe, it, expect } from 'vitest';
import { oscarGaldonaApi } from '../src/utils/oscarGaldonaStore.js';

describe('Colección separada Oscar Galdona', () => {
  it('carga los 81 sermones limpios con fuente Oscar Galdona', async () => {
    const lista = await oscarGaldonaApi.lista();
    expect(lista.length).toBe(81);
    expect(lista.every((m) => m.fuente === 'Oscar Galdona')).toBe(true);
    expect(lista.every((m) => m.codigo.startsWith('OG-'))).toBe(true);
  });

  it('filtra por año correctamente', async () => {
    const years = await oscarGaldonaApi.getYears();
    expect(years.length).toBeGreaterThan(5);
    const firstYear = years[0];
    const filtered = await oscarGaldonaApi.lista(firstYear);
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((m) => String(m.fecha).startsWith(firstYear))).toBe(true);
  });

  it('busca por título y por contenido devolviendo snippets resaltados', async () => {
    const res = await oscarGaldonaApi.buscar('donde estamos parados');
    expect(res.length).toBeGreaterThan(0);
    const titleHit = res.find((r) => r.tipo === 'mensaje_titulo');
    expect(titleHit).toBeTruthy();
    expect(titleHit.titulo).toContain('Donde Estamos Parados');

    const parHits = await oscarGaldonaApi.buscar('lluvia');
    const parHit = parHits.find((r) => r.tipo === 'parrafo');
    expect(parHit).toBeTruthy();
    expect(parHit.snippet).toContain('[[');
  });

  it('carga el contenido completo con párrafos numerados en orden', async () => {
    const lista = await oscarGaldonaApi.lista();
    const target = lista.find((m) => m.titulo.toLowerCase().includes('donde estamos parados'));
    expect(target).toBeTruthy();
    const content = await oscarGaldonaApi.contenido(target.id);
    expect(content.mensaje.titulo).toBe(target.titulo);
    expect(content.parrafos.length).toBeGreaterThan(50);
    expect(content.parrafos[0].numero).toBe(1);
    expect(content.parrafos[0].texto.toUpperCase()).toContain('DONDE ESTAMOS PARADOS');
  });
});
