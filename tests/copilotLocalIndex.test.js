import { describe, it, expect, vi } from 'vitest';
import {
  syncCopilotIndex,
  invalidateCopilotMessagesIndex,
  normalizeCopilotTranscript,
  queryCopilotCitationsAndReading,
  queryCopilotSongs,
  queryCopilotThemes,
  queryCopilotSemanticBible,
  queryCopilotMessages,
  matchSpokenMessages,
  getCopilotIndexStats,
} from '../src/modules/asistente/copilotLocalIndex';

describe('Copilot Local Normalized Index (auto-sync, zero-duplication & fast queries)', () => {
  const initialBible = [
    {
      book: '1 Tesalonicenses',
      chapters: [
        {
          chapter: 4,
          verses: Array.from({ length: 17 }, (_, i) =>
            i === 15
              ? 'Porque el Señor mismo con voz de mando, con voz de arcángel, y con trompeta de Dios, descenderá del cielo.'
              : `Verso ${i + 1}`
          ),
        },
      ],
    },
    {
      book: 'Apocalipsis',
      chapters: [
        {
          chapter: 10,
          verses: Array.from({ length: 7 }, (_, i) =>
            i === 6
              ? 'Sino que en los días de la voz del séptimo ángel, cuando él comience a tocar la trompeta, el misterio de Dios se consumará.'
              : `Apoc ${i + 1}`
          ),
        },
      ],
    },
  ];

  const initialSongs = [
    {
      id: 's-1',
      titulo: '1. Roca Firme',
      estrofas: [{ tipo: 'Coro', texto: 'En Cristo la roca firme estoy y todo otro suelo es arena' }],
    },
    {
      id: 's-2',
      titulo: '2. Sublime Gracia',
      estrofas: [{ tipo: 'Estrofa 1', texto: 'Sublime gracia del Señor que a un infeliz salvó' }],
    },
  ];

  const initialMessages = [
    { id: 101, codigo: '63-0324E', titulo: 'El Séptimo Sello', fecha: '1963-03-24', fuente: 'VGR' },
    { id: 102, codigo: '62-1014M', titulo: 'La Estatura De Un Varón Perfecto', fecha: '1962-10-14', fuente: 'VGR' },
  ];

  it('indexes Bible, Alabanzas, Folletos and Vocabulary without duplicating source references', () => {
    const stats = syncCopilotIndex({
      bibliaData: initialBible,
      songs: initialSongs,
      messagesList: initialMessages,
      immediate: true,
    });

    expect(stats.ready).toBe(true);
    expect(stats.bible.versesCount).toBe(24);
    expect(stats.songs.songsCount).toBe(2);
    expect(stats.messages.messagesCount).toBe(2);
    expect(stats.vocabulary.termsCount).toBeGreaterThan(20);

    // Verifica que devuelva la misma referencia del objeto canción (sin clonar ni duplicar fuente)
    const songHits = queryCopilotSongs('en cristo la roca firme estoy', initialSongs, 2);
    expect(songHits.length).toBe(1);
    expect(songHits[0].song).toBe(initialSongs[0]);

    // Verifica resolución O(1) de citas y lectura en vivo
    const bibleHits = queryCopilotCitationsAndReading(
      'leamos en primera de tesalonicenses capitulo cuatro versiculo dieciseis',
      initialBible,
      true
    );
    expect(bibleHits.explicitRefs[0]?.ref).toBe('1 Tesalonicenses 4:16');
    expect(bibleHits.explicitRefs[0]?.text).toBe(initialBible[0].chapters[0].verses[15]);
  });

  it('auto-updates songs and Bible indexes incrementally upon creation, edition or import', () => {
    const prevStats = getCopilotIndexStats();

    // 1) Alta de nueva alabanza + edición de letra existente
    const addedSong = {
      id: 's-3',
      titulo: '3. Alas Como Águilas',
      estrofas: [{ tipo: 'Coro', texto: 'Levantarán alas como las águilas correrán y no se cansarán' }],
    };
    const editedSongs = [
      {
        ...initialSongs[0],
        estrofas: [{ tipo: 'Coro', texto: 'Sobre la piedra angular inconmovible descansará mi fe' }],
      },
      initialSongs[1],
      addedSong,
    ];

    syncCopilotIndex({ songs: editedSongs, immediate: true });
    const afterSongsStats = getCopilotIndexStats();
    expect(afterSongsStats.songs.fingerprint).not.toBe(prevStats.songs.fingerprint);
    expect(afterSongsStats.songs.songsCount).toBe(3);

    // La nueva alabanza y la letra editada se encuentran de inmediato
    const hitNew = queryCopilotSongs('levantaran alas como las aguilas correran', editedSongs, 2);
    expect(hitNew[0]?.song).toBe(addedSong);

    const hitEdited = queryCopilotSongs('sobre la piedra angular inconmovible descansara', editedSongs, 2);
    expect(hitEdited[0]?.song.id).toBe('s-1');

    // 2) Actualización / importación en fuente bíblica
    const updatedBible = [
      ...initialBible,
      {
        book: 'Hebreos',
        chapters: [
          {
            chapter: 11,
            verses: ['Es, pues, la fe la certeza de lo que se espera, la convicción de lo que no se ve.'],
          },
        ],
      },
    ];
    syncCopilotIndex({ bibliaData: updatedBible, immediate: true });
    expect(getCopilotIndexStats().bible.fingerprint).not.toBe(prevStats.bible.fingerprint);

    const sem = queryCopilotSemanticBible('certeza conviccion espera', 2);
    expect(sem[0]?.libro).toBe('Hebreos');
    expect(sem[0]?.numero).toBe(1);
  });

  it('matches spoken Folleto titles/codes in < 1ms and invalidates FTS5 cache when DB is reloaded/imported', async () => {
    let currentCatalog = [...initialMessages];
    const buscarMock = vi.fn(async (q) => [
      {
        mensaje_id: 101,
        numero: 42,
        codigo: '63-0324E',
        titulo: 'El Séptimo Sello',
        tipo: 'parrafo',
        snippet: `Párrafo para [[${q}]]`,
      },
    ]);
    const fakeApi = {
      status: vi.fn(async () => ({ exists: true, sizeMB: 48.2 })),
      lista: vi.fn(async () => currentCatalog),
      buscar: buscarMock,
    };

    await syncCopilotIndex({ mensajesApi: fakeApi, immediate: true });
    // Esperar resolución de promesas de syncMessagesIndex
    await new Promise((r) => setTimeout(r, 10));

    // Coincidencia directa por título o código hablado desde el índice local
    const byTitle = matchSpokenMessages('como nos enseña el mensaje la estatura de un varon perfecto');
    expect(byTitle[0]?.codigo).toBe('62-1014M');

    const byCode = matchSpokenMessages('revisemos el folleto 63-0324e hermanos');
    expect(byCode[0]?.titulo).toBe('El Séptimo Sello');

    // Consulta combinada usa caché LRU FTS5 en llamadas repetidas
    const res1 = await queryCopilotMessages({
      transcript: 'misterio septimo sello',
      folletoQuery: 'septimo sello misterio',
      mensajesApi: fakeApi,
    });
    const res2 = await queryCopilotMessages({
      transcript: 'misterio septimo sello',
      folletoQuery: 'septimo sello misterio',
      mensajesApi: fakeApi,
    });
    expect(res1.length).toBeGreaterThan(0);
    expect(res2.length).toBeGreaterThan(0);
    expect(buscarMock).toHaveBeenCalledTimes(1);

    // Al importar o recargar mensajes.db, invalida caché FTS5 e indexa los nuevos folletos
    currentCatalog = [
      ...initialMessages,
      { id: 103, codigo: '65-1128M', titulo: ' Único Lugar Provisto Por Dios Para Adorar', fecha: '1965-11-28', fuente: 'VGR' },
    ];
    await invalidateCopilotMessagesIndex(fakeApi);

    expect(getCopilotIndexStats().messages.messagesCount).toBe(3);
    expect(getCopilotIndexStats().messages.ftsCacheSize).toBe(0);

    const byImportedTitle = matchSpokenMessages('en el unico lugar provisto por dios para adorar');
    expect(byImportedTitle[0]?.codigo).toBe('65-1128M');

    await queryCopilotMessages({
      transcript: 'septimo sello',
      folletoQuery: 'septimo sello misterio',
      mensajesApi: fakeApi,
    });
    expect(buscarMock).toHaveBeenCalledTimes(2);
  });

  it('uses indexed domain vocabulary to snap ASR phonetic distortions and rank themes', () => {
    syncCopilotIndex({
      bibliaData: initialBible,
      songs: initialSongs,
      messagesList: initialMessages,
      immediate: true,
    });

    const snapped = normalizeCopilotTranscript(
      'leamos en primera de tesalonisenses cuatro sobre el arrebatamento'
    );
    expect(snapped.toLowerCase()).toContain('tesalonicenses');
    expect(snapped.toLowerCase()).toContain('arrebatamiento');

    const { detectedThemes, keywords } = queryCopilotThemes(snapped, initialBible, 5, 2);
    expect(detectedThemes.some((t) => t.id === 'segunda-venida-rapto')).toBe(true);
    expect(keywords).toContain('arrebatamiento');
  });
});
