import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { normalizeLyricText, detectActiveStanzaIndex } from '../src/modules/asistente/autoFollowEngine.js';
import { parseBibleCitation } from '../src/searchBible.js';

function walkJsxFiles(dir) {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(walkJsxFiles(full));
    else if (full.endsWith('.jsx')) out.push(full);
  }
  return out;
}

describe('v1.8.x improvements & JSX integrity', () => {
  it('ensures every uppercase JSX component tag in src/**/*.jsx is imported or declared', () => {
    const jsxFiles = walkJsxFiles(path.resolve('src'));
    const missingByFile = [];

    for (const file of jsxFiles) {
      const src = fs.readFileSync(file, 'utf8');
      const importBlocks = [...src.matchAll(/import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]/g)].map((m) => m[1]);
      const declaredIdentifiers = new Set();

      for (const block of importBlocks) {
        for (const idMatch of block.matchAll(/\b([A-Z][A-Za-z0-9_]*)\b/g)) {
          declaredIdentifiers.add(idMatch[1]);
        }
      }
      for (const decl of src.matchAll(/\b(?:function|const|let|var|class)\s+([A-Z][A-Za-z0-9_]*)\b/g)) {
        declaredIdentifiers.add(decl[1]);
      }
      // React globals / Fragment
      declaredIdentifiers.add('Fragment');

      // Ignore tags inside comments
      const codeNoComments = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      const usedTags = [...new Set([...codeNoComments.matchAll(/<([A-Z][A-Za-z0-9_]*)\b/g)].map((m) => m[1]))];
      const missing = usedTags.filter((tag) => !declaredIdentifiers.has(tag));
      if (missing.length > 0) {
        missingByFile.push({ file: path.relative(process.cwd(), file), missing });
      }
    }

    expect(missingByFile).toEqual([]);
  });

  it('strips standalone Roman numeral stanza markers and follows sung stanzas accurately', () => {
    const clean = normalizeLyricText('II\n¡Santo! ¡Santo! ¡Santo! Dios omnipotente');
    expect(clean).toBe('santo santo santo dios omnipotente');

    const stanzas = [
      'I\nSanto, Santo, Santo, Señor omnipotente',
      'II\nSanto, Santo, Santo, la gloria de tu nombre',
      'Coro\nCanta oh alma mía al Salvador',
    ];
    const match = detectActiveStanzaIndex('la gloria de tu nombre', stanzas, 0);
    expect(match).not.toBeNull();
    expect(match.index).toBe(1);
  });

  it('parses direct Bible citations with book abbreviations and spaces', () => {
    const mockBible = [
      {
        book: 'Juan',
        chapters: [
          { chapter: 3, verses: Array.from({ length: 16 }, (_, i) => `Juan 3:${i + 1} texto`) },
        ],
      },
      {
        book: 'Apocalipsis',
        chapters: [
          { chapter: 10, verses: Array.from({ length: 7 }, (_, i) => `Apoc 10:${i + 1} texto`) },
        ],
      },
    ];

    const jn = parseBibleCitation('Juan 3:16', mockBible);
    expect(jn).toMatchObject({ book: 'Juan', chapter: 3, verse: 16, hasExplicitVerse: true });

    const apoc = parseBibleCitation('apoc 10 7', mockBible);
    expect(apoc).toMatchObject({ book: 'Apocalipsis', chapter: 10, verse: 7, hasExplicitVerse: true });

    const invalid = parseBibleCitation('amor de dios', mockBible);
    expect(invalid).toBeNull();
  });

  it('distinguishes songs from Bible/Message/Sermon headers for projector title visibility', () => {
    const shouldShowTopHeader = (etiquetaSeccion, combinedTitle) =>
      /^(BIBLIA|ES\s*·\s*EN|MENSAJE|SERM[OÓ]N|PUNTO|🙏|AVISO|PETICI[OÓ]N)/i.test(String(etiquetaSeccion || '').trim()) ||
      /\b\d+:\d+\b/.test(String(combinedTitle || ''));

    expect(shouldShowTopHeader('Estrofa 1', 'NO PUEDE ESTAR TRISTE')).toBe(false);
    expect(shouldShowTopHeader('Coro', 'SANTO SANTO SANTO')).toBe(false);
    expect(shouldShowTopHeader('BIBLIA', 'ISAÍAS 52:7')).toBe(true);
    expect(shouldShowTopHeader('MENSAJE', '63-0324E EL SÉPTIMO SELLO')).toBe(true);
  });
});
