import { AppError } from '../lib/errors';

/**
 * Adres backendu wyłącznie ze zmiennej środowiskowej VITE_API_URL (CLAUDE.md §3, pułapka 3).
 * Gdy jej brakuje (np. niezdefiniowana Repository variable w CI), pokazujemy czytelny błąd
 * zamiast wysyłać żądanie pod pusty adres.
 */
export function resolveApiUrl(raw: string | undefined): string {
  const value = raw?.trim().replace(/\/+$/, '') ?? '';
  if (!/^https?:\/\//.test(value)) {
    throw new AppError(
      'CONFIG',
      'Aplikacja nie ma skonfigurowanego adresu serwera analizy (VITE_API_URL).',
      false,
    );
  }
  return value;
}

export function getApiUrl(): string {
  return resolveApiUrl(import.meta.env.VITE_API_URL);
}
