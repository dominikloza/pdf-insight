import { AppError } from './errors';
import { formatFileSize } from './format';

/** F-01: maksymalny rozmiar pliku PDF (CLAUDE.md §2, §5.3). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface FileLike {
  name: string;
  size: number;
  type: string;
}

/**
 * Szybka walidacja przed odczytem. Sprawdzamy rozszerzenie ORAZ typ MIME (jeśli przeglądarka go podała),
 * żeby odrzucić np. „zdjecie.png” przemianowane na .pdf. Zawartość (nagłówek %PDF-) sprawdza `pdfText.ts`.
 */
export function validatePdfFile(file: FileLike): AppError | null {
  const hasPdfExtension = file.name.toLowerCase().endsWith('.pdf');
  const hasAcceptableType = file.type === '' || file.type === 'application/pdf';
  if (!hasPdfExtension || !hasAcceptableType) {
    return new AppError('FILE_TYPE', 'Obsługiwane są wyłącznie pliki PDF (.pdf).', false);
  }
  if (file.size === 0) {
    return new AppError('FILE_EMPTY', 'Plik jest pusty.', false);
  }
  if (file.size > MAX_FILE_BYTES) {
    return new AppError(
      'FILE_TOO_LARGE',
      `Plik jest za duży (${formatFileSize(file.size)}). Maksymalny rozmiar to 10 MB.`,
      false,
    );
  }
  return null;
}

export function pickSingleFile(files: ArrayLike<File>): File | AppError {
  if (files.length > 1) {
    return new AppError('FILE_MULTIPLE', 'Wgraj jeden plik naraz.', false);
  }
  const file = files[0];
  if (!file) return new AppError('FILE_EMPTY', 'Nie wybrano pliku.', false);
  return validatePdfFile(file) ?? file;
}
