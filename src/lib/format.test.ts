import { describe, expect, it } from 'vitest';
import {
  formatAmount,
  formatDocumentType,
  formatFileSize,
  formatIsoDate,
  formatLanguage,
  formatPages,
  formatRelativeDate,
  polishTypography,
  truncateMiddle,
} from './format';

/** Intl w pl-PL używa twardej spacji (U+00A0 / U+202F) jako separatora — normalizujemy do zwykłej. */
const plain = (text: string) => text.replace(/[\u00A0\u202F]/g, ' ');

describe('formatPages — polska odmiana przez Intl.PluralRules', () => {
  it.each([
    [1, '1 strona'],
    [2, '2 strony'],
    [4, '4 strony'],
    [5, '5 stron'],
    [12, '12 stron'],
    [22, '22 strony'],
    [25, '25 stron'],
  ])('%i → %s', (count, expected) => {
    expect(formatPages(count)).toBe(expected);
  });
});

describe('formatAmount', () => {
  it('formatuje kwoty w polskim zapisie z walutą', () => {
    expect(plain(formatAmount(184500, 'PLN'))).toBe('184 500,00 zł');
    expect(plain(formatAmount(12730.5, 'PLN'))).toBe('12 730,50 zł');
    expect(plain(formatAmount(-199.99, 'EUR'))).toBe('-199,99 €');
  });

  it('nie rzuca wyjątku dla kodu nieobsługiwanego przez Intl', () => {
    expect(() => formatAmount(1, 'XYZ')).not.toThrow();
  });
});

describe('formatIsoDate', () => {
  it('formatuje datę po polsku bez przesunięcia strefy czasowej', () => {
    expect(formatIsoDate('2026-03-12')).toBe('12 marca 2026');
    expect(formatIsoDate('2026-01-01')).toBe('1 stycznia 2026');
  });
});

describe('formatLanguage i formatDocumentType', () => {
  it('zamienia kody na polskie nazwy', () => {
    expect(formatLanguage('pl')).toBe('polski');
    expect(formatLanguage('en')).toBe('angielski');
    expect(formatDocumentType('faktura')).toBe('Faktura');
    expect(formatDocumentType('inne')).toBe('Inny dokument');
  });
});

describe('formatFileSize', () => {
  it.each([
    [500, '500 B'],
    [568_912, '556 KB'],
    [10 * 1024 * 1024, '10 MB'],
    [13_000_000, '12,4 MB'],
  ])('%i → %s', (bytes, expected) => {
    expect(plain(formatFileSize(bytes))).toBe(expected);
  });
});

describe('formatRelativeDate (break-ui: po tygodniu data bezwzględna)', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  it.each([
    ['2026-11-30T11:59:40Z', 'przed chwilą'],
    ['2026-11-30T11:55:00Z', '5 minut temu'],
    ['2026-11-30T09:00:00Z', '3 godziny temu'],
    ['2026-11-29T12:00:00Z', 'wczoraj'],
    ['2026-11-26T12:00:00Z', '4 dni temu'],
    ['2026-10-01T12:00:00Z', '1 października 2026'],
  ])('%s → %s', (iso, expected) => {
    expect(formatRelativeDate(iso, now)).toBe(expected);
  });
});

describe('polishTypography (tylko wyświetlanie)', () => {
  const NBSP = String.fromCharCode(0xa0);
  const show = (text: string) => text.split(NBSP).join('~');

  it('nie rozdziela liczb od grup cyfr i jednostek', () => {
    expect(show(polishTypography('wynosi 184 500,00 zł netto'))).toBe('wynosi 184~500,00~zł netto');
    expect(show(polishTypography('do 12 października 2026 r.'))).toBe('do 12~października 2026~r.');
    expect(show(polishTypography('stawka 23 %'))).toBe('stawka 23~%');
  });

  it('wiąże jednoliterowe spójniki i przyimki z następnym słowem', () => {
    expect(show(polishTypography('netto, a planowany termin i w Gdańsku'))).toBe(
      'netto, a~planowany termin i~w~Gdańsku',
    );
    expect(show(polishTypography('Z umowy wynika'))).toBe('Z~umowy wynika');
  });

  it('nie zmienia zwykłych słów ani tekstu bez liczb', () => {
    expect(polishTypography('Umowa ramowa obowiązuje')).toBe('Umowa ramowa obowiązuje');
  });
});

describe('truncateMiddle (break-ui: nazwy plików różnią się końcówką)', () => {
  it('nie zmienia krótkich nazw', () => {
    expect(truncateMiddle('umowa.pdf', 20)).toBe('umowa.pdf');
  });

  it('zachowuje początek, koniec i rozszerzenie', () => {
    const result = truncateMiddle(
      'Q3 Board Deck — FINAL (revised) v12 [approved by legal].pdf',
      30,
    );
    expect(result).toHaveLength(30);
    expect(result.startsWith('Q3 Board')).toBe(true);
    expect(result.endsWith('legal].pdf')).toBe(true);
    expect(result).toContain('…');
  });

  it('nie przecina emoji złożonych (grafemy, nie jednostki UTF-16)', () => {
    const result = truncateMiddle('👩🏽‍💻'.repeat(20) + '.pdf', 10);
    expect(result).not.toContain('\uFFFD');
    expect(result.endsWith('.pdf')).toBe(true);
  });
});
