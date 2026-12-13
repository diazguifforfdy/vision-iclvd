import { describe, it, expect, beforeEach } from 'vitest';
import {
  useStore,
  PROJECTOR_SYNC_KEYS,
  extractProjectorPayload,
  computeTeleprompterOffsetVh,
  clampTeleprompterSpeed,
} from '../src/store';

describe('Modo Lectura Continua (desplazamiento vertical suave de folletos)', () => {
  const sampleParrafos = [
    { numero: 1, texto: 'Primer párrafo de prueba para lectura continua.' },
    { numero: 2, texto: 'Segundo párrafo del mensaje para validar desplazamiento.' },
    { numero: 3, texto: 'Tercer párrafo del mensaje para salto manual.' },
  ];

  beforeEach(() => {
    useStore.getState().stopTeleprompter();
  });

  it('sincroniza teleprompter en PROJECTOR_SYNC_KEYS y calcula desplazamiento continuo por tiempo', () => {
    expect(PROJECTOR_SYNC_KEYS).toContain('teleprompter');

    useStore.getState().startTeleprompter({
      mensajeId: 77,
      titulo: 'El Séptimo Sello',
      codigo: '63-0324E',
      parrafos: sampleParrafos,
      speedVhPerSec: 5,
      autoPlay: true,
    });

    const state = useStore.getState();
    const payload = extractProjectorPayload(state);
    expect(payload.teleprompter.active).toBe(true);
    expect(payload.teleprompter.playing).toBe(true);
    expect(payload.teleprompter.parrafos).toHaveLength(3);

    const t0 = payload.teleprompter.anchorTimestamp;
    expect(computeTeleprompterOffsetVh(payload.teleprompter, t0)).toBe(0);
    expect(computeTeleprompterOffsetVh(payload.teleprompter, t0 + 4000)).toBeCloseTo(20, 4);
  });

  it('pausa, ajusta velocidad con límites seguros, permite intervención manual y salto a párrafo', () => {
    useStore.getState().startTeleprompter({
      mensajeId: 77,
      titulo: 'El Séptimo Sello',
      codigo: '63-0324E',
      parrafos: sampleParrafos,
      speedVhPerSec: 4.5,
      autoPlay: true,
    });

    // Pausar congela posición
    useStore.getState().toggleTeleprompterPlay();
    expect(useStore.getState().teleprompter.playing).toBe(false);

    // Ajuste de velocidad acotado a [1.5, 14]
    expect(clampTeleprompterSpeed(0.2)).toBe(1.5);
    expect(clampTeleprompterSpeed(99)).toBe(14);
    useStore.getState().setTeleprompterSpeed(7.5);
    expect(useStore.getState().teleprompter.speedVhPerSec).toBe(7.5);

    // Intervención manual subir/bajar
    const before = useStore.getState().teleprompter.anchorOffsetVh;
    useStore.getState().nudgeTeleprompter(12);
    expect(useStore.getState().teleprompter.anchorOffsetVh).toBeCloseTo(before + 12, 3);
    useStore.getState().nudgeTeleprompter(-6);
    expect(useStore.getState().teleprompter.anchorOffsetVh).toBeCloseTo(before + 6, 3);

    // Salto a párrafo específico y reinicio al inicio
    useStore.getState().jumpTeleprompterToParagraph(3);
    expect(useStore.getState().teleprompter.jumpToNumero).toBe(3);
    expect(useStore.getState().teleprompter.hasJumpAnchor).toBe(true);

    useStore.getState().resetTeleprompterPosition();
    expect(useStore.getState().teleprompter.jumpToNumero).toBe(-1);
    expect(useStore.getState().teleprompter.hasJumpAnchor).toBe(false);
  });

  it('sale automáticamente de Lectura Continua al proyectar en modo normal (enviarTexto) sin perder velocidad', () => {
    useStore.getState().startTeleprompter({
      mensajeId: 77,
      titulo: 'El Séptimo Sello',
      codigo: '63-0324E',
      parrafos: sampleParrafos,
      speedVhPerSec: 6.5,
      autoPlay: true,
    });

    useStore.getState().enviarTexto('Porque de tal manera amó Dios al mundo', 'Juan 3:16', {
      etiquetaSeccion: 'BIBLIA',
    });

    const st = useStore.getState();
    expect(st.teleprompter.active).toBe(false);
    expect(st.teleprompter.speedVhPerSec).toBe(6.5);
    expect(st.texto).toBe('Porque de tal manera amó Dios al mundo');
  });
});
