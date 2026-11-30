import { describe, expect, it } from 'vitest';
import { hasMeaningfulText, limitText, normalizeText } from './documentText';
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

describe('limitText', () => {
  it('skleja wszystkie strony, gdy mieszczą się w limicie', () => {
    expect(limitText(['Strona 1', 'Strona 2'], 100)).toEqual({
      text: 'Strona 1\n\nStrona 2',
      analyzedPages: 2,
      truncated: false,
    });
  });

  it('ucina na granicy strony i zgłasza przycięcie', () => {
    const pages = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)];
    const result = limitText(pages, 90);
    expect(result.analyzedPages).toBe(2);
    expect(result.truncated).toBe(true);
    expect(result.text).not.toContain('c');
    expect(result.text.length).toBeLessThanOrEqual(90);
  });

  it('gdy już pierwsza strona przekracza limit — bierze jej początek', () => {
    const result = limitText(['x'.repeat(500)], 100);
    expect(result).toEqual({ text: 'x'.repeat(100), analyzedPages: 0, truncated: true });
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
