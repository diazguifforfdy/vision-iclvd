import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  extractYouTubeId,
  buildYouTubeWatchUrl,
  isYouTubeEmbedErrorPayload,
} from '../src/utils/mediaUtils';
import { detectBibleReferences } from '../src/modules/asistente/sermonDetector';
import { extractLyricsFromDescription, extractYouTubeVideoId } from '../youtube-lyrics-utils.js';
import { RemoteServer } from '../remote-server.js';

describe('Mejoras maestras Visión ICLVD', () => {
  let srv = null;

  afterEach(async () => {
    if (srv) {
      await srv.stop();
      srv = null;
    }
  });

  it('normaliza IDs de YouTube en múltiples formatos y detecta Error 153', () => {
    expect(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeId('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeId('https://www.youtube.com/live/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(buildYouTubeWatchUrl('dQw4w9WgXcQ')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    expect(isYouTubeEmbedErrorPayload(JSON.stringify({ event: 'onError', info: 153 }))).toBe(true);
    expect(isYouTubeEmbedErrorPayload({ event: 'onError', info: 150 })).toBe(true);
    expect(isYouTubeEmbedErrorPayload({ event: 'onReady', info: 0 })).toBe(false);
  });

  it('extrae y limpia letras desde descripción de YouTube descartando enlaces y ruido', () => {
    const descWithLyrics = [
      'Suscríbete a nuestro canal oficial https://youtube.com/canal',
      'Síguenos en Instagram @iglesia #alabanza #adoracion',
      'Letra:',
      'Santo, Santo, Santo Señor Omnipotente',
      'Siempre el labio mío loores te dará',
      'Santo, Santo, Santo, te adoro reverente',
      'Dios en tres personas, bendita Trinidad',
      'Contacto: correo@iglesia.org',
    ].join('\n');

    const cleaned = extractLyricsFromDescription(descWithLyrics);
    expect(cleaned).toContain('Santo, Santo, Santo Señor Omnipotente');
    expect(cleaned).not.toContain('https://');
    expect(cleaned).not.toContain('#alabanza');
    expect(cleaned).not.toContain('correo@iglesia.org');

    const promoOnly = 'Visita https://ejemplo.com\nSuscríbete\nInstagram: @canal\n#worship';
    expect(extractLyricsFromDescription(promoOnly)).toBe('');
  });

  it('restringe detección bíblica del Copiloto únicamente a español', () => {
    const mockBible = [
      {
        book: 'Apocalipsis',
        chapters: [{ chapter: 10, verses: ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'Sino que en los días de la voz del séptimo ángel...'] }],
      },
      {
        book: 'Salmos',
        chapters: Array.from({ length: 23 }, (_, i) => ({
          chapter: i + 1,
          verses: ['Jehová es mi pastor; nada me faltará.'],
        })),
      },
    ];

    const esHits = detectBibleReferences('abramos en apocalipsis capitulo 10 versiculo 7 y salmo 23 1', mockBible);
    expect(esHits.map((h) => h.ref)).toContain('Apocalipsis 10:7');
    expect(esHits.map((h) => h.ref)).toContain('Salmos 23:1');

    const enHits = detectBibleReferences('please open revelation 10:7 and psalms 23:1', mockBible);
    expect(enHits).toEqual([]);
  });

  it('sirve /api/songs/search y acepta comandos remote-select-song y remote-project-bible en red local', async () => {
    const received = [];
    srv = new RemoteServer({
      onCommand: (cmd) => received.push(cmd),
    });
    srv.updateSongsCatalog([
      { id: '1', titulo: 'Cuan Grande es El', autor: 'Himnario', tono: 'G', preview: 'Señor mi Dios al contemplar los cielos' },
      { id: '2', titulo: 'Solo Creed', autor: 'Coros', tono: 'C', preview: 'Solo creed, todo es posible' },
    ]);
    const port = 3588;
    await srv.start({ port });

    const searchRes = await fetch(`http://127.0.0.1:${port}/api/songs/search?q=grande`);
    const searchData = await searchRes.json();
    expect(searchRes.status).toBe(200);
    expect(searchData.items).toHaveLength(1);
    expect(searchData.items[0].titulo).toBe('Cuan Grande es El');

    const cmdSong = await fetch(`http://127.0.0.1:${port}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'remote-select-song', payload: { id: '2', titulo: 'Solo Creed' } }),
    });
    expect(cmdSong.status).toBe(200);

    const cmdBible = await fetch(`http://127.0.0.1:${port}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'remote-project-bible', payload: { book: 'Juan', chapter: 3, verse: 16 } }),
    });
    expect(cmdBible.status).toBe(200);
    expect(received.map((c) => c.action)).toEqual(['remote-select-song', 'remote-project-bible']);
  });

  it('corrige créditos de Guifforf Diaz a Guiffor Diaz y sincroniza versión 1.0.2', async () => {
    const root = path.resolve(process.cwd());
    const files = [
      'package.json',
      'docs/index.html',
      'src/components/operator/SettingsDrawer.jsx',
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      expect(content).not.toContain('Guifforf Diaz');
      expect(content).toContain('Guiffor Diaz');
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.version).toBe('1.0.2');

    const docsHtml = fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8');
    expect(docsHtml).toContain('v1.0.2');

    const docsCfg = fs.readFileSync(path.join(root, 'docs/config.js'), 'utf8');
    expect(docsCfg).toContain("tag: 'v1.0.2'");

    const { CURRENT_RELEASE_INFO } = await import('../src/data/whatsNew');
    expect(CURRENT_RELEASE_INFO.version).toBe('1.0.2');

    const versionManifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/version.json'), 'utf8'));
    expect(versionManifest.version).toBe('1.0.2');
    expect(versionManifest.tag).toBe('v1.0.2');
    expect(versionManifest.downloadUrl).toBe('https://vision-iclvd.vercel.app/');
    expect(versionManifest.downloads?.win).toContain('Vision-ICLVD-Setup-1.0.2.exe');
    expect(versionManifest.releaseNotes).toContain('v1.0.2');

    const vercelCfg = JSON.parse(fs.readFileSync(path.join(root, 'docs/vercel.json'), 'utf8'));
    const verRule = (vercelCfg.headers || []).find((h) => h.source === '/version.json');
    expect(verRule).toBeTruthy();
    expect(
      (verRule.headers || []).some((h) => h.key === 'Cache-Control' && h.value.includes('no-store'))
    ).toBe(true);
  });
});
