import { describe, expect, it } from 'vitest';
import { hasMeaningfulText, normalizeText, splitIntoChunks } from './documentText';
import { hasPdfHeader } from './pdfText';

describe('normalizeText', () => {
  it('usuwa znaki sterujące, zwija spacje i puste linie', () => {
    const nbsp = String.fromCharCode(0xa0);
    expect(normalizeText(`  Umowa\u0000 nr${nbsp}14  \n\n\n\n §1 \t Strony  `)).toBe(
      'Umowa nr 14\n\n§1 Strony',
    );
  });
});

describe('hasMeaningfulText', () => {
  it('rozpoznaje PDF bez warstwy tekstowej (skan daje pusty lub szczątkowy tekst)', () => {
    expect(hasMeaningfulText('')).toBe(false);
    expect(hasMeaningfulText(' \n 1 \n 2 \n ')).toBe(false);
    expect(hasMeaningfulText('Umowa serwisowa zawarta pomiędzy stronami.')).toBe(true);
  });
});

describe('splitIntoChunks (F-08)', () => {
  const page = (letter: string, length = 40) => letter.repeat(length);

  it('krótki dokument → 1 fragment ze wszystkimi stronami', () => {
    expect(splitIntoChunks(['Strona 1', 'Strona 2'], 100)).toEqual({
      chunks: ['Strona 1\n\nStrona 2'],
      analyzedPages: 2,
      truncated: false,
    });
  });

  it('dzieli po granicach stron — strona nie jest rozdzielana między fragmenty', () => {
    const result = splitIntoChunks([page('a'), page('b'), page('c'), page('d')], 90);
    expect(result.chunks).toEqual([`${page('a')}\n\n${page('b')}`, `${page('c')}\n\n${page('d')}`]);
    expect(result).toMatchObject({ analyzedPages: 4, truncated: false });
  });

  it('każdy fragment mieści się w limicie znaków', () => {
    const pages = Array.from({ length: 30 }, (_, i) => `Strona ${String(i)} `.repeat(20));
    const { chunks } = splitIntoChunks(pages, 1000, 10);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1000);
  });

  it('po maksymalnej liczbie fragmentów przycina i podaje liczbę przeanalizowanych stron', () => {
    const pages = [page('a'), page('b'), page('c'), page('d'), page('e')];
    const result = splitIntoChunks(pages, 50, 3);
    expect(result.chunks).toEqual([page('a'), page('b'), page('c')]);
    expect(result).toMatchObject({ analyzedPages: 3, truncated: true });
  });

  it('strona dłuższa niż fragment jest cięta na granicy słowa', () => {
    const words = 'słowo '.repeat(40).trim(); // 239 znaków
    const result = splitIntoChunks([words], 100, 4);
    expect(result.chunks.length).toBe(3);
    for (const chunk of result.chunks) {
      expect(chunk.length).toBeLessThanOrEqual(100);
      expect(chunk.startsWith('słowo')).toBe(true);
    }
    expect(result).toMatchObject({ analyzedPages: 1, truncated: false });
  });

  it('pojedyncza ogromna strona ponad limit fragmentów → przycięta, 0 pełnych stron', () => {
    const result = splitIntoChunks(['x'.repeat(500)], 100, 2);
    expect(result).toEqual({
      chunks: ['x'.repeat(100), 'x'.repeat(100)],
      analyzedPages: 0,
      truncated: true,
    });
  });
});

describe('hasPdfHeader', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it('akceptuje nagłówek %PDF- na początku lub w pierwszym 1 KB', () => {
    expect(hasPdfHeader(bytes('%PDF-1.7\n...'))).toBe(true);
    expect(hasPdfHeader(bytes(`${' '.repeat(100)}%PDF-1.4`))).toBe(true);
  });

  it('odrzuca pliki, które tylko udają PDF', () => {
    expect(hasPdfHeader(bytes('PK\u0003\u0004 docx'))).toBe(false);
    expect(hasPdfHeader(bytes('<html>%PDF</html>'))).toBe(false);
    expect(hasPdfHeader(bytes(''))).toBe(false);
  });
});
