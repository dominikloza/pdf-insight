import { describe, expect, it } from 'vitest';
import { countSentences } from './sentences';

describe('countSentences', () => {
  it('zwraca 0 dla pustego tekstu i samej interpunkcji', () => {
    expect(countSentences('')).toBe(0);
    expect(countSentences('   ')).toBe(0);
    expect(countSentences('...')).toBe(0);
  });

  it('liczy proste zdania zakończone . ! ?', () => {
    expect(countSentences('Pierwsze zdanie. Drugie zdanie! Czy trzecie?')).toBe(3);
  });

  it('liczy ostatnie zdanie bez kropki', () => {
    expect(countSentences('Umowa jest ważna. Obowiązuje 12 miesięcy')).toBe(2);
  });

  it('nie dzieli na skrótach typu „sp. z o.o.” przed małą literą', () => {
    expect(
      countSentences('Umowę zawarła Przykład sp. z o.o. z siedzibą w Warszawie. Okres to rok.'),
    ).toBe(2);
  });

  it('nie dzieli na tytułach i inicjałach', () => {
    expect(countSentences('Dokument podpisał prof. Nowak. Świadkiem był J. Kowalski.')).toBe(2);
    expect(countSentences('The contract was signed by Mr. Smith. It lasts one year.')).toBe(2);
  });

  it('traktuje „r.” na końcu zdania jako granicę (częste w polskich datach)', () => {
    expect(
      countSentences(
        'Umowa obowiązuje do 31.12.2026 r. Wynagrodzenie wynosi 12 500 zł. Płatność w 14 dni.',
      ),
    ).toBe(3);
  });

  it('nie dzieli liczb z kropkami ani numerów punktów', () => {
    expect(
      countSentences('Kwota 12.500,00 PLN płatna do 01.10.2026 zgodnie z pkt. 3.2 umowy.'),
    ).toBe(1);
  });

  it('obsługuje cudzysłowy po kropce i przed wielką literą', () => {
    expect(countSentences('Strony nazwano „Zleceniodawcą”. „Wykonawca” świadczy usługi.')).toBe(2);
  });

  it('liczy poprawnie prawdziwe podsumowanie z Gemini (regresja: daty i „r.” w środku zdania)', () => {
    const summary =
      'Umowa ramowa nr 14/2026 o wdrożenie i utrzymanie systemu CRM została zawarta w Gdańsku w dniu 12.03.2026 r. pomiędzy Nordwave Logistics sp. z o.o. a Kwadrat Software S.A. Wynagrodzenie ryczałtowe za realizację wdrożenia wynosi 184 500,00 zł netto, powiększone o podatek VAT w stawce 23%. Okres obowiązywania umowy ustalono od 1 kwietnia 2026 r. do 31 marca 2028 r. z możliwością automatycznego przedłużenia. Planowany termin uruchomienia produkcyjnego systemu przypada na 12 października 2026 r.';
    expect(countSentences(summary)).toBe(4);
  });

  it('obsługuje interpunkcję CJK', () => {
    expect(countSentences('这是第一句。这是第二句。这是第三句。')).toBe(3);
  });
});
